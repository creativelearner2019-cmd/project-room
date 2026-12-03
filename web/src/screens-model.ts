import { h } from "./vdom";
import { FlowDiagram, GraphDiagram, dagreLayout, wrap } from "./diagrams";
import type { FEdge, FNode } from "./diagrams";
import type { El } from "./vdom";
import { CLOSED, REQ_TYPES, SETTLED, Rules } from "./rules";
import type { GNode } from "./rules";
import { ITEM_STATUS, TYPE_LABEL, btn, color, evidenceBlock, header, headline, pill, plural, sec } from "./ui";
import type { Ctx } from "./ui";
import { sourceDrawer } from "./screens-room";
import { Model } from "./model";
import { uploadDrawer } from "./screens-intake";
import { workspaceCompare } from "./screens-model2";

// Knowledge graph explorer, Service Fulfillment viewer, Network & Resource viewer.

export interface LNode { id: string; label: string; status: string; sub?: string }
export { wrap } from "./diagrams";
// Layered relationship diagram (columns of nodes, curved links, status colours, click to select), drawn with Cytoscape.js.
export function layered(cols: { title: string; nodes: LNode[] }[], edges: { from: string; to: string; status: string; label?: string }[], sel: string | undefined, onSel: (id: string) => void, hi?: Set<string>) {
  return h(GraphDiagram, { cols, edges, sel, onSel, hi, statusName: (st: string) => (ITEM_STATUS[st] || [st])[0] });
}
export function statusLegend(sts = ["approved", "proposed", "inferred", "incomplete", "conflict"]) {
  return h("div", { class: "legend" }, sts.map(st => h("span", {}, h("i", { style: `background:${color(st)}` }), ITEM_STATUS[st][0])), h("span", {}, "Dashed line = not yet approved"));
}

