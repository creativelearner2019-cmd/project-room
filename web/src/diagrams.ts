// Diagram components.
//   GraphDiagram — Cytoscape.js: the knowledge graph (including the OSM orchestration layer view), the
//                  Network & resource view and the Explore graph. Nodes sit in columns, as before.
//   FlowDiagram  — React Flow (through preact/compat) with a dagre layout: the service flow, the
//                  interpretation flow (parallel branches) and the plan task graph.
// Both keep the status colours, dashed links that are not approved yet, the selection highlight and an
// accessible name for every clickable node ("<label>, <status>"). The legends stay in the screens.
import cytoscape from "cytoscape";
import dagre from "@dagrejs/dagre";
import { Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, useReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { h } from "./vdom";
import type { El } from "./vdom";

export const STATUS_COLOR: Record<string, string> = {
  approved: "#8bd17c", approved_conditions: "#8bd17c", proposed: "#2b7f9e", inferred: "#9b8fd0", conflict: "#d8392a", incomplete: "#e1a03a",
  impacted: "#c4690f", rejected: "#4b5b70", not_applicable: "#4b5b70", rework: "#c4690f", open: "#d8392a", resolved: "#8bd17c", accepted_risk: "#e1a03a", deferred: "#4b5b70",
};
const colorOf = (st: string) => STATUS_COLOR[st] || "#4b5b70";
const DASHED = ["proposed", "inferred", "incomplete"];

export function wrap(t: string, max: number): string[] {
  const out: string[] = []; let line = "";
  for (let w of t.split(" ")) { if (w.length > max) w = w.slice(0, max - 1) + "…"; if ((line + " " + w).trim().length > max && line) { out.push(line); line = w; } else line = (line + " " + w).trim(); }
  if (line) out.push(line); return out.slice(0, 2);
}

function useTheme(): string {
  const [t, setT] = useState(document.documentElement.dataset.theme || "dark");
  useEffect(() => { const mo = new MutationObserver(() => setT(document.documentElement.dataset.theme || "dark")); mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] }); return () => mo.disconnect(); }, []);
  return t;
}
const cssVar = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

// ---------------------------------------------------------------- knowledge graph (Cytoscape.js)
export interface LNode { id: string; label: string; status: string; sub?: string }
export interface GEdgeLike { from: string; to: string; status: string; label?: string }
interface GraphProps { cols: { title: string; nodes: LNode[] }[]; edges: GEdgeLike[]; sel?: string; onSel: (id: string) => void; hi?: Set<string>; statusName: (st: string) => string }

