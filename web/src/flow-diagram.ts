// FlowDiagram — React Flow (through preact/compat) with a dagre layout: the service flow, the
// interpretation flow (parallel branches) and the plan task graph.
import dagre from "@dagrejs/dagre";
import { Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, useReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { useEffect, useRef } from "preact/hooks";
import { h } from "./vdom";
import type { El } from "./vdom";
import type { FNode, FlowProps, Layout } from "./diagram-common";

/** Lay out boxes left to right with dagre; parallel branches stack in one rank. Returns top-left positions. */
export function dagreLayout(nodes: { id: string; w: number; h: number }[], edges: { from: string; to: string }[], opts: { nodesep?: number; ranksep?: number; marginx?: number; marginy?: number } = {}): Layout {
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

export function FlowDiagram({ label, nodes, edges, W, H, maxWidth }: FlowProps): El {
  const rfNodes = nodes.map(n => ({ id: n.id, type: n.kind || "box", position: { x: n.x || 0, y: n.y || 0 }, data: n as any, width: n.w, height: n.h,
    draggable: false, selectable: false, connectable: false, focusable: false, zIndex: n.z ?? (n.kind === "stage" ? -1 : 1), style: { width: n.w, height: n.h } }));
  const rfEdges = edges.map((e, i) => ({ id: `e${i}-${e.from}-${e.to}`, source: e.from, target: e.to, sourceHandle: e.fromSide || "right", targetHandle: e.toSide || "left",
    type: "default", selectable: false, focusable: false, label: e.label, labelStyle: { fill: "var(--text-2)", fontSize: 10 }, labelShowBg: false,
    style: { stroke: e.color || "#8aa0b8", strokeWidth: 1.2, strokeDasharray: e.dashed ? "3 3" : undefined },
    markerEnd: { type: MarkerType.ArrowClosed, color: e.color || "#8aa0b8", width: 14, height: 14 } }));
  return h("div", { class: "diagram rf", role: "group", "aria-label": label, style: `aspect-ratio:${W}/${H};${maxWidth ? `max-width:${maxWidth}px;` : ""}` },
    h(ReactFlowProvider as any, {}, h(ReactFlow as any, { nodes: rfNodes, edges: rfEdges, nodeTypes: NODE_TYPES, fitView: true, fitViewOptions: { padding: 0 }, minZoom: 0.1, maxZoom: 2,
      nodesDraggable: false, nodesConnectable: false, elementsSelectable: false, panOnDrag: false, panOnScroll: false, zoomOnScroll: false, zoomOnPinch: false, zoomOnDoubleClick: false,
      preventScrolling: false, nodesFocusable: false, edgesFocusable: false, disableKeyboardA11y: true, proOptions: { hideAttribution: true }, colorMode: "system" }, h(Refit, {}))));
}