export function screenGraph(c: Ctx): El {
  const r = c.room; const [selId, mode] = (c.param || "").split("|");
  const withFlow = mode === "flow"; const osm = mode === "osm";
  const L = (n: GNode): LNode => ({ id: n.id, label: n.label, status: n.status, sub: TYPE_LABEL[n.type] });
  const by = (ts: string[]) => r.nodes.filter(n => ts.includes(n.type)).map(L);
  const OSM_COLS: [string, string[]][] = [["Catalog", ["domain", "product_spec", "cfs", "fulfillment_pattern"]],
    ["Orders & PSR", ["order_type", "order_item_spec", "decomposition_rule", "routing_rule", "mapping_rule", "parameter_binding", "transformation_sequence", "functional_area", "provider_function", "action_type", "relationship_type", "granularity", "data_structure"]],
    ["Orchestration", ["orchestration_process", "orchestration_sequence", "orchestration_stage"]], ["Functions & subprocesses", ["fulfillment_step", "subprocess"]],
    ["Tasks & runtime", ["manual_task", "automation_task", "xquery", "event_handler", "recognition_rule", "hosted_specification", "integration_contract", "concurrency_model", "composite_view", "fulfillment_mode"]],
    ["Systems, lifecycle & security", ["system", "fulfillment_state_map", "state_rule", "lifecycle_policy", "ponr_policy", "role", "workgroup"]]];
  const cols = osm ? OSM_COLS.map(([title, ts]) => ({ title, nodes: by(ts) })).filter(x => x.nodes.length) : [
    { title: "Sources", nodes: r.sources.map(sr => ({ id: sr.id, label: sr.title, status: "approved", sub: "Source" })) },
    { title: "Requirements & decisions", nodes: by(REQ_TYPES) },
    ...(withFlow ? [{ title: "Fulfillment steps", nodes: by(["fulfillment_step"]) }] : []),
    { title: "Product specs", nodes: by(["product_spec"]) }, { title: "Patterns & CFS", nodes: by(["fulfillment_pattern", "cfs"]) }, { title: "RFS", nodes: by(["rfs"]) },
    { title: "Resources, network, systems", nodes: by(["resource_logical", "resource_physical", "network_entity", "system"]) },
  ];
  const evEdges = osm ? [] : r.nodes.filter(n => !withFlow ? n.type !== "fulfillment_step" : true).flatMap(n => [...new Set(n.ev.map(e => e.split("#")[0]))].map(sid => ({ from: sid, to: n.id, status: "approved", label: "evidence" })));
  const shown = new Set(cols.flatMap(x => x.nodes.map(n => n.id)));
  const edges = [...evEdges, ...r.edges.filter(e => (e.rel !== "next" || withFlow) && (!osm || (shown.has(e.from) && shown.has(e.to)))).map(e => ({ ...e, label: e.type }))];
  const sel = r.nodes.find(n => n.id === selId); const selSrc = r.sources.find(x => x.id === selId);
  const hi = selId ? new Set([selId, ...edges.filter(e => e.from === selId || e.to === selId).flatMap(e => [e.from, e.to])]) : undefined;
  const pick = (id: string) => c.go("graph", `${id === selId ? "" : id}|${mode || ""}`);
  const related = sel ? r.edges.filter(e => e.from === sel.id || e.to === sel.id) : [];
  const finds = sel ? r.findings.filter(f => f.affects.includes(sel.id)) : [];
  const tasks = sel ? r.plan.tasks.filter(t => t.blockers.some(b => finds.some(f => f.id === b))) : [];
  return h("div", {}, header(c),
    headline("Every item links back to its evidence and forward to what depends on it.", "Select an item to highlight its neighbours. Proposed and inferred links stay dashed until reviewed; approved plans and specs use approved links only."),
    h("div", { class: "card" },
      h("div", { class: "chips", style: "margin-bottom:12px" }, h("button", { class: `chip ${withFlow ? "on" : ""}`, onclick: () => c.go("graph", `${selId || ""}|${withFlow ? "" : "flow"}`) }, "Include fulfillment steps"),
        h("button", { class: `chip ${osm ? "on" : ""}`, onclick: () => c.go("graph", `${selId || ""}|${osm ? "" : "osm"}`) }, "OSM orchestration layer"),
        selId ? h("button", { class: "chip", onclick: () => c.go("graph", `|${mode || ""}`) }, "Clear selection") : null),
      layered(cols, edges, selId, pick, hi), statusLegend()),
    sel ? h("div", { class: "grid2", style: "margin-top:30px" },
      sec(TYPE_LABEL[sel.type], sel.label, `${sel.id} · ${(ITEM_STATUS[sel.status] || [sel.status])[0]}`,
        sel.rationale ? h("p", {}, sel.rationale) : null, h("div", { class: "sec-label" }, "Evidence"), evidenceBlock(r, sel.ev),
        h("div", { class: "btns" }, btn("Open in review queue", () => c.go("review", sel.id)), btn(sel.type === "fulfillment_step" ? "Show in service flow" : "Trace resources", () => c.go(sel.type === "fulfillment_step" ? "sf" : "nrm", sel.id), "quiet"))),
      sec("Connected items", `${plural(related.length, "relationship")}`, "Click to move through the graph.",
        h("table", { class: "t" }, h("tbody", {}, related.map(e => { const o = r.nodes.find(n => n.id === (e.from === sel.id ? e.to : e.from))!;
          return h("tr", { class: "click", onclick: () => pick(o.id) }, h("td", {}, e.from === sel.id ? `→ ${e.type}` : `← ${e.type}`), h("td", {}, o.label), h("td", { class: "num" }, pill(e.status))); }))),
        finds.length ? h("div", {}, h("div", { class: "sec-label", style: "margin-top:14px" }, "Gaps"), finds.map(f => h("p", {}, pill(f.status), " ", f.title))) : null,
        tasks.length ? h("div", {}, h("div", { class: "sec-label", style: "margin-top:14px" }, "Tasks affected"), tasks.map(t => h("p", {}, `${t.id} ${t.title}`))) : null))
      : selSrc ? h("div", { style: "margin-top:24px" }, btn(`Open ${selSrc.title}`, () => sourceDrawer(c, selSrc))) : null);
}