export function GraphDiagram(p: GraphProps): El {
  const bw = 156, bh = 38, colGap = 44, rowGap = 14, top = 34;
  const W = p.cols.length * bw + (p.cols.length - 1) * colGap + 56;
  const pos = new Map<string, { x: number; y: number }>(); let maxH = 0;
  p.cols.forEach((col, ci) => col.nodes.forEach((n, ri) => { const q = { x: 16 + ci * (bw + colGap), y: top + ri * (bh + rowGap) }; pos.set(n.id, q); maxH = Math.max(maxH, q.y + bh); }));
  const H = Math.max(maxH + 20, 60);
  const box = useRef<HTMLDivElement>(null);
  const [rects, setRects] = useState<Record<string, { x: number; y: number; w: number; h: number }>>({});
  const theme = useTheme();
  const near = (id: string) => !p.hi || p.hi.has(id);
  const nodes = p.cols.flatMap(c => c.nodes);
  const key = JSON.stringify([p.cols, p.edges.map(e => [e.from, e.to, e.status]), p.sel, p.hi ? [...p.hi] : null, theme]);
  useLayoutEffect(() => {
    const panel = cssVar("--panel", "#1b2430"), text = cssVar("--text", "#e8eef5"), text2 = cssVar("--text-2", "#a9b6c6");
    const els: cytoscape.ElementDefinition[] = [
      // the two corners make the fitted view match the diagram's full extent, as the SVG viewBox did
      { data: { id: "__tl", kind: "corner" }, position: { x: 0, y: 0 } }, { data: { id: "__br", kind: "corner" }, position: { x: W, y: H } },
      ...p.cols.map((col, ci) => ({ data: { id: `__col${ci}`, kind: "title", label: col.title }, position: { x: 16 + ci * (bw + colGap), y: 14 } })),
      ...nodes.map(n => { const q = pos.get(n.id)!; return { data: { id: n.id, kind: "node", label: wrap(n.label, 24).join("\n"), color: colorOf(n.status), sel: n.id === p.sel ? 1 : 0, dim: near(n.id) ? 0 : 1 }, position: { x: q.x + bw / 2, y: q.y + bh / 2 },
        // the status bar on the left edge, as before: a hard-stop gradient in the status colour
        style: { "background-gradient-stop-colors": `${colorOf(n.status)} ${colorOf(n.status)} ${panel} ${panel}` } as any }; }),
      ...p.edges.filter(e => pos.has(e.from) && pos.has(e.to)).map((e, i) => {
        const a = pos.get(e.from)!, b = pos.get(e.to)!; const same = a.x === b.x; const ltr = b.x >= a.x;
        return { data: { id: `__e${i}`, source: e.from, target: e.to, kind: same ? "same" : ltr ? "ltr" : "rtl", color: e.status === "conflict" ? "#d8392a" : e.status === "approved" ? "#8aa0b8" : "#6b7f96",
          dashed: DASHED.includes(e.status) ? 1 : 0, on: near(e.from) && near(e.to) ? 1 : 0 }, ...(same ? { style: { "control-point-distances": `${-(18 + Math.abs(b.y - a.y) / 8)}` } as any } : {}) };
      }),
    ];
    const cy = cytoscape({
      container: box.current!, elements: els, layout: { name: "preset" }, userZoomingEnabled: false, userPanningEnabled: false, boxSelectionEnabled: false, autoungrabify: true, autounselectify: true,
      style: [
        { selector: "node[kind = 'corner']", style: { width: 1, height: 1, opacity: 0, events: "no" } as any },
        { selector: "node[kind = 'title']", style: { width: 1, height: 1, "background-opacity": 0, label: "data(label)", "text-halign": "right", "text-valign": "center", "font-size": 11, "font-weight": 600, color: text2, events: "no" } as any },
        { selector: "node[kind = 'node']", style: {
          shape: "round-rectangle", width: bw, height: bh, "background-fill": "linear-gradient", "background-gradient-direction": "to-right",
          "background-gradient-stop-positions": "0% 3.2% 3.2% 100%" as any,
          "border-width": 1.3, "border-color": "data(color)", label: "data(label)", "text-wrap": "wrap", "text-max-width": `${bw - 20}px`, "text-halign": "center", "text-valign": "center",
          "text-justification": "left", "font-size": 11, color: text, "font-family": cssVar("--sans", "system-ui, sans-serif") } as any },
        { selector: "node[sel = 1]", style: { "border-color": text, "border-width": 2.2 } },
        { selector: "node[dim = 1]", style: { opacity: 0.3 } },
        { selector: "edge", style: { width: 1.4, "line-color": "data(color)", "curve-style": "unbundled-bezier", "control-point-distances": "0" as any, "control-point-weights": "0.5" as any,
          "source-endpoint": "90deg", "target-endpoint": "270deg", "target-arrow-shape": "none" } as any },
        { selector: "edge[kind = 'rtl']", style: { "source-endpoint": "270deg", "target-endpoint": "90deg" } as any },
        { selector: "edge[kind = 'same']", style: { "source-endpoint": "90deg", "target-endpoint": "90deg" } as any },
        { selector: "edge[dashed = 1]", style: { "line-style": "dashed", "line-dash-pattern": "4 3" as any } as any },
        { selector: "edge[on = 0]", style: { width: 0.8, opacity: 0.18 } },
      ],
    });
    const place = () => {
      cy.resize(); cy.fit(undefined, 0);
      const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
      for (const n of nodes) { const b = cy.$id(n.id).renderedBoundingBox({ includeLabels: false }); out[n.id] = { x: b.x1, y: b.y1, w: b.w, h: b.h }; }
      setRects(out);
    };
    place();
    const ro = new ResizeObserver(place); ro.observe(box.current!);
    return () => { ro.disconnect(); cy.destroy(); };
  }, [key]);
  const tip = (n: LNode) => `${n.label} — ${p.statusName(n.status)}${n.sub ? " · " + n.sub : ""}`;
  return h("div", { class: "diagram cy", role: "img", "aria-label": "Relationship diagram", style: `position:relative;max-width:${Math.round(W * 1.15)}px;aspect-ratio:${W}/${H}` },
    h("div", { ref: box, style: "position:absolute;inset:0" }),
    // a focusable button over every node: mouse clicks, the keyboard and screen readers reach the same nodes
    h("div", { class: "cy-hit" }, p.cols.map(col => [h("span", { class: "sr-only" }, col.title), col.nodes.map(n => { const r = rects[n.id];
      return h("button", { type: "button", class: "node-rect", "aria-label": `${n.label}, ${p.statusName(n.status)}`, title: tip(n), "aria-pressed": n.id === p.sel,
        style: r ? `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px` : "display:none", onclick: () => p.onSel(n.id) }); })])));
}

// ---------------------------------------------------------------- flows (React Flow + dagre)
export interface FNode { id: string; w: number; h: number; content: El; style: string; aria?: string; title?: string; onSel?: () => void; kind?: "box" | "stage"; x?: number; y?: number; z?: number }
export interface FEdge { from: string; to: string; color?: string; dashed?: boolean; label?: string; fromSide?: "right" | "bottom"; toSide?: "left" | "top" }

