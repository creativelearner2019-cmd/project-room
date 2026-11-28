import { h, s } from "./vdom";
import type { El } from "./vdom";
import { CLOSED, REQ_TYPES, SETTLED, Rules } from "./rules";
import type { GNode } from "./rules";
import { ITEM_STATUS, TYPE_LABEL, btn, color, evidenceBlock, header, headline, pill, plural, sec } from "./ui";
import type { Ctx } from "./ui";
import { sourceDrawer } from "./screens-room";
import { uploadDrawer } from "./screens-intake";
import { workspaceCompare } from "./screens-model2";

// Knowledge graph explorer, Service Fulfillment viewer, Network & Resource viewer.

export interface LNode { id: string; label: string; status: string; sub?: string }
export function wrap(t: string, max: number): string[] {
  const out: string[] = []; let line = "";
  for (let w of t.split(" ")) { if (w.length > max) w = w.slice(0, max - 1) + "…"; if ((line + " " + w).trim().length > max && line) { out.push(line); line = w; } else line = (line + " " + w).trim(); }
  if (line) out.push(line); return out.slice(0, 2);
}
// Layered diagram: columns of nodes, curved links, status colours, click to select.
export function layered(cols: { title: string; nodes: LNode[] }[], edges: { from: string; to: string; status: string; label?: string }[], sel: string | undefined, onSel: (id: string) => void, hi?: Set<string>) {
  const bw = 156, bh = 38, colGap = 44, rowGap = 14, top = 34;
  const W = cols.length * bw + (cols.length - 1) * colGap + 56;
  const pos = new Map<string, { x: number; y: number }>();
  let maxH = 0;
  cols.forEach((col, ci) => col.nodes.forEach((n, ri) => { const p = { x: 16 + ci * (bw + colGap), y: top + ri * (bh + rowGap) }; pos.set(n.id, p); maxH = Math.max(maxH, p.y + bh); }));
  const H = maxH + 20;
  const near = (id: string) => !hi || hi.has(id);
  return s("svg", { class: "diagram", viewBox: `0 0 ${W} ${H}`, style: `max-width:${Math.round(W * 1.15)}px`, role: "img", "aria-label": "Relationship diagram" },
    cols.map((col, ci) => s("text", { x: 16 + ci * (bw + colGap), y: 18, "font-size": 11, "font-weight": 600, fill: "var(--text-2)" }, col.title)),
    edges.filter(e => pos.has(e.from) && pos.has(e.to)).map(e => {
      const a = pos.get(e.from)!, b = pos.get(e.to)!;
      let d: string;
      if (a.x === b.x) { const x = a.x + bw, k = 18 + Math.abs(b.y - a.y) / 8; d = `M${x} ${a.y + bh / 2}C${x + k} ${a.y + bh / 2} ${x + k} ${b.y + bh / 2} ${x} ${b.y + bh / 2}`; }
      else { const [l, rt] = b.x > a.x ? [a, b] : [b, a]; const x1 = l.x + bw, y1 = l.y + bh / 2, x2 = rt.x, y2 = rt.y + bh / 2;
        d = `M${x1} ${y1}C${x1 + colGap / 2} ${y1} ${x2 - colGap / 2} ${y2} ${x2} ${y2}`; }
      const on = near(e.from) && near(e.to);
      return s("path", { d, fill: "none", stroke: e.status === "conflict" ? "#d8392a" : e.status === "approved" ? "#8aa0b8" : "#6b7f96", "stroke-width": on ? 1.4 : 0.8,
        "stroke-dasharray": ["proposed", "inferred", "incomplete"].includes(e.status) ? "4 3" : null, opacity: on ? 1 : 0.18 }, s("title", {}, `${e.label || ""} (${e.status})`));
    }),
    cols.flatMap(col => col.nodes.map(n => {
      const p = pos.get(n.id)!; const on = near(n.id); const lines = wrap(n.label, 24);
      return s("g", { class: "node-rect", tabindex: 0, role: "button", "aria-label": `${n.label}, ${(ITEM_STATUS[n.status] || [n.status])[0]}`, opacity: on ? 1 : 0.3, onclick: () => onSel(n.id), onkeydown: (ev: KeyboardEvent) => { if (ev.key === "Enter") onSel(n.id); } },
        s("rect", { x: p.x, y: p.y, width: bw, height: bh, rx: 6, fill: "var(--panel)", stroke: n.id === sel ? "var(--text)" : color(n.status), "stroke-width": n.id === sel ? 2.2 : 1.3 }),
        s("rect", { x: p.x, y: p.y, width: 5, height: bh, rx: 2, fill: color(n.status) }),
        lines.map((l, i) => s("text", { x: p.x + 12, y: p.y + (lines.length === 1 ? 23 : 16 + i * 13), "font-size": 11, fill: "var(--text)" }, l)),
        s("title", {}, `${n.label} — ${(ITEM_STATUS[n.status] || [n.status])[0]}${n.sub ? " · " + n.sub : ""}`));
    })));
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
  const W = 1000, bw = 108, gx = (W - 40 - bw * steps.length) / (steps.length - 1), y0 = 64, bh = 50;
  const xs = new Map(steps.map((n, i) => [n.id, 20 + i * (bw + gx)]));
  const stageSpan = STAGES.map(st => { const ids = steps.filter(n => n.stage === st).map(n => xs.get(n.id)!); return { st, x0: Math.min(...ids), x1: Math.max(...ids) + bw }; }).filter(x => isFinite(x.x0));
  const pick = (id: string) => c.go("sf", `${id === selId ? "" : id}|${aud || ""}`);
  const box = (n: GNode, x: number, y: number) => { const lines = wrap(n.label, 15);
    return s("g", { class: "node-rect", tabindex: 0, role: "button", "aria-label": n.label, onclick: () => pick(n.id), onkeydown: (ev: KeyboardEvent) => { if (ev.key === "Enter") pick(n.id); } },
      s("rect", { x, y, width: bw, height: bh, rx: 6, fill: "var(--panel)", stroke: n.id === selId ? "var(--text)" : color(n.status), "stroke-width": n.id === selId ? 2.2 : 1.4, "stroke-dasharray": n.stage === "exception" ? "4 3" : null }),
      s("rect", { x, y: y + bh - 5, width: bw, height: 5, rx: 2, fill: color(n.status) }),
      lines.map((l, i) => s("text", { x: x + bw / 2, y: y + (lines.length === 1 ? 26 : 20 + i * 13), "text-anchor": "middle", "font-size": 11, fill: "var(--text)" }, l))); };
  const fx = exc[0]; const failFrom = fx ? r.edges.find(e => e.to === fx.id && xs.has(e.from))?.from : undefined;
  const f6x = (failFrom ? xs.get(failFrom) : undefined) ?? xs.get(steps[Math.max(0, steps.length - 2)].id)!;
  const svg = s("svg", { class: "diagram", viewBox: `0 0 ${W} 210`, role: "img", "aria-label": "End-to-end fulfillment flow" },
    s("defs", {}, s("marker", { id: "sfa", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto" }, s("path", { d: "M0 0L10 5L0 10z", fill: "#8aa0b8" }))),
    stageSpan.map(sp => s("g", {}, s("rect", { x: sp.x0 - 6, y: 22, width: sp.x1 - sp.x0 + 12, height: 100, rx: 8, fill: "rgba(255,255,255,.035)", stroke: "var(--line-soft)" }),
      s("text", { x: sp.x0, y: 16, "font-size": 10.5, "font-weight": 600, fill: "var(--text-2)" }, sp.st[0].toUpperCase() + sp.st.slice(1)))),
    steps.slice(0, -1).map((n, i) => { const x1 = xs.get(n.id)! + bw, x2 = xs.get(steps[i + 1].id)!; const e = r.edges.find(e => e.from === n.id && e.to === steps[i + 1].id);
      if (!e) return null;
      return s("line", { x1, y1: y0 + bh / 2, x2: x2 - 2, y2: y0 + bh / 2, stroke: "#8aa0b8", "stroke-dasharray": e && e.status !== "approved" ? "4 3" : null, "marker-end": "url(#sfa)" }); }),
    steps.map(n => box(n, xs.get(n.id)!, y0)),
    fx ? s("g", {}, s("path", { d: `M${f6x + bw / 2} ${y0 + bh}V${150}`, stroke: "#d8392a", "stroke-dasharray": "4 3", fill: "none", "marker-end": "url(#sfa)" }),
      s("text", { x: f6x + bw / 2 + 6, y: 136, "font-size": 10, fill: "var(--text-2)" }, "on failure"), box(fx, f6x, 152)) : null);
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