export const STAGES = ["intake", "validation", "decomposition", "orchestration", "activation", "completion"];
export function screenSF(c: Ctx): El {
  const r = c.room; const [selId, aud] = (c.param || "").split("|"); const impl = aud === "impl";
  const steps = r.nodes.filter(n => n.type === "fulfillment_step" && n.stage !== "exception");
  if (!steps.length) return h("div", {}, header(c), headline("No order flow yet.", "Fulfillment steps appear here once documents are extracted."), h("div", { class: "btns" }, btn("Add documents", () => uploadDrawer(c))));
  const exc = r.nodes.filter(n => n.type === "fulfillment_step" && n.stage === "exception");
  const bw = 108, bh = 50, y0 = 50;
  const pick = (id: string) => c.go("sf", `${id === selId ? "" : id}|${aud || ""}`);
  const chain = steps.slice(0, -1).map((n, i) => ({ n, next: steps[i + 1], e: r.edges.find(e => e.from === n.id && e.to === steps[i + 1].id) }));
  // dagre places the steps left to right; every step stays in one row, as an order journey reads
  const lay = dagreLayout(steps.map(n => ({ id: n.id, w: bw, h: bh })), steps.slice(0, -1).map((n, i) => ({ from: n.id, to: steps[i + 1].id })), { ranksep: 26, marginx: 20 });
  const xs = new Map(steps.map(n => [n.id, lay.pos.get(n.id)!.x]));
  const box = (n: GNode, x: number, y: number): FNode => { const lines = wrap(n.label, 15);
    return { id: n.id, x, y, w: bw, h: bh, aria: n.label, onSel: () => pick(n.id),
      style: `background:var(--panel);border:${n.id === selId ? 2.2 : 1.4}px ${n.stage === "exception" ? "dashed" : "solid"} ${n.id === selId ? "var(--text)" : color(n.status)};border-radius:6px;box-shadow:inset 0 -5px 0 ${color(n.status)};display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:11px;line-height:13px;color:var(--text);text-align:center;cursor:pointer`,
      content: h("div", {}, lines.map((l, i) => h("div", {}, i ? ` ${l}` : l))) }; };  // the space keeps the name readable as one phrase
  const nodes: FNode[] = STAGES.map(st => { const ids = steps.filter(n => n.stage === st).map(n => xs.get(n.id)!); return { st, x0: Math.min(...ids), x1: Math.max(...ids) + bw }; }).filter(x => isFinite(x.x0))
    .map(sp => ({ id: `stage-${sp.st}`, kind: "stage" as const, x: sp.x0 - 6, y: 8, w: sp.x1 - sp.x0 + 12, h: 100,
      style: "width:100%;height:100%;border-radius:8px;background:rgba(255,255,255,.035);border:1px solid var(--line-soft);position:relative",
      content: h("span", { style: "position:absolute;left:6px;top:-15px;font-size:10.5px;font-weight:600;color:var(--text-2)" }, sp.st[0].toUpperCase() + sp.st.slice(1)) }));
  nodes.push(...steps.map(n => box(n, xs.get(n.id)!, y0)));
  nodes.push({ id: "top-edge", kind: "stage", x: 0, y: -12, w: 1, h: 1, style: "", content: null as any });  // room for the stage labels above the boxes
  const edges: FEdge[] = chain.filter(x => x.e).map(x => ({ from: x.n.id, to: x.next.id, dashed: x.e!.status !== "approved" }));
  const fx = exc[0]; const failFrom = fx ? r.edges.find(e => e.to === fx.id && xs.has(e.from))?.from : undefined;
  const fromId = failFrom ?? steps[Math.max(0, steps.length - 2)].id;
  if (fx) { nodes.push(box(fx, xs.get(fromId)!, 150)); edges.push({ from: fromId, to: fx.id, fromSide: "bottom", toSide: "top", color: "#d8392a", dashed: true, label: "on failure" }); }
  const W = Math.max(lay.W, 1000), H = fx ? 210 : 118;
  const svg = h(FlowDiagram, { label: "End-to-end fulfillment flow", nodes, edges, W, H });
  const sel = r.nodes.find(n => n.id === selId);
  // catalog mapping rows: one per RFS
  const rows = r.nodes.filter(n => n.type === "rfs").map(rfs => {
    const cfs = r.edges.filter(e => e.to === rfs.id && r.nodes.find(n => n.id === e.from)?.type === "cfs").map(e => r.nodes.find(n => n.id === e.from)!);
    const ps = cfs.flatMap(cf => r.edges.filter(e => e.to === cf.id).map(e => r.nodes.find(n => n.id === e.from)!)).filter(n => n?.type === "product_spec");
    const fsteps = r.edges.filter(e => e.to === rfs.id && e.rel === "fulfils").map(e => r.nodes.find(n => n.id === e.from)!);
    const out = (t: string[]) => r.edges.filter(e => e.from === rfs.id).map(e => r.nodes.find(n => n.id === e.to)!).filter(n => n && t.includes(n.type));
    return { ps, cfs, rfs: [rfs], fsteps, sys: out(["system"]), res: out(["resource_logical", "resource_physical"]) };
  });
  const hasRfs = rows.length > 0;
  const byId = (id: string) => r.nodes.find(n => n.id === id)!;
  const psRows = r.nodes.filter(n => n.type === "product_spec").map(ps => {
    const out = (t: string) => r.edges.filter(e => e.from === ps.id && byId(e.to)?.type === t);
    const pats = out("fulfillment_pattern");
    const stepsOf = [...new Set(pats.flatMap(e => r.edges.filter(x => x.from === e.to && x.rel === "has_step").map(x => x.to)))].map(byId);
    const sys = [...new Set(stepsOf.flatMap(st => r.edges.filter(x => x.from === st.id && byId(x.to)?.type === "system").map(x => x.to)))].map(byId);
    return { ps: [ps], cfs: out("cfs").map(e => byId(e.to)), pats: pats.map(e => ({ n: byId(e.to), lob: e.qualifier })), steps: stepsOf, sys };
  });
  const cell = (ns: GNode[]) => h("td", {}, ns.length ? ns.map(n => h("div", {}, h("a", { onclick: () => c.go("graph", n.id + "|"), style: `color:var(--text);border-left:3px solid ${color(n.status)};padding-left:6px` }, n.label), impl ? h("span", { class: "note" }, ` ${n.id}`) : null))
    : h("span", { class: "why" }, "Missing"));
  const reqs = sel ? r.edges.filter(e => e.to === sel.id && e.rel === "constrains").map(e => r.nodes.find(n => n.id === e.from)!) : [];
  return h("div", {}, header(c),
    headline("Order journey from intake to completion, traced to the catalog.", "Each step shows its review state. Inferred steps come from the standard OSM pattern, not from your sources, and need confirmation."),
    h("div", { class: "card" }, h("div", { class: "chips", style: "margin-bottom:10px" },
      h("button", { class: `chip ${!impl ? "on" : ""}`, onclick: () => c.go("sf", `${selId || ""}|`) }, "Business view"), h("button", { class: `chip ${impl ? "on" : ""}`, onclick: () => c.go("sf", `${selId || ""}|impl`) }, "Implementation view"),
      r.workspace ? h("span", { class: "pill amber" }, `Incremental update of ${r.workspace.counts.projects} existing projects`) : h("span", { class: "pill outline" }, "Net-new workspace · no existing baseline to compare")),
      svg, statusLegend()),
    sel ? h("div", { class: "card", style: "margin-top:18px" }, h("div", { style: "display:flex;gap:10px;align-items:center" }, h("b", {}, sel.label), pill(sel.status)),
      sel.rationale ? h("p", {}, sel.rationale) : null, evidenceBlock(r, sel.ev),
      reqs.length ? h("p", {}, h("b", {}, "Constrained by: "), reqs.map(q => q.label).join("; ")) : null,
      r.findings.filter(f => f.affects.includes(sel.id) && !CLOSED.includes(f.status)).map(f => h("p", { class: "why" }, `${f.id}: ${f.title}`)),
      h("div", { class: "btns" }, btn("Review this step", () => c.go("review", sel.id), "quiet"))) : null,
    h("div", { style: "margin-top:34px" }, productCfsRelationships(c)),
    h("div", { style: "margin-top:34px" }, sec("Catalog mapping", hasRfs ? "Product Specification → CFS → RFS → fulfillment → systems and resources" : "Product Specification → CFS → fulfillment pattern → steps → systems", "Coloured bar = review state. Gaps show as Missing.",
      hasRfs ? h("table", { class: "t" }, h("thead", {}, h("tr", {}, ["Product Spec", "CFS", "RFS", "Fulfillment steps", "Systems", "Resources"].map(x => h("th", {}, x)))),
        h("tbody", {}, rows.map(rw => h("tr", {}, cell(rw.ps), cell(rw.cfs), cell(rw.rfs), cell(rw.fsteps), cell(rw.sys), cell(rw.res)))))
      : h("table", { class: "t" }, h("thead", {}, h("tr", {}, ["Product Spec", "CFS", "Fulfillment pattern (line of business)", "Fulfillment steps", "Systems"].map(x => h("th", {}, x)))),
        h("tbody", {}, psRows.map(rw => h("tr", {}, cell(rw.ps), cell(rw.cfs),
          h("td", {}, rw.pats.length ? rw.pats.map(p => h("div", {}, h("a", { onclick: () => c.go("graph", p.n.id + "|"), style: `color:var(--text);border-left:3px solid ${color(p.n.status)};padding-left:6px` }, p.n.label), p.lob ? h("span", { class: "note" }, ` ${p.lob}`) : null)) : h("span", { class: "why" }, "Missing")),
          cell(rw.steps), cell(rw.sys)))))),
      hasRfs ? null : h("p", { class: "note" }, "This room has no RFS yet, so rows start from product specs. A spec with two patterns needs a routing rule by line of business."),
      h("p", { class: "note" }, "Views are read-only. Any change goes through the review queue.")),
    h("div", { style: "margin-top:34px" }, workspaceCompare(c)));
}

