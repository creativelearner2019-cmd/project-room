// GraphDiagram — Cytoscape.js: the knowledge graph (including the OSM orchestration layer view), the
// Network & resource view and the Explore graph. Nodes sit in columns, as before.
import cytoscape from "cytoscape";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { h } from "./vdom";
import type { El } from "./vdom";
import { DASHED, colorOf, cssVar, useTheme, wrap } from "./diagram-common";
import type { GraphProps, LNode } from "./diagram-common";

const bw = 156, bh = 38, colGap = 44, rowGap = 14, top = 34;
type Pt = { x: number; y: number };

/** The curve of one link, as the original SVG drew it: a cubic from the right side of the left box to the left
 *  side of the right box with level handles half a column gap long, or, within a column, a loop out to the
 *  right. Cytoscape's unbundled bezier takes control points relative to the line between the endpoints
 *  ("edge-distances: endpoints"), from source to target, so each handle is converted to a weight along that
 *  line and a distance across it. */
export function curve(a: Pt, b: Pt, same: boolean): { "control-point-weights": string; "control-point-distances": string } {
  let p1: Pt, p2: Pt, c1: Pt, c2: Pt;
  if (same) {
    const x = a.x + bw, k = 18 + Math.abs(b.y - a.y) / 8;
    p1 = { x, y: a.y + bh / 2 }; p2 = { x, y: b.y + bh / 2 }; c1 = { x: x + k, y: p1.y }; c2 = { x: x + k, y: p2.y };
  } else {
    const ltr = b.x > a.x, [l, r] = ltr ? [a, b] : [b, a];
    const x1 = l.x + bw, y1 = l.y + bh / 2, x2 = r.x, y2 = r.y + bh / 2;
    const h1 = { x: x1 + colGap / 2, y: y1 }, h2 = { x: x2 - colGap / 2, y: y2 };
    // the link runs from its source: left to right, or right to left with the handles in reverse
    [p1, p2, c1, c2] = ltr ? [{ x: x1, y: y1 }, { x: x2, y: y2 }, h1, h2] : [{ x: x2, y: y2 }, { x: x1, y: y1 }, h2, h1];
  }
  const dx = p2.x - p1.x, dy = p2.y - p1.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
  const rel = (c: Pt) => { const vx = c.x - p1.x, vy = c.y - p1.y; return [(vx * ux + vy * uy) / len, vy * ux - vx * uy]; };  // Cytoscape measures distance to the left of source→target
  const [w1, d1] = rel(c1), [w2, d2] = rel(c2);
  const f = (n: number) => String(Math.round(n * 1000) / 1000);
  return { "control-point-weights": `${f(w1)} ${f(w2)}`, "control-point-distances": `${f(d1)} ${f(d2)}` };
}

export function GraphDiagram(p: GraphProps): El {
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
      ...nodes.map(n => { const q = pos.get(n.id)!; return { data: { id: n.id, kind: "node", color: colorOf(n.status), sel: n.id === p.sel ? 1 : 0, dim: near(n.id) ? 0 : 1 }, position: { x: q.x + bw / 2, y: q.y + bh / 2 },
        // the status bar on the left edge, as before: a hard-stop gradient in the status colour
        style: { "background-gradient-stop-colors": `${colorOf(n.status)} ${colorOf(n.status)} ${panel} ${panel}` } as any }; }),
      ...p.edges.filter(e => pos.has(e.from) && pos.has(e.to)).map((e, i) => {
        const a = pos.get(e.from)!, b = pos.get(e.to)!; const same = a.x === b.x; const ltr = b.x >= a.x;
        return { data: { id: `__e${i}`, source: e.from, target: e.to, kind: same ? "same" : ltr ? "ltr" : "rtl", color: e.status === "conflict" ? "#d8392a" : e.status === "approved" ? "#8aa0b8" : "#6b7f96",
          dashed: DASHED.includes(e.status) ? 1 : 0, on: near(e.from) && near(e.to) ? 1 : 0 }, style: curve(a, b, same) as any };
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
          "border-width": 1.3, "border-color": "data(color)" } as any },
        { selector: "node[sel = 1]", style: { "border-color": text, "border-width": 2.2 } },
        { selector: "node[dim = 1]", style: { opacity: 0.3 } },
        { selector: "edge", style: { width: 1.4, "line-color": "data(color)", "curve-style": "unbundled-bezier", "edge-distances": "endpoints",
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
  return h("div", { class: "diagram cy", role: "group", "aria-label": "Relationship diagram", style: `position:relative;max-width:${Math.round(W * 1.15)}px;aspect-ratio:${W}/${H}` },
    h("div", { ref: box, style: "position:absolute;inset:0" }),
    // the labels, drawn at the node's own coordinates as the original SVG drew them (left-aligned 12 units in,
    // one or two lines) and scaling with the diagram; decorative, since each button below carries the full name
    h("div", { class: "cy-hit", "aria-hidden": "true" }, nodes.map(n => { const r = rects[n.id]; if (!r) return null; const lines = wrap(n.label, 24);
      return h("svg", { viewBox: `0 0 ${bw} ${bh}`, style: `position:absolute;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;overflow:visible${near(n.id) ? "" : ";opacity:.3"}` },
        lines.map((l, i) => h("text", { x: 12, y: lines.length === 1 ? 23 : 16 + i * 13, "font-size": 11, fill: "var(--text)" }, l))); })),
    // a focusable button over every node: mouse clicks, the keyboard and screen readers reach the same nodes
    h("div", { class: "cy-hit" }, p.cols.map(col => [h("span", { class: "sr-only" }, col.title), col.nodes.map(n => { const r = rects[n.id];
      return h("button", { type: "button", class: "node-rect", "aria-label": `${n.label}, ${p.statusName(n.status)}`, title: tip(n), "aria-pressed": n.id === p.sel,
        style: r ? `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px` : "display:none", onclick: () => p.onSel(n.id) }); })])));
}
