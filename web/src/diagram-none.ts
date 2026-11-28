// Stand-in for graph-diagram.ts and flow-diagram.ts on pages built without that diagram library.
// The screens that draw these diagrams are not opened on such pages (main.ts hands them to the host),
// so these only render if something unexpected reaches them: a short notice instead of a diagram.
import { h } from "./vdom";
import type { El } from "./vdom";
import type { FlowProps, GraphProps, Layout } from "./diagram-common";

const notice = (what: string): El => h("div", { class: "diagram", role: "note" }, `The ${what} opens on its own screen.`);
export function GraphDiagram(_p: GraphProps): El { return notice("relationship diagram"); }
export function FlowDiagram(p: FlowProps): El { return notice(p.label.toLowerCase()); }
export function dagreLayout(nodes: { id: string; w: number; h: number }[], _edges: { from: string; to: string }[], _opts: object = {}): Layout {
  return { pos: new Map(nodes.map(n => [n.id, { x: 0, y: 0 }])), W: 0, H: 0 };
}