export function screenNRM(c: Ctx): El {
  const r = c.room; const selId = c.param;
  const L = (n: GNode): LNode => ({ id: n.id, label: n.label, status: n.status, sub: TYPE_LABEL[n.type] });
  const by = (ts: string[]) => r.nodes.filter(n => ts.includes(n.type)).map(L);
  const cols = [{ title: "Customer-facing", nodes: by(["cfs"]) }, { title: "Resource-facing", nodes: by(["rfs"]) },
    { title: "Logical & physical resources", nodes: by(["resource_logical", "resource_physical"]) }, { title: "Network entities & systems", nodes: by(["network_entity", "system"]) }];
  const edges = r.edges.filter(e => cols.some(cl => cl.nodes.some(n => n.id === e.from)) && cols.some(cl => cl.nodes.some(n => n.id === e.to))).map(e => ({ ...e, label: e.type }));
  const trace = selId ? [selId, ...Rules.upstream(r, selId)] : [];
  const hi = selId ? new Set([...trace, ...Rules.downstream(r, selId)]) : undefined;
  // missing information, computed
  const missing: [string, string, string][] = [];
  for (const rf of r.nodes.filter(n => n.type === "rfs")) {
    const res = r.edges.filter(e => e.from === rf.id).map(e => r.nodes.find(n => n.id === e.to)!).filter(n => n && n.type.startsWith("resource"));
    if (!res.length) missing.push([rf.label, "No resource assigned", rf.id]);
    for (const x of res) if (!SETTLED.includes(x.status)) missing.push([`${rf.label} → ${x.label}`, `Resource is ${ITEM_STATUS[x.status][0].toLowerCase()}: ${x.rationale || ""}`, x.id]);
  }
  for (const x of r.nodes.filter(n => n.type === "resource_physical")) if (!r.edges.some(e => e.from === x.id && r.nodes.find(n => n.id === e.to)?.type === "network_entity")) missing.push([x.label, "No network entity or location linked", x.id]);
  for (const x of r.nodes.filter(n => ["system", "network_entity"].includes(n.type) && n.status === "inferred")) missing.push([x.label, `Inferred, not in sources: ${x.rationale || ""}`, x.id]);
  const sel = r.nodes.find(n => n.id === selId);
  const chain = trace.map(id => r.nodes.find(n => n.id === id)!).filter(Boolean);
  return h("div", {}, header(c),
    headline(`${plural(missing.length, "resource gap")} must be closed before the resource model is complete.`, "Select a resource to trace it back to the services and requirements that need it."),
    h("div", { class: "card" }, layered(cols, edges, selId, id => c.go("nrm", id === selId ? undefined : id), hi), statusLegend(),
      h("p", { class: "note" }, "Discovery, reconciliation and discrepancy views appear when sources describe them; none do in this room.")),
    h("div", { class: "grid2", style: "margin-top:30px" },
      sec("Missing network & resource information", plural(missing.length, "gap"), "Computed from the graph: unassigned services, unreviewed resources, missing locations, inferred systems.",
        h("table", { class: "t" }, h("tbody", {}, missing.map(([w, d, id]) => h("tr", { class: "click", onclick: () => c.go("nrm", id) }, h("td", {}, h("b", {}, w), h("div", { class: "note" }, d))))))),
      sel ? sec("Reverse trace", sel.label, `${TYPE_LABEL[sel.type]} · ${(ITEM_STATUS[sel.status] || [sel.status])[0]}`,
        h("table", { class: "t" }, h("tbody", {}, chain.map(n => h("tr", { class: "click", onclick: () => c.go("graph", n.id + "|") }, h("td", {}, TYPE_LABEL[n.type]), h("td", {}, n.label), h("td", { class: "num" }, pill(n.status)))))),
        h("div", { class: "btns" }, btn("Review this item", () => c.go("review", sel.id), "quiet")))
        : sec("Reverse trace", "Select a resource", "The trace lists every service, product and requirement upstream of it.")));
}