/** Lay out boxes left to right with dagre; parallel branches stack in one rank. Returns top-left positions. */
export function dagreLayout(nodes: { id: string; w: number; h: number }[], edges: { from: string; to: string }[], opts: { nodesep?: number; ranksep?: number; marginx?: number; marginy?: number } = {}) {
  const g = new dagre.graphlib.Graph(); g.setGraph({ rankdir: "LR", nodesep: opts.nodesep ?? 14, ranksep: opts.ranksep ?? 44, marginx: opts.marginx ?? 10, marginy: opts.marginy ?? 5 });
  g.setDefaultEdgeLabel(() => ({}));
  nodes.forEach(n => g.setNode(n.id, { width: n.w, height: n.h })); edges.forEach(e => { if (g.hasNode(e.from) && g.hasNode(e.to)) g.setEdge(e.from, e.to); });
  dagre.layout(g);
  const pos = new Map<string, { x: number; y: number }>(); let W = 0, H = 0;
  nodes.forEach(n => { const q = g.node(n.id); pos.set(n.id, { x: q.x - n.w / 2, y: q.y - n.h / 2 }); W = Math.max(W, q.x + n.w / 2); H = Math.max(H, q.y + n.h / 2); });
  return { pos, W: W + (opts.marginx ?? 10), H: H + (opts.marginy ?? 5) };
}

const hidden = "opacity:0;pointer-events:none;min-width:0;min-height:0;width:1px;height:1px;border:0";
function BoxNode({ data }: { data: FNode }) {
  const sel = data.onSel;
  return h("div", { class: `rf-box${sel ? " node-rect" : ""}`, style: data.style, role: sel ? "button" : undefined, tabindex: sel ? 0 : undefined, "aria-label": data.aria, title: data.title,
    onclick: sel, onkeydown: sel ? (e: KeyboardEvent) => { if (e.key === "Enter") sel(); } : undefined },
    h(Handle as any, { type: "target", position: Position.Left, id: "left", style: hidden, isConnectable: false }),
    h(Handle as any, { type: "target", position: Position.Top, id: "top", style: hidden, isConnectable: false }),
    data.content,
    h(Handle as any, { type: "source", position: Position.Right, id: "right", style: hidden, isConnectable: false }),
    h(Handle as any, { type: "source", position: Position.Bottom, id: "bottom", style: hidden, isConnectable: false }));
}
function StageNode({ data }: { data: FNode }) { return h("div", { class: "rf-stage", style: data.style }, data.content); }
const NODE_TYPES = { box: BoxNode, stage: StageNode };

function Refit() {
  const rf = useReactFlow(); const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { const el = ref.current!.closest(".react-flow")!; const ro = new ResizeObserver(() => rf.fitView({ padding: 0 })); ro.observe(el); return () => ro.disconnect(); }, []);
  return h("span", { ref, style: "display:none" });
}

export function FlowDiagram({ label, nodes, edges, W, H, maxWidth }: { label: string; nodes: FNode[]; edges: FEdge[]; W: number; H: number; maxWidth?: number }): El {
  const rfNodes = nodes.map(n => ({ id: n.id, type: n.kind || "box", position: { x: n.x || 0, y: n.y || 0 }, data: n as any, width: n.w, height: n.h,
    draggable: false, selectable: false, connectable: false, focusable: false, zIndex: n.z ?? (n.kind === "stage" ? -1 : 1), style: { width: n.w, height: n.h } }));
  const rfEdges = edges.map((e, i) => ({ id: `e${i}-${e.from}-${e.to}`, source: e.from, target: e.to, sourceHandle: e.fromSide || "right", targetHandle: e.toSide || "left",
    type: "default", selectable: false, focusable: false, label: e.label, labelStyle: { fill: "var(--text-2)", fontSize: 10 }, labelShowBg: false,
    style: { stroke: e.color || "#8aa0b8", strokeWidth: 1.2, strokeDasharray: e.dashed ? "3 3" : undefined },
    markerEnd: { type: MarkerType.ArrowClosed, color: e.color || "#8aa0b8", width: 14, height: 14 } }));
  return h("div", { class: "diagram rf", role: "img", "aria-label": label, style: `aspect-ratio:${W}/${H};${maxWidth ? `max-width:${maxWidth}px;` : ""}` },
    h(ReactFlowProvider as any, {}, h(ReactFlow as any, { nodes: rfNodes, edges: rfEdges, nodeTypes: NODE_TYPES, fitView: true, fitViewOptions: { padding: 0 }, minZoom: 0.1, maxZoom: 2,
      nodesDraggable: false, nodesConnectable: false, elementsSelectable: false, panOnDrag: false, panOnScroll: false, zoomOnScroll: false, zoomOnPinch: false, zoomOnDoubleClick: false,
      preventScrolling: false, nodesFocusable: false, edgesFocusable: false, disableKeyboardA11y: true, proOptions: { hideAttribution: true }, colorMode: "system" }, h(Refit, {}))));
}
