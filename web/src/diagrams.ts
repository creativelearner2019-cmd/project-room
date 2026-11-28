// Diagram components. The screens import from here.
//   GraphDiagram — Cytoscape.js (graph-diagram.ts)
//   FlowDiagram and dagreLayout — React Flow + dagre (flow-diagram.ts)
// Both keep the status colours, dashed links that are not approved yet, the selection highlight and an
// accessible name for every clickable node ("<label>, <status>"). The legends stay in the screens.
// Each screen page is built with only the diagram library it draws (vite.config.ts): on other pages
// these two modules are replaced by diagram-none.ts, and their screens open through the host instead.
export { STATUS_COLOR, wrap } from "./diagram-common";
export type { FEdge, FNode, GEdgeLike, LNode } from "./diagram-common";
export { GraphDiagram } from "./graph-diagram";
export { FlowDiagram, dagreLayout } from "./flow-diagram";