/** Product specification → CFS with the Primary / Auxiliary relationship that spec.json carries in productSpecCfsMappings. */
export function productCfsRelationships(c: Ctx): El {
  const r = c.room; const g = new Model.Graph(r);
  const canDecide = Rules.has(r, "reviewer") || Rules.has(r, "approver");
  const ps = r.nodes.filter(n => n.type === "product_spec" && !["rejected", "not_applicable"].includes(n.status));
  const byId = (id: string) => r.nodes.find(n => n.id === id)!;
  type Row = { p: GNode; cfs?: GNode; e?: any; q: string; pat?: GNode };
  const rows: Row[] = ps.flatMap((p): Row[] => {
    const es = g.out(p.id, "realizes");
    const pat = g.out(p.id, "selects_pattern").map(e => byId(e.to))[0];
    return es.length ? es.map((e: any) => ({ p, cfs: byId(e.to), e, q: e.qualifier ? String(e.qualifier)[0].toUpperCase() + String(e.qualifier).slice(1).toLowerCase() : "",
      pat: pat || g.out(e.to, "uses_pattern").map((x: any) => byId(x.to))[0] })) : [{ p, cfs: undefined, e: undefined, q: "", pat }];
  });
  // primary first within each CFS, then auxiliaries; products without a CFS last
  const order = (x: Row) => [x.cfs ? x.cfs.label : "~", x.q === "Auxiliary" ? 1 : 0, x.p.label].join("|");
  rows.sort((a, b) => order(a).localeCompare(order(b)));
  const mapped = rows.filter(x => x.cfs);
  const nPrim = mapped.filter(x => x.q === "Primary").length, nAux = mapped.filter(x => x.q === "Auxiliary").length, nNone = mapped.length - nPrim - nAux;
  const unmapped = rows.filter(x => !x.cfs).length;
  const link = (n: GNode) => h("a", { onclick: () => c.go("review", n.id), style: `color:var(--text);border-left:3px solid ${color(n.status)};padding-left:6px`, title: `Open ${n.label} in the review queue` }, n.label);
  const relCell = (x: Row) => {
    if (!x.cfs) return h("td", {}, h("span", { class: "note" }, "No CFS"));
    const tag = x.q ? h("span", { class: `pill ${x.q === "Primary" ? "teal" : "outline"}` }, x.q) : h("span", { class: "pill amber", title: "The source does not say. spec.json uses the ontology default, Primary." }, "Not stated · Primary by default");
    if (!canDecide) return h("td", {}, tag);
    return h("td", {}, h("label", { class: "relsel" },
      h("select", { "aria-label": `Relationship of ${x.p.label} to ${x.cfs.label}`, onchange: async (ev: Event) => {
        const v = (ev.target as HTMLSelectElement).value; if (!v) return;
        await c.act("set_relationship", { product_id: x.p.id, cfs_id: x.cfs!.id, relationship: v });
      } },
        x.q ? null : h("option", { value: "", selected: true }, "Not stated (Primary by default)"),
        h("option", { value: "Primary", selected: x.q === "Primary" }, "Primary"), h("option", { value: "Auxiliary", selected: x.q === "Auxiliary" }, "Auxiliary"))));
  };
  return sec("Product to CFS", "Product specification → customer-facing service relationships",
    `${plural(ps.length, "product specification")} · ${mapped.length} mapping${mapped.length === 1 ? "" : "s"}: ${nPrim} primary, ${nAux} auxiliary${nNone ? `, ${nNone} not stated` : ""}${unmapped ? ` · ${unmapped} with no CFS` : ""}.`,
    rows.length ? h("div", { class: "card" }, h("table", { class: "t" },
      h("thead", {}, h("tr", {}, ["Product specification", "Relationship", "Customer-facing service", "Fulfillment pattern", "Review state"].map(t => h("th", {}, t)))),
      h("tbody", {}, rows.map(x => h("tr", {}, h("td", {}, link(x.p)), relCell(x),
        h("td", {}, x.cfs ? link(x.cfs) : h("span", { class: "note" }, "Allowed: not fulfilled through a CFS")),
        h("td", {}, x.pat ? x.pat.label : h("span", { class: "note" }, "—")),
        h("td", {}, pill(x.e && x.e.status !== "approved" ? x.e.status : x.p.status)))))),
      h("p", { class: "note" }, "A product has one Primary CFS; Auxiliary CFS add to it. The relationship goes to spec.json as productSpecCfsMappings.relationship. Changing an approved mapping sends the plan back for re-review."))
    : h("p", { class: "empty" }, "No product specifications yet."));
}
