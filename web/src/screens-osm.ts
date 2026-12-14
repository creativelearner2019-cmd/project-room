import { h } from "./vdom";
import type { El, Kid } from "./vdom";
import { Model } from "./model";
import { CLOSED, REQ_TYPES } from "./rules";
import type { GNode, Room } from "./rules";
import { TYPE_LABEL, color, header, pill, plural, sec } from "./ui";
import type { Ctx } from "./ui";
import { productCfsRelationships, statusLegend } from "./screens-model";
import { workspaceCompare } from "./screens-model2";

// OSM design: ten read-only screens over the room's knowledge graph, grouped as Catalog, Order & orchestration,
// Execution and Readiness. Every table is computed from the graph and the SCD ontology; nothing here edits the
// room. A cell the design does not fill yet shows "Missing" and counts as a gap; any change goes through the
// review queue. Param: "<section>.<tab>" plus "|<product spec id>" for the views that walk one product.

type G = InstanceType<typeof Model.Graph>;
interface K { c: Ctx; r: Room; g: G; gap: (why?: string) => El; pick?: string; nGaps: () => number }
interface Tab { id: string; label: string; title: string; sub: string; body: (k: K) => Kid }
interface Section { id: string; label: string; group: string; tabs: Tab[] }

const COM = "COM", SOM = "SOM";
const DEAD = ["rejected", "not_applicable"];

// ---------- small builders
function link(c: Ctx, n: GNode, extra?: string): El {
  return h("div", {}, h("button", { class: "itemlink", onclick: () => c.go("review", n.id), title: `Open ${n.label} in the review queue`,
    style: `border-left-color:${color(n.status)}` }, n.label), extra ? h("span", { class: "note" }, ` ${extra}`) : null);
}
function cell(k: K, ns: (GNode | undefined)[], why?: string, extra?: (n: GNode) => string | undefined): El {
  const xs = ns.filter(Boolean) as GNode[];
  return h("td", {}, xs.length ? xs.map(n => link(k.c, n, extra?.(n))) : why ? k.gap(why) : h("span", { class: "note" }, "—"));
}
function txt(v: Kid, muted = false): El { return h("td", {}, muted ? h("span", { class: "note" }, v) : v); }
function table(head: string[], rows: El[], empty: string): El {
  return rows.length ? h("div", { class: "card scroll-x" }, h("table", { class: "t" }, h("thead", {}, h("tr", {}, head.map(x => h("th", {}, x)))), h("tbody", {}, rows)))
    : h("p", { class: "empty" }, empty);
}
function block(label: string, title: string, by: string, ...kids: Kid[]): El { return h("div", { style: "margin-top:26px" }, sec(label, title, by, ...kids)); }
const state = (n?: GNode) => h("td", {}, n ? pill(n.status) : "—");

// ---------- graph helpers
const outs = (k: K, id: string, rels: string, types?: string[]) => k.g.out(id, rels).map((e: any) => k.g.nodes[e.to] as GNode).filter(n => n && (!types || types.includes(n.type)));
const ins = (k: K, id: string, rels: string, types?: string[]) => k.g.inn(id, rels).map((e: any) => k.g.nodes[e.from] as GNode).filter(n => n && (!types || types.includes(n.type)));
const all = (k: K, t: string) => k.g.of(t) as GNode[];
const uniq = (ns: GNode[]) => [...new Map(ns.map(n => [n.id, n])).values()];
const scopeOf = (k: K, o: GNode): string => String(o.props?.scope || "").toUpperCase() || (k.r.room.scope.some(s => /SOM/.test(s)) && !k.r.room.scope.some(s => /COM/.test(s)) ? SOM : COM);
function patternsOf(k: K, ps: GNode): GNode[] {
  const own = outs(k, ps.id, "selects_pattern");
  return own.length ? own : uniq(outs(k, ps.id, "realizes").flatMap(cf => outs(k, cf.id, "uses_pattern")));
}
/** The functions a product's order runs: its pattern's functions in order, else the functions of the decomposition rules on its order items. */
function functionsOf(k: K, ps: GNode): GNode[] {
  const fromPattern = uniq(patternsOf(k, ps).flatMap(p => k.g.stepsOf(p.id) as GNode[]));
  if (fromPattern.length) return orderFunctions(k, fromPattern);
  const items = ins(k, ps.id, "represents", ["order_item_spec"]);
  return orderFunctions(k, uniq(items.flatMap(it => ins(k, it.id, "decomposes").flatMap(d => outs(k, d.id, "decomposes_into", ["fulfillment_step"])))));
}
/** Order functions by the "then" chain, keeping the given order where the chain says nothing. */
function orderFunctions(k: K, fs: GNode[]): GNode[] {
  const ids = new Set(fs.map(f => f.id)); const pos = new Map(fs.map((f, i) => [f.id, i]));
  const preds = (id: string) => k.g.inn(id, "next").map((e: any) => e.from).filter((x: string) => ids.has(x));
  const done = new Set<string>(); const out: GNode[] = [];
  const visit = (f: GNode, seen: Set<string>) => {
    if (done.has(f.id) || seen.has(f.id)) return; seen.add(f.id);
    for (const p of preds(f.id).sort((a: string, b: string) => pos.get(a)! - pos.get(b)!)) visit(k.g.nodes[p], seen);
    done.add(f.id); out.push(f);
  };
  for (const f of fs) visit(f, new Set());
  return out;
}
/** The systems that carry out a function: named directly, through the RFS it fulfils, or through its subprocess's tasks. */
const systemsOf = (k: K, f: GNode) => uniq([...outs(k, f.id, "executes_on", ["system"]),
  ...outs(k, f.id, "fulfils", ["rfs"]).flatMap(rf => outs(k, rf.id, "fulfilled_by", ["system"])),
  ...outs(k, f.id, "executed_by_process", ["subprocess"]).flatMap(sp => outs(k, sp.id, "has_task")).flatMap(t => outs(k, t.id, "invokes", ["system"]))]);
const stageOf = (k: K, f: GNode) => ins(k, f.id, "runs_function", ["orchestration_stage"]);
const granOf = (k: K, f: GNode) => uniq([...ins(k, f.id, "scopes", ["granularity"]), ...ins(k, f.id, "decomposes_into", ["decomposition_rule"]).flatMap(d => outs(k, d.id, "decomposes_into", ["granularity"]))]);
const ponrAfter = (k: K, f: GNode) => ins(k, f.id, "after_function", ["ponr_policy"]);
const products = (k: K) => all(k, "product_spec");
function pickProduct(k: K): GNode | undefined { const ps = products(k); return ps.find(p => p.id === k.pick) || ps.find(p => functionsOf(k, p).length) || ps[0]; }
function productChips(k: K, sectionTab: string): El | null {
  const ps = products(k); if (ps.length < 2) return null; const cur = pickProduct(k);
  return h("label", { class: "field osm-pick" }, h("span", {}, "Product specification"),
    h("select", { "aria-label": "Product specification", onchange: (e: Event) => k.c.go("osm", `${sectionTab}|${(e.target as HTMLSelectElement).value}`) },
      ps.map(p => h("option", { value: p.id, selected: p.id === cur?.id }, `${p.label}${functionsOf(k, p).length ? "" : " (no functions yet)"}`))));
}
const fieldOf = (n: GNode, key: string) => { const v = (n.props as any)?.[key]; return v === undefined || v === null || v === "" ? "" : Array.isArray(v) ? v.join(", ") : String(v); };

// ---------- 1 Product catalog
const productSpecs: Tab = { id: "products", label: "Product specifications", title: "Every product specification in the design, with what realizes it.",
  sub: "Domain, customer-facing services, fulfillment pattern and characteristics for each product. Click a name to review it.",
  body: k => table(["Product specification", "Domain", "Customer-facing services", "Fulfillment pattern", "Characteristics", "Review state"],
    products(k).map(ps => { const d = k.g.domainOf(ps); const ch = outs(k, ps.id, "has_attribute", ["attribute"]);
      return h("tr", {}, cell(k, [ps]), d ? txt(d) : h("td", {}, k.gap("No domain")), cell(k, outs(k, ps.id, "realizes", ["cfs"]), "No CFS"), cell(k, patternsOf(k, ps), "No pattern"),
        txt(ch.length ? plural(ch.length, "characteristic") : "None", !ch.length), state(ps)); }),
    "No product specifications yet. They appear once documents are extracted and items proposed.") };

function characteristicRows(k: K, owners: string[]): El[] {
  return owners.flatMap(t => all(k, t)).flatMap(o => outs(k, o.id, "has_attribute", ["attribute"]).map(a => {
    const dt = Model.dataType(a); const req = fieldOf(a, "required");
    return h("tr", {}, cell(k, [o], undefined, n => TYPE_LABEL[n.type]), cell(k, [a]), dt ? txt(dt) : h("td", {}, k.gap("No data type")),
      txt(fieldOf(a, "enumValues") || "Any", !fieldOf(a, "enumValues")), txt(fieldOf(a, "default") || "None", !fieldOf(a, "default")),
      txt(req === "true" ? "Yes" : req === "false" ? "No" : "Not stated", !req), state(a));
  }));
}
const characteristics: Tab = { id: "characteristics", label: "Characteristics", title: "The characteristics each product and service carries.",
  sub: "Data type, allowed values, default and whether each one is mandatory. A characteristic without a data type blocks spec.json.",
  body: k => {
    const orphans = all(k, "attribute").filter(a => !ins(k, a.id, "has_attribute").length);
    return h("div", {}, table(["Belongs to", "Characteristic", "Data type", "Allowed values", "Default", "Mandatory", "Review state"], characteristicRows(k, ["product_spec", "cfs", "rfs"]),
      "No characteristics yet."),
      orphans.length ? block("Not attached", plural(orphans.length, "characteristic") + " with no owner", "Every characteristic must belong to a product, CFS or RFS.",
        table(["Characteristic", "Owner", "Review state"], orphans.map(a => h("tr", {}, cell(k, [a]), h("td", {}, k.gap("No owner")), state(a))), "")) : null);
  } };

// ---------- 2 Product mapping
const productCfs: Tab = { id: "product-cfs", label: "Product → CFS", title: "Which customer-facing services each product maps to.",
  sub: "Primary or Auxiliary, with the fulfillment pattern. Reviewers can set the relationship here; it goes to spec.json.", body: k => productCfsRelationships(k.c) };

const charMapping: Tab = { id: "char-mapping", label: "Characteristic mapping", title: "How product characteristics feed service characteristics.",
  sub: "Product spec → characteristic → CFS → characteristic, with data types. A product characteristic on a product that has a CFS but no mapping shows as Missing.",
  body: k => {
    const owner = (a: GNode) => ins(k, a.id, "has_attribute")[0];
    const rows: El[] = []; const fed = new Set<string>();
    for (const ps of products(k)) {
      const cfs = outs(k, ps.id, "realizes", ["cfs"]);
      for (const a of outs(k, ps.id, "has_attribute", ["attribute"])) {
        const es = k.g.out(a.id, "maps_attribute").filter((e: any) => owner(k.g.nodes[e.to])?.type === "cfs");
        if (!es.length) { rows.push(h("tr", {}, cell(k, [ps]), cell(k, [a]), txt(Model.dataType(a) || "—", true), cfs.length ? h("td", {}, k.gap("Not mapped")) : txt("No CFS to map to", true), txt("—", true), txt("—", true), state(a))); continue; }
        for (const e of es) { const b = k.g.nodes[e.to] as GNode; fed.add(b.id);
          rows.push(h("tr", {}, cell(k, [ps]), cell(k, [a]), txt(Model.dataType(a) || "—"), cell(k, [owner(b)]), cell(k, [b]),
            txt((Model.dataType(b) || "—") + (Model.dataType(a) && Model.dataType(b) && Model.dataType(a) !== Model.dataType(b) ? " (converted)" : "")), h("td", {}, pill(e.status === "approved" ? b.status : e.status)))); }
      }
    }
    const unfed = all(k, "cfs").flatMap(cf => outs(k, cf.id, "has_attribute", ["attribute"]).filter(a => !fed.has(a.id)).map(a => [cf, a] as const));
    return h("div", {}, table(["Product specification", "Product characteristic", "Data type", "Customer-facing service", "CFS characteristic", "Data type", "Review state"], rows,
      "No product characteristics yet."),
      unfed.length ? block("Service-only characteristics", plural(unfed.length, "CFS characteristic") + " not fed by a product", "Set inside fulfillment, from a default, or still to be mapped.",
        table(["Customer-facing service", "Characteristic", "Data type", "Default", "Review state"], unfed.map(([cf, a]) => h("tr", {}, cell(k, [cf]), cell(k, [a]), txt(Model.dataType(a) || "—"), txt(fieldOf(a, "default") || "None", !fieldOf(a, "default")), state(a))), "")) : null);
  } };

const productPattern: Tab = { id: "product-pattern", label: "Product → pattern", title: "Which fulfillment pattern each product uses, and why.",
  sub: "Chosen directly on the product or through its CFS, with the line of business and any routing rule that picks between patterns.",
  body: k => table(["Product specification", "Pattern (direct)", "Pattern (through CFS)", "Line of business", "Routing rules", "Review state"],
    products(k).map(ps => {
      const direct = k.g.out(ps.id, "selects_pattern"); const via = uniq(outs(k, ps.id, "realizes", ["cfs"]).flatMap(cf => outs(k, cf.id, "uses_pattern")));
      const routes = ins(k, ps.id, "applies_to", ["routing_rule"]); const n = new Set([...direct.map((e: any) => e.to), ...via.map(v => v.id)]).size;
      return h("tr", {}, cell(k, [ps]), direct.length ? cell(k, direct.map((e: any) => k.g.nodes[e.to])) : txt("—", true), via.length ? cell(k, via) : txt("—", true),
        txt(direct.map((e: any) => e.qualifier).filter(Boolean).join(", ") || "—", !direct.some((e: any) => e.qualifier)),
        routes.length ? cell(k, routes) : n > 1 ? h("td", {}, k.gap("Two patterns, no routing rule")) : n === 0 ? h("td", {}, k.gap("No pattern")) : txt("Not needed", true), state(ps));
    }), "No product specifications yet.") };

// ---------- 3 Fulfillment patterns
const patterns: Tab = { id: "patterns", label: "Patterns", title: "Every fulfillment pattern and the functions it runs, in order.",
  sub: "Line of business, function sequence, fulfillment modes and the products that use each pattern.",
  body: k => table(["Fulfillment pattern", "Line of business", "Functions in order", "Modes", "Used by", "Review state"],
    all(k, "fulfillment_pattern").map(p => {
      const lob = [...new Set(k.g.inn(p.id, "selects_pattern").map((e: any) => e.qualifier).filter(Boolean))].join(", ");
      const steps = k.g.stepsOf(p.id) as GNode[]; const users = uniq([...ins(k, p.id, "selects_pattern"), ...ins(k, p.id, "uses_pattern")]);
      return h("tr", {}, cell(k, [p]), txt(lob || "—", !lob), h("td", {}, steps.length ? h("ol", { class: "seq" }, steps.map(s => h("li", {}, link(k.c, s)))) : k.gap("No functions")),
        txt(outs(k, p.id, "supports_mode").map(m => m.label).join(", ") || "—", !outs(k, p.id, "supports_mode").length),
        users.length ? cell(k, users, undefined, n => TYPE_LABEL[n.type]) : txt("Not used yet", true), state(p));
    }), "No fulfillment patterns yet.") };

const functions: Tab = { id: "functions", label: "Fulfillment functions", title: "Each fulfillment function and the system that carries it out.",
  sub: "Stage, executing system, provider function, functional area and the subprocess that runs it.",
  body: k => table(["Fulfillment function", "Stage", "Executes on", "Provider function", "Functional area", "Subprocess", "Review state"],
    all(k, "fulfillment_step").map(f => { const pf = ins(k, f.id, "realizes_function", ["provider_function"]);
      return h("tr", {}, cell(k, [f]), txt((f as any).stage ? String((f as any).stage)[0].toUpperCase() + String((f as any).stage).slice(1) : "—", !(f as any).stage),
        cell(k, systemsOf(k, f), "No system"), pf.length ? cell(k, pf) : txt("—", true), txt(uniq(pf.flatMap(p => ins(k, p.id, "classifies"))).map(a => a.label).join(", ") || "—", true),
        cell(k, outs(k, f.id, "executed_by_process", ["subprocess"]), stageOf(k, f).length ? "Run by a stage but no subprocess" : undefined), state(f)); }),
    "No fulfillment functions yet.") };

const catalogMap: Tab = { id: "catalog-map", label: "Catalog mapping", title: "How each product flows through services and functions to systems.",
  sub: "Product spec → CFS → pattern → functions → systems, end to end. Gaps show as Missing.",
  body: k => table(["Product spec", "CFS", "Fulfillment pattern", "Functions", "Systems"],
    products(k).map(ps => { const fs = functionsOf(k, ps);
      return h("tr", {}, cell(k, [ps]), cell(k, outs(k, ps.id, "realizes", ["cfs"]), "No CFS"), cell(k, patternsOf(k, ps), "No pattern"), cell(k, fs, "No functions"),
        cell(k, uniq(fs.flatMap(f => systemsOf(k, f))), fs.length ? "No system" : undefined)); }), "No product specifications yet.") };

// ---------- 4 Order model
const orderTypes: Tab = { id: "orders", label: "Order types", title: "The orders OSM receives, where they come from, and how they are governed.",
  sub: "COM product orders and SOM service orders with their items, recognition rules, hosted specifications and lifecycle policy.",
  body: k => table(["Order", "Scope", "Order items", "Recognised by", "Exposed by", "Lifecycle policy", "Review state"],
    all(k, "order_type").map(o => h("tr", {}, cell(k, [o]), txt(scopeOf(k, o)), cell(k, outs(k, o.id, "has_order_item"), "No order items"),
      cell(k, ins(k, o.id, "recognizes", ["recognition_rule"]), "No recognition rule"), ins(k, o.id, "exposes").length ? cell(k, ins(k, o.id, "exposes")) : txt("—", true),
      cell(k, ins(k, o.id, "governs_order", ["lifecycle_policy"]), "No lifecycle policy"), state(o))),
    "No order types yet. Products are ready for an order type once their mapping is reviewed.") };

const orderItems: Tab = { id: "items", label: "Order items", title: "What each order item represents and how it is fulfilled.",
  sub: "The product or service behind each item, the order it belongs to, its orchestration, decomposition and point of no return.",
  body: k => table(["Order item", "Order", "Represents", "Orchestrated by", "Decomposition rules", "Point of no return", "Review state"],
    all(k, "order_item_spec").map(it => h("tr", {}, cell(k, [it]), cell(k, ins(k, it.id, "has_order_item"), "No order"), cell(k, outs(k, it.id, "represents"), "Nothing represented"),
      cell(k, outs(k, it.id, "orchestrated_by"), "No orchestration process"), cell(k, ins(k, it.id, "decomposes"), "No decomposition rule"),
      ins(k, it.id, "limits", ["ponr_policy"]).length ? cell(k, ins(k, it.id, "limits", ["ponr_policy"])) : txt("Not defined", true), state(it))),
    "No order items yet.") };

const dataDictionary: Tab = { id: "data", label: "Data dictionary", title: "The data each order carries.",
  sub: "Fields come from the characteristics of what each order item represents, plus control data structures.",
  body: k => {
    const rows = all(k, "order_item_spec").flatMap(it => outs(k, it.id, "represents").flatMap(rep => outs(k, rep.id, "has_attribute", ["attribute"]).map(a =>
      h("tr", {}, cell(k, [it]), cell(k, [a]), Model.dataType(a) ? txt(Model.dataType(a)) : h("td", {}, k.gap("No data type")), cell(k, [rep], undefined, n => TYPE_LABEL[n.type]), state(a)))));
    const ds = all(k, "data_structure");
    return h("div", {}, table(["Order item", "Field", "Data type", "From", "Review state"], rows, "No order item fields yet: they appear once order items represent products or services that have characteristics."),
      block("Control data", plural(ds.length, "control data structure"), "Structures OSM keeps on the order for orchestration.",
        table(["Structure", "Carried by", "Review state"], ds.map(d => h("tr", {}, cell(k, [d]), cell(k, outs(k, d.id, "carried_by"), "Not carried by an order"), state(d))), "None described in the sources.")));
  } };

const recognition: Tab = { id: "recognition", label: "Recognition", title: "How an incoming order is recognised and handed to the right cartridge.",
  sub: "Recognition rules pick the order type; hosted specifications expose it to channels. Every order type needs a recognition rule.",
  body: k => {
    const rr = all(k, "recognition_rule"); const unrec = all(k, "order_type").filter(o => !ins(k, o.id, "recognizes").length);
    return h("div", {}, table(["Recognition rule", "Selects order", "Uses XQuery", "Review state"],
      [...rr.map(x => h("tr", {}, cell(k, [x]), cell(k, outs(k, x.id, "recognizes"), "No order"), outs(k, x.id, "uses_xquery").length ? cell(k, outs(k, x.id, "uses_xquery")) : txt("—", true), state(x))),
        ...unrec.map(o => h("tr", {}, h("td", {}, k.gap("No recognition rule")), cell(k, [o]), txt("—", true), txt("—", true)))], "No orders or recognition rules yet."),
      all(k, "hosted_specification").length ? block("Hosted specifications", plural(all(k, "hosted_specification").length, "hosted specification"), "How orders are exposed to ordering channels.",
        table(["Hosted specification", "Exposes", "Review state"], all(k, "hosted_specification").map(x => h("tr", {}, cell(k, [x]), cell(k, outs(k, x.id, "exposes"), "No order"), state(x))), "")) : null);
  } };

const lifecycle: Tab = { id: "lifecycle", label: "Lifecycle & states", title: "Order states, transitions and the policies that govern them.",
  sub: "Lifecycle policies per order type, and the fulfillment state maps with their composition rules.",
  body: k => h("div", {},
    table(["Order", "Lifecycle policy", "Review state"], all(k, "order_type").map(o => h("tr", {}, cell(k, [o]), cell(k, ins(k, o.id, "governs_order", ["lifecycle_policy"]), "No lifecycle policy"), state(o))), "No order types yet."),
    block("Fulfillment states", plural(all(k, "fulfillment_state_map").length, "state map"), "How task and component states map to order states.", stateMaps(k))) };

function stateMaps(k: K): El {
  return table(["State map", "Composition rules", "Updated by", "Review state"], all(k, "fulfillment_state_map").map(m => h("tr", {}, cell(k, [m]),
    cell(k, outs(k, m.id, "has_state_rule"), "No composition rule"), ins(k, m.id, "updates_state").length ? cell(k, ins(k, m.id, "updates_state"), undefined, n => TYPE_LABEL[n.type]) : txt("No task or handler yet", true), state(m))),
    "No fulfillment state maps described yet. OSM needs them to roll task states up to order and line-item status.");
}

// ---------- 5 Orchestration
const planPreview: Tab = { id: "plan", label: "Plan preview", title: "The orchestration plan OSM would build for one product.",
  sub: "Components in order: function, target system, granularity, stage and what each waits for. A preview from the design; OSM generates the real plan at run time.",
  body: k => {
    const ps = pickProduct(k); if (!ps) return h("p", { class: "empty" }, "No product specifications yet.");
    const fs = functionsOf(k, ps); const ids = new Set(fs.map(f => f.id));
    const waitsFor = (id: string, seen = new Set<string>()): GNode[] => uniq(k.g.inn(id, "next").flatMap((e: any) => {
      if (seen.has(e.from)) return []; seen.add(e.from); return ids.has(e.from) ? [k.g.nodes[e.from] as GNode] : waitsFor(e.from, seen); }));
    const rows = fs.map((f, i) => { const waits = waitsFor(f.id); const pn = ponrAfter(k, f);
      return h("tr", {}, txt(String(i + 1)), cell(k, [f]), cell(k, systemsOf(k, f), "No target system"), cell(k, granOf(k, f), "Not stated"), cell(k, stageOf(k, f)),
        waits.length ? cell(k, waits) : txt(i ? "Nothing: runs in parallel" : "Starts the plan", true), txt(pn.length ? "After this function" : "", !pn.length)); });
    return h("div", {}, productChips(k, "orchestration.plan"),
      h("p", { style: "margin:0 0 10px" }, h("b", {}, ps.label), ` · ${plural(fs.length, "component")}`, patternsOf(k, ps).length ? ` · pattern ${[...new Set(patternsOf(k, ps).map(p => p.label))].join(", ")}` : ""),
      table(["#", "Function", "Target system", "Granularity", "Stage", "Waits for", "Point of no return"], rows, "This product has no functions yet: give it a fulfillment pattern or a decomposition rule."));
  } };

const decomposition: Tab = { id: "decomposition", label: "Decomposition", title: "How order items break down into order components.",
  sub: "Each rule names the order item it decomposes and the function, target system and granularity it produces.",
  body: k => table(["Decomposition rule", "Order item", "Functions", "Target systems", "Granularity", "Review state"],
    all(k, "decomposition_rule").map(d => h("tr", {}, cell(k, [d]), cell(k, outs(k, d.id, "decomposes"), "No order item"),
      cell(k, outs(k, d.id, "decomposes_into", ["fulfillment_step"]), "No function"),
      cell(k, uniq([...outs(k, d.id, "decomposes_into", ["system"]), ...outs(k, d.id, "decomposes_into", ["fulfillment_step"]).flatMap(f => systemsOf(k, f))]), "No system"),
      cell(k, outs(k, d.id, "decomposes_into", ["granularity"]), "Not stated"), state(d))),
    "No decomposition rules yet.") };

const stages: Tab = { id: "stages", label: "Stages & sequence", title: "The orchestration stages and the order they run in.",
  sub: "Process → sequence → stage, by position, with the functions each stage runs.",
  body: k => {
    const rows: El[] = [];
    for (const p of all(k, "orchestration_process")) {
      const seqs = k.g.stepsOf(p.id, "has_sequence") as GNode[];
      if (!seqs.length) rows.push(h("tr", {}, cell(k, [p]), h("td", {}, k.gap("No sequence")), txt("—", true), txt("—", true), state(p)));
      for (const s of seqs) { const sts = k.g.stepsOf(s.id, "has_stage") as GNode[];
        if (!sts.length) rows.push(h("tr", {}, cell(k, [p]), cell(k, [s]), h("td", {}, k.gap("No stages")), txt("—", true), state(s)));
        sts.forEach((st, i) => rows.push(h("tr", {}, cell(k, [p]), cell(k, [s]), cell(k, [st], undefined, () => `stage ${i + 1}`), cell(k, outs(k, st.id, "runs_function"), "Runs no function"), state(st)))); }
    }
    const loose = all(k, "orchestration_stage").filter(st => !ins(k, st.id, "has_stage").length);
    for (const st of loose) rows.push(h("tr", {}, txt("—", true), h("td", {}, k.gap("Not in a sequence")), cell(k, [st]), cell(k, outs(k, st.id, "runs_function"), "Runs no function"), state(st)));
    return table(["Orchestration process", "Sequence", "Stage", "Runs functions", "Review state"], rows, "No orchestration processes yet.");
  } };

const routing: Tab = { id: "routing", label: "Routing", title: "Which rule sends each product or item to which pattern, function or system.",
  sub: "A product with more than one pattern needs a routing rule, usually by line of business.",
  body: k => {
    const rules = all(k, "routing_rule");
    const need = products(k).filter(ps => new Set([...k.g.out(ps.id, "selects_pattern").map((e: any) => e.to), ...outs(k, ps.id, "realizes").flatMap(cf => outs(k, cf.id, "uses_pattern")).map(p => p.id)]).size > 1 && !ins(k, ps.id, "applies_to").length);
    return table(["Routing rule", "Applies to", "Selects", "Review state"], [
      ...rules.map(x => h("tr", {}, cell(k, [x]), cell(k, outs(k, x.id, "applies_to"), "Applies to nothing"), cell(k, outs(k, x.id, "selects_route"), "Selects nothing", n => TYPE_LABEL[n.type]), state(x))),
      ...need.map(ps => h("tr", {}, h("td", {}, k.gap("No routing rule")), cell(k, [ps]), cell(k, patternsOf(k, ps)), txt("—", true)))],
      "No routing rules, and none needed: every product has a single pattern.");
  } };

const granularity: Tab = { id: "granularity", label: "Granularity", title: "Whether each function runs once per order, per bundle or per line item.",
  sub: "Granularity decides how many order components OSM creates for a function.",
  body: k => h("div", {},
    table(["Function", "Granularity", "Executes on", "Review state"], all(k, "fulfillment_step").filter(f => stageOf(k, f).length || ins(k, f.id, "decomposes_into").length || ins(k, f.id, "has_step").length)
      .map(f => h("tr", {}, cell(k, [f]), cell(k, granOf(k, f), "Not stated"), cell(k, systemsOf(k, f), "No system"), state(f))), "No fulfillment functions yet."),
    all(k, "granularity").length ? block("Granularity levels", plural(all(k, "granularity").length, "level"), "Levels defined in the design.",
      table(["Level", "Scopes", "Review state"], all(k, "granularity").map(x => h("tr", {}, cell(k, [x]), cell(k, outs(k, x.id, "scopes"), "Scopes nothing"), state(x))), "")) : null) };

const dependencies: Tab = { id: "dependencies", label: "Dependencies", title: "What each function waits for, and what runs next.",
  sub: "Dependencies between order components, from the function sequence, with the failure path where one is defined.",
  body: k => table(["Function", "Waits for", "Then", "On failure", "Review state"],
    all(k, "fulfillment_step").filter(f => (f as any).stage !== "exception").map(f => h("tr", {}, cell(k, [f]),
      ins(k, f.id, "next").length ? cell(k, ins(k, f.id, "next")) : txt("Nothing", true), outs(k, f.id, "next").length ? cell(k, outs(k, f.id, "next")) : txt("End of flow", true),
      outs(k, f.id, "on_failure").length ? cell(k, outs(k, f.id, "on_failure")) : txt("—", true), state(f))),
    "No fulfillment functions yet.") };

// ---------- 6 Change & status control
const ponr: Tab = { id: "ponr", label: "Point of no return", title: "Where each order stops accepting revisions and cancellations.",
  sub: "Each policy names what it limits and after which function it applies. Order items with no policy show as Missing.",
  body: k => {
    const pol = all(k, "ponr_policy"); const lim = new Set(pol.flatMap(p => outs(k, p.id, "limits").map(x => x.id)));
    const none = all(k, "order_item_spec").filter(it => !lim.has(it.id) && !ins(k, it.id, "has_order_item").some(o => lim.has(o.id)));
    return table(["Point of no return", "Limits", "After function", "Review state"], [
      ...pol.map(p => h("tr", {}, cell(k, [p]), cell(k, outs(k, p.id, "limits"), "Limits nothing"), cell(k, outs(k, p.id, "after_function"), "No function"), state(p))),
      ...none.map(it => h("tr", {}, h("td", {}, k.gap("No point of no return")), cell(k, [it]), txt("—", true), txt("—", true)))], "No order items or policies yet.");
  } };

const revisions: Tab = { id: "revisions", label: "Revisions & cancellations", title: "What happens to an in-flight order when it is amended or cancelled.",
  sub: "For one product: which functions can still take a revision, where the point of no return falls, and the compensation path on failure.",
  body: k => {
    const ps = pickProduct(k); if (!ps) return h("p", { class: "empty" }, "No product specifications yet.");
    const fs = functionsOf(k, ps); const idx = fs.findIndex(f => ponrAfter(k, f).length); const items = ins(k, ps.id, "represents", ["order_item_spec"]);
    const itemPonr = uniq(items.flatMap(it => ins(k, it.id, "limits", ["ponr_policy"])));
    return h("div", {}, productChips(k, "change.revisions"),
      table(["Function", "Stage", "Revision or cancellation", "On failure"], fs.map((f, i) => h("tr", {}, cell(k, [f]), cell(k, stageOf(k, f)),
        idx < 0 ? (itemPonr.length ? txt("Limited by an order-item policy with no function named", true) : h("td", {}, k.gap("No point of no return defined"))) : txt(i <= idx ? "Accepted: OSM amends in flight" : "Refused: past the point of no return", i > idx),
        outs(k, f.id, "on_failure").length ? cell(k, outs(k, f.id, "on_failure")) : txt("—", true))), "This product has no functions yet."),
      h("p", { class: "note" }, "Amendment handling follows OSM revision processing; compensation runs the failure path where one is designed."));
  } };

const statusRollup: Tab = { id: "status", label: "Status roll-up", title: "How task and component states roll up into order and line-item status.",
  sub: "Fulfillment state maps, their composition rules, and the tasks and handlers that update them.", body: k => stateMaps(k) };

// ---------- 7 Process & tasks
const processFlows: Tab = { id: "flows", label: "Process flows", title: "The subprocess and tasks behind each fulfillment function.",
  sub: "Tasks in order, manual or automated. A function an orchestration stage runs needs a subprocess.",
  body: k => table(["Fulfillment function", "Subprocess", "Tasks in order", "Review state"],
    all(k, "fulfillment_step").filter(f => outs(k, f.id, "executed_by_process").length || stageOf(k, f).length).flatMap(f => {
      const sps = outs(k, f.id, "executed_by_process", ["subprocess"]);
      if (!sps.length) return [h("tr", {}, cell(k, [f]), h("td", {}, k.gap("No subprocess")), txt("—", true), state(f))];
      return sps.map(sp => { const ts = k.g.stepsOf(sp.id, "has_task") as GNode[];
        return h("tr", {}, cell(k, [f]), cell(k, [sp]), h("td", {}, ts.length ? h("ol", { class: "seq" }, ts.map(t => h("li", {}, link(k.c, t, t.type === "manual_task" ? "manual" : "automated")))) : k.gap("No tasks")), state(sp)); });
    }), "No subprocesses yet, and no function is run by an orchestration stage.") };

const tasks: Tab = { id: "tasks", label: "Tasks", title: "Every manual and automated task, what it calls and who works on it.",
  sub: "Subprocess, invoked system, XQuery, permitted roles and concurrency limits.",
  body: k => table(["Task", "Type", "Subprocess", "Invokes", "XQuery", "Roles", "Review state"],
    [...all(k, "manual_task"), ...all(k, "automation_task")].map(t => { const auto = t.type === "automation_task";
      return h("tr", {}, cell(k, [t]), txt(auto ? "Automated" : "Manual"), cell(k, ins(k, t.id, "has_task"), "No subprocess"),
        auto ? cell(k, outs(k, t.id, "invokes"), "No system") : (outs(k, t.id, "invokes").length ? cell(k, outs(k, t.id, "invokes")) : txt("—", true)),
        auto ? cell(k, outs(k, t.id, "uses_xquery"), "No XQuery") : txt("—", true), auto ? (ins(k, t.id, "permits").length ? cell(k, ins(k, t.id, "permits")) : txt("—", true)) : cell(k, ins(k, t.id, "permits"), "No role"), state(t)); }),
    "No tasks yet.") };

const exceptions: Tab = { id: "exceptions", label: "Exceptions & fallout", title: "Failure, retry and manual-handling paths for every function.",
  sub: "Each failure path, and each pattern that has none. A pattern with no failure path leaves orders stuck when a system fails.",
  body: k => {
    const rows: El[] = [];
    for (const f of all(k, "fulfillment_step")) for (const x of outs(k, f.id, "on_failure")) rows.push(h("tr", {}, cell(k, [f]), cell(k, [x]), cell(k, systemsOf(k, x), "No system"), state(x)));
    for (const x of all(k, "fulfillment_step").filter(s => (s as any).stage === "exception" && !ins(k, s.id, "on_failure").length)) rows.push(h("tr", {}, h("td", {}, k.gap("Not linked to a function")), cell(k, [x]), cell(k, systemsOf(k, x), "No system"), state(x)));
    const bare = all(k, "fulfillment_pattern").filter(p => !(k.g.stepsOf(p.id) as GNode[]).some(s => outs(k, s.id, "on_failure").length));
    for (const p of bare) rows.push(h("tr", {}, cell(k, [p], undefined, () => "pattern"), h("td", {}, k.gap("No failure path")), txt("—", true), state(p)));
    return table(["Function or pattern", "Failure path", "Handled on", "Review state"], rows, "No functions or patterns yet.");
  } };

const jeopardy: Tab = { id: "jeopardy", label: "Jeopardy & notifications", title: "Events, alerts and SLA rules around the order.",
  sub: "Event handlers and published events from the design, and every requirement that mentions SLAs, jeopardy, timeouts or notifications.",
  body: k => {
    const handlers = all(k, "event_handler"); const pubs = all(k, "fulfillment_step").flatMap(f => outs(k, f.id, "publishes_to").map(s => [f, s] as const));
    const re = /jeopard|sla\b|timeout|time-out|notif|alert|escalat|deadline|expir/i;
    const reqs = k.r.nodes.filter(n => REQ_TYPES.includes(n.type) && !DEAD.includes(n.status) && (re.test(n.label) || re.test(n.rationale || "")));
    return h("div", {},
      table(["Event handler", "Listens to", "Uses XQuery", "Updates state", "Review state"], handlers.map(x => h("tr", {}, cell(k, [x]), cell(k, outs(k, x.id, "handles_events_from"), "No system"),
        outs(k, x.id, "uses_xquery").length ? cell(k, outs(k, x.id, "uses_xquery")) : txt("—", true), outs(k, x.id, "updates_state").length ? cell(k, outs(k, x.id, "updates_state")) : txt("—", true), state(x))),
        "No event handlers in the design yet."),
      pubs.length ? block("Published events", plural(pubs.length, "event flow"), "Functions that publish events to other systems.",
        table(["Function", "Publishes to"], pubs.map(([f, s]) => h("tr", {}, cell(k, [f]), cell(k, [s]))), "")) : null,
      block("From the requirements", plural(reqs.length, "requirement"), "Requirements, decisions and assumptions about SLAs, jeopardy or notifications. Each one needs a home in the design.",
        table(["Item", "Type", "Review state"], reqs.map(q => h("tr", {}, cell(k, [q]), txt(TYPE_LABEL[q.type]), state(q))), "None of the requirements mention SLAs, jeopardy or notifications.")),
      h("p", { class: "note" }, "Jeopardy rules are not a separate item in the design model yet; capture them as requirements so they reach the plan."));
  } };

// ---------- 8 Integration
const systems: Tab = { id: "systems", label: "Systems", title: "Every downstream system and what the design asks of it.",
  sub: "Functions it executes, tasks that call it, contracts and events.",
  body: k => table(["System", "Executes functions", "Called by tasks", "Contracts", "Events", "Review state"],
    all(k, "system").map(s => h("tr", {}, cell(k, [s]), ins(k, s.id, "executes_on").length ? cell(k, ins(k, s.id, "executes_on")) : txt("—", true),
      ins(k, s.id, "invokes").length ? cell(k, ins(k, s.id, "invokes")) : txt("—", true),
      ins(k, s.id, "contract_with").length ? cell(k, ins(k, s.id, "contract_with")) : ins(k, s.id, "invokes", ["automation_task"]).length ? h("td", {}, k.gap("Called but no contract")) : txt("—", true),
      txt(uniq([...ins(k, s.id, "publishes_to"), ...ins(k, s.id, "handles_events_from")]).map(n => n.label).join(", ") || "—", true), state(s))),
    "No systems yet.") };

const contracts: Tab = { id: "contracts", label: "Contracts", title: "The API or message contract with each system.",
  sub: "Request and response contracts, and the XQueries that implement them.",
  body: k => {
    const cs = all(k, "integration_contract");
    const missing = all(k, "system").filter(s => ins(k, s.id, "invokes", ["automation_task"]).length && !ins(k, s.id, "contract_with").length);
    return table(["Contract", "System", "Interface", "Implemented by", "Review state"], [
      ...cs.map(x => h("tr", {}, cell(k, [x]), cell(k, outs(k, x.id, "contract_with"), "No system"), txt([fieldOf(x, "api"), fieldOf(x, "protocol"), fieldOf(x, "version")].filter(Boolean).join(" · ") || "—", true),
        ins(k, x.id, "implements_contract").length ? cell(k, ins(k, x.id, "implements_contract")) : txt("—", true), state(x))),
      ...missing.map(s => h("tr", {}, h("td", {}, k.gap("No contract")), cell(k, [s]), txt("—", true), txt("—", true), txt("—", true)))], "No integration contracts yet, and no automated task calls a system.");
  } };

const dataMapping: Tab = { id: "mapping", label: "Data mapping", title: "How order data maps into each request, and back.",
  sub: "Mapping rules, parameter bindings, transformation sequences and the XQueries that build requests.",
  body: k => h("div", {},
    table(["Mapping rule", "Maps", "Relationship", "Review state"], all(k, "mapping_rule").map(x => h("tr", {}, cell(k, [x]), cell(k, outs(k, x.id, "maps_entity"), "Maps nothing"), cell(k, outs(k, x.id, "uses_relationship"), "No relationship type"), state(x))), "No mapping rules yet."),
    block("Bindings & transformations", plural(all(k, "parameter_binding").length + all(k, "transformation_sequence").length, "item"), "Parameter bindings and transformation sequences per order item.",
      table(["Item", "Type", "Order item", "Review state"], [...all(k, "parameter_binding").map(x => [x, "binds"] as const), ...all(k, "transformation_sequence").map(x => [x, "transforms"] as const)]
        .map(([x, rel]) => h("tr", {}, cell(k, [x]), txt(TYPE_LABEL[x.type]), cell(k, outs(k, x.id, rel), "No order item"), state(x))), "None yet.")),
    block("XQueries", plural(all(k, "xquery").length, "XQuery"), "Request builders and where they are used.",
      table(["XQuery", "Used by", "Implements", "Review state"], all(k, "xquery").map(x => h("tr", {}, cell(k, [x]), cell(k, ins(k, x.id, "uses_xquery"), "Not used"),
        outs(k, x.id, "implements_contract").length ? cell(k, outs(k, x.id, "implements_contract")) : txt("—", true), state(x))), "No XQueries yet."))) };

const comSom: Tab = { id: "com-som", label: "COM → SOM", title: "How the product order becomes a service order.",
  sub: "For each customer-facing service: the products that need it, the SOM order item that carries it, and the characteristics passed across.",
  body: k => {
    const somItems = all(k, "order_item_spec").filter(it => ins(k, it.id, "has_order_item").some(o => scopeOf(k, o) === SOM));
    const inScope = k.r.room.scope.some(s => /SOM/.test(s)) || somItems.length > 0;
    const rows = all(k, "cfs").map(cf => { const it = somItems.filter(x => outs(k, x.id, "represents").some(r => r.id === cf.id));
      return h("tr", {}, cell(k, ins(k, cf.id, "realizes"), "No product"), cell(k, [cf]), inScope ? cell(k, it, "No SOM order item") : txt("SOM not in scope", true),
        cell(k, uniq(it.flatMap(x => ins(k, x.id, "has_order_item"))), inScope && it.length ? "No SOM order" : undefined), txt(plural(outs(k, cf.id, "has_attribute").length, "characteristic"), true)); });
    return h("div", {}, table(["Products", "Customer-facing service", "SOM order item", "SOM order", "Passed across"], rows, "No customer-facing services yet."),
      inScope ? null : h("p", { class: "note" }, "This project's scope is OSM COM only, so the handoff to SOM is shown for reference and not counted as gaps."));
  } };

// ---------- 9 Service order (SOM)
const cfsRfs: Tab = { id: "cfs-rfs", label: "CFS → RFS", title: "How each customer-facing service breaks down into resource-facing services.",
  sub: "Resource-facing services, the system that fulfils each and the resources it assigns or configures.",
  body: k => table(["Customer-facing service", "Resource-facing service", "Fulfilled by", "Resources", "Review state"],
    all(k, "cfs").flatMap(cf => { const rs = outs(k, cf.id, "realized_by", ["rfs"]);
      return rs.length ? rs.map(rf => h("tr", {}, cell(k, [cf]), cell(k, [rf]), cell(k, outs(k, rf.id, "fulfilled_by"), "No system"), cell(k, outs(k, rf.id, "assigns|configures"), "No resource"), state(rf)))
        : [h("tr", {}, cell(k, [cf]), h("td", {}, k.gap("No RFS")), txt("—", true), txt("—", true), state(cf))]; }),
    "No customer-facing services yet.") };

const somOrch: Tab = { id: "som-orchestration", label: "SOM orchestration", title: "The service-order orchestration for each customer-facing service.",
  sub: "SOM orders, their items, the orchestration process and the stages it runs.",
  body: k => {
    const som = all(k, "order_type").filter(o => scopeOf(k, o) === SOM);
    const rows = som.flatMap(o => outs(k, o.id, "has_order_item").map(it => { const procs = uniq([...outs(k, it.id, "orchestrated_by"), ...outs(k, o.id, "orchestrated_by")]);
      const st = procs.flatMap(p => (k.g.stepsOf(p.id, "has_sequence") as GNode[]).flatMap(s => k.g.stepsOf(s.id, "has_stage") as GNode[]));
      return h("tr", {}, cell(k, [o]), cell(k, [it]), cell(k, outs(k, it.id, "represents"), "Nothing represented"), cell(k, procs, "No orchestration process"), cell(k, st, procs.length ? "No stages" : undefined)); }));
    return table(["SOM order", "Order item", "Represents", "Orchestration process", "Stages"], rows,
      k.r.room.scope.some(s => /SOM/.test(s)) ? "No SOM orders yet: add a service order for the customer-facing services." : "No SOM orders: this project's scope is OSM COM only.");
  } };

const somStatus: Tab = { id: "som-status", label: "Status roll-up", title: "How resource-facing outcomes roll up to the service and the order.",
  sub: "For each CFS: its RFS, the function that fulfils each, and the state map that records the result.",
  body: k => table(["Customer-facing service", "Resource-facing service", "Fulfilled by function", "State map", "Review state"],
    all(k, "cfs").flatMap(cf => outs(k, cf.id, "realized_by", ["rfs"]).map(rf => { const fs = ins(k, rf.id, "fulfils", ["fulfillment_step"]);
      const maps = uniq(fs.flatMap(f => outs(k, f.id, "executed_by_process").flatMap(sp => outs(k, sp.id, "has_task")).flatMap(t => outs(k, t.id, "updates_state"))));
      return h("tr", {}, cell(k, [cf]), cell(k, [rf]), cell(k, fs, "No function"), cell(k, maps, "No state map"), state(rf)); })),
    "No customer-facing services with resource-facing services yet.") };

// ---------- 10 Readiness & packaging
const checklist: Tab = { id: "checklist", label: "Configuration checklist", title: "Every rule the design must meet before cartridges are generated.",
  sub: "Computed from the SCD ontology for this project's scope. Blocking checks stop spec.json; warnings are worth a look.",
  body: k => {
    const found = Model.checkModel(k.r); const scope = k.r.room.scope || [];
    const shapes = (Model.ONTOLOGY.shapes as any[]).filter(s => !s.scope || s.scope.some((x: string) => scope.includes(x)));
    const by = (id: string) => found.filter((v: any) => v.shape === id);
    const used = shapes.filter(s => all(k, s.class).length || by(s.id).length);
    const failing = used.filter(s => by(s.id).length).length;
    used.sort((a, b) => Number(!by(a.id).length) - Number(!by(b.id).length) || Number(a.severity !== "blocking") - Number(b.severity !== "blocking"));
    return h("div", {},
      h("p", { style: "margin:0 0 12px" }, h("b", {}, `${used.length - failing} of ${used.length} checks pass`), ` for the items in this design · ${plural(found.length, "issue")}.`),
      table(["Check", "Applies to", "Severity", "Result"], used.map(s => { const vs = by(s.id);
        return h("tr", {}, txt(s.description), txt(TYPE_LABEL[s.class] || s.class), h("td", {}, h("span", { class: `pill ${s.severity === "blocking" ? "red" : "amber"}` }, s.severity === "blocking" ? "Blocking" : "Warning")),
          h("td", {}, vs.length ? [k.gap(plural(vs.length, "item")), ...vs.slice(0, 6).map((v: any) => v.item && k.g.nodes[v.item] ? link(k.c, k.g.nodes[v.item]) : h("div", { class: "note" }, v.message)), vs.length > 6 ? h("div", { class: "note" }, `+${vs.length - 6} more`) : null]
            : h("span", { class: "pill green" }, "Pass"))); }), "Nothing to check yet."));
  } };

const compare: Tab = { id: "compare", label: "Existing vs proposed", title: "What is new, changed or untouched against an existing workspace.",
  sub: "Import a Design Studio workspace to treat this design as an incremental update.", body: k => workspaceCompare(k.c) };

const cartridges: Tab = { id: "cartridges", label: "Cartridges", title: "The cartridges this design will generate, and what goes in each.",
  sub: "Planned from the project's scope and the items in the design. The generator decides final names and versions.",
  body: k => {
    const scope = k.r.room.scope || []; const n = (ts: string[]) => ts.reduce((a, t) => a + all(k, t).length, 0);
    const somOrders = all(k, "order_type").filter(o => scopeOf(k, o) === SOM).length, comOrders = all(k, "order_type").length - somOrders;
    const plan: [string, string, boolean, [string, string[]][]][] = [
      ["Common catalog", "Product specifications, services and characteristics shared by the order cartridges", true,
        [["Product specifications", ["product_spec"]], ["Customer-facing services", ["cfs"]], ["Characteristics", ["attribute"]], ["Fulfillment patterns", ["fulfillment_pattern"]]]],
      ["OSM COM", "Product order: recognition, decomposition, orchestration and tasks", scope.some(s => /COM/.test(s)),
        [["Orders", ["order_type"]], ["Order items", ["order_item_spec"]], ["Fulfillment functions", ["fulfillment_step"]], ["Orchestration", ["orchestration_process", "orchestration_sequence", "orchestration_stage"]],
          ["Rules", ["decomposition_rule", "routing_rule", "recognition_rule", "ponr_policy", "lifecycle_policy"]], ["Processes & tasks", ["subprocess", "manual_task", "automation_task"]], ["Integration", ["integration_contract", "xquery", "event_handler"]]]],
      ["OSM SOM", "Service order: CFS to RFS decomposition and service orchestration", scope.some(s => /SOM/.test(s)) || somOrders > 0,
        [["Service orders", ["order_type"]], ["Resource-facing services", ["rfs"]], ["Resources", ["resource_logical", "resource_physical"]]]],
    ];
    const views = all(k, "composite_view");
    return h("div", {},
      table(["Cartridge", "Holds", "Contents from this design", "Status"], plan.map(([name, what, on, parts]) => h("tr", {}, h("td", {}, h("b", {}, name)), txt(what),
        h("td", {}, parts.map(([l, ts]) => h("div", {}, `${l}: `, h("b", {}, String(l === "Service orders" ? somOrders : l === "Orders" ? comOrders : n(ts)))))),
        h("td", {}, on ? h("span", { class: "pill teal" }, "Planned") : h("span", { class: "pill outline" }, "Not in scope")))), ""),
      views.length ? block("Composite views", plural(views.length, "composite cartridge view"), "Groups of functions, systems and tasks deployed together.",
        table(["Composite view", "Groups", "Review state"], views.map(v => h("tr", {}, cell(k, [v]), cell(k, outs(k, v.id, "groups"), "Groups nothing"), state(v))), "")) : null,
      h("p", { class: "note" }, "Order cartridges depend on the common catalog. Cartridges are generated from the approved spec.json on the Outcome screen."));
  } };

const roles: Tab = { id: "roles", label: "Roles & workgroups", title: "Who can see and work on which tasks.",
  sub: "Roles, the workgroups they belong to and the tasks they may work. Every manual task needs a role.",
  body: k => {
    const orphan = all(k, "manual_task").filter(t => !ins(k, t.id, "permits").length);
    return table(["Role", "Workgroups", "Permitted tasks", "Review state"], [
      ...all(k, "role").map(x => h("tr", {}, cell(k, [x]), outs(k, x.id, "member_of").length ? cell(k, outs(k, x.id, "member_of")) : txt("—", true), cell(k, outs(k, x.id, "permits"), "No tasks"), state(x))),
      ...orphan.map(t => h("tr", {}, h("td", {}, k.gap("No role")), txt("—", true), cell(k, [t]), txt("—", true)))], "No roles or manual tasks yet.");
  } };

const walkthrough: Tab = { id: "walkthrough", label: "Sample order", title: "Walk one sample order through the design, step by step.",
  sub: "Pick a product: the walkthrough follows its order from receipt to completion and flags every step the design can't carry out yet.",
  body: k => {
    const ps = pickProduct(k); if (!ps) return h("p", { class: "empty" }, "No product specifications yet.");
    const items = ins(k, ps.id, "represents", ["order_item_spec"]); const orders = uniq(items.flatMap(it => ins(k, it.id, "has_order_item")));
    const recog = uniq(orders.flatMap(o => ins(k, o.id, "recognizes"))); const decomp = uniq(items.flatMap(it => ins(k, it.id, "decomposes")));
    const fs = functionsOf(k, ps); const pn = fs.findIndex(f => ponrAfter(k, f).length);
    const step = (ok: boolean, title: string, detail: Kid) => h("li", { class: `walk ${ok ? "ok" : "bad"}` }, h("span", { class: "mark", "aria-hidden": "true" }, ok ? "✓" : "!"),
      h("div", {}, h("b", {}, title), h("span", { class: "sr" }, ok ? " (ready)" : " (gap)"), h("div", { class: "note" }, detail)));
    if (!orders.length) k.gap(); if (!recog.length) k.gap();
    let allOk = true;
    const fnSteps = fs.map((f, i) => { const sys = systemsOf(k, f), sp = outs(k, f.id, "executed_by_process"), ok = sys.length > 0 && (!stageOf(k, f).length || sp.length > 0); if (!ok) { k.gap(); allOk = false; }
      return step(ok, `${i + 1}. ${f.label}`, [sys.length ? `Runs on ${sys.map(s => s.label).join(", ")}` : "No system runs this function", " · ",
        sp.length ? `${sp.map(s => s.label).join(", ")}: ${plural(sp.flatMap(s => outs(k, s.id, "has_task")).length, "task")}` : "no subprocess", i === pn ? " · point of no return after this function" : ""]); });
    if (!fs.length) k.gap();
    return h("div", {}, productChips(k, "readiness.walkthrough"),
      h("ol", { class: "walklist" },
        step(orders.length > 0, "Order received", orders.length ? `${orders.map(o => `${o.label} (${scopeOf(k, o)})`).join(", ")} with item ${items.map(i => i.label).join(", ")}` : "No order type carries this product yet"),
        step(recog.length > 0, "Order recognised", recog.length ? `By ${recog.map(x => x.label).join(", ")}` : "No recognition rule selects the order"),
        step(fs.length > 0, "Order decomposed", decomp.length ? `By ${decomp.map(d => d.label).join(", ")} into ${plural(fs.length, "component")}` : fs.length ? `From the ${[...new Set(patternsOf(k, ps).map(p => p.label))].join(", ")} pattern into ${plural(fs.length, "component")}` : "No pattern or decomposition rule"),
        ...fnSteps,
        step(fs.length > 0 && allOk, "Order completed", fs.length ? (allOk ? "Every component has a function and a system" : "Not until the gaps above are closed") : "Nothing to complete")),
      h("p", { class: "note" }, "A dry run over the design, not an OSM run. It checks that every step has what OSM needs to carry it out."));
  } };

// ---------- sections
export const OSM_SECTIONS: Section[] = [
  { id: "catalog", label: "Product catalog", group: "Catalog", tabs: [productSpecs, characteristics] },
  { id: "mapping", label: "Product mapping", group: "Catalog", tabs: [productCfs, charMapping, productPattern] },
  { id: "patterns", label: "Fulfillment patterns", group: "Catalog", tabs: [patterns, functions, catalogMap] },
  { id: "orders", label: "Order model", group: "Order & orchestration", tabs: [orderTypes, orderItems, dataDictionary, recognition, lifecycle] },
  { id: "orchestration", label: "Orchestration", group: "Order & orchestration", tabs: [planPreview, decomposition, stages, routing, granularity, dependencies] },
  { id: "change", label: "Change & status control", group: "Order & orchestration", tabs: [ponr, revisions, statusRollup] },
  { id: "process", label: "Process & tasks", group: "Execution", tabs: [processFlows, tasks, exceptions, jeopardy] },
  { id: "integration", label: "Integration", group: "Execution", tabs: [systems, contracts, dataMapping, comSom] },
  { id: "som", label: "Service order (SOM)", group: "Execution", tabs: [cfsRfs, somOrch, somStatus] },
  { id: "readiness", label: "Readiness & packaging", group: "Readiness", tabs: [checklist, compare, cartridges, roles, walkthrough] },
];

/** Resolve "section.tab|pick" to its section and tab; unknown parts fall back to the first. */
export function osmRoute(param?: string): { s: Section; t: Tab; pick?: string } {
  const [path, pick] = (param || "").split("|"); const [sid, tid] = path.split(".");
  const s = OSM_SECTIONS.find(x => x.id === sid) || OSM_SECTIONS[0];
  return { s, t: s.tabs.find(x => x.id === tid) || s.tabs[0], pick: pick || undefined };
}

/** Gaps per section, for the side navigation: the same Missing cells each tab shows. */
function countGaps(c: Ctx, g: G, s: Section): number {
  let n = 0; const k: K = { c, r: c.room, g, gap: () => { n++; return h("span", {}); }, nGaps: () => n };
  for (const t of s.tabs) if (!["product-cfs", "compare", "plan", "revisions", "walkthrough"].includes(t.id)) t.body(k);
  return n;
}

export function screenOSM(c: Ctx): El {
  const r = c.room; const g = new Model.Graph(r); const { s, t, pick } = osmRoute(c.param);
  let gaps = 0;
  const k: K = { c, r, g, pick, nGaps: () => gaps, gap: (why?: string) => { gaps++; return h("span", { class: "why", style: "margin:0" }, why ? `Missing: ${why}` : "Missing"); } };
  const body = t.body(k);
  const groups = [...new Set(OSM_SECTIONS.map(x => x.group))];
  const open = r.findings.filter(f => !CLOSED.includes(f.status)).length;
  return h("div", {}, header(c),
    h("div", { class: "osm" },
      h("nav", { class: "osm-nav", "aria-label": "OSM design views" }, groups.map(gr => h("div", { class: "osm-group" }, h("div", { class: "sec-label" }, gr),
        OSM_SECTIONS.filter(x => x.group === gr).map(x => { const n = countGaps(c, g, x);
          return h("button", { class: x.id === s.id ? "on" : "", "aria-current": x.id === s.id ? "page" : undefined, onclick: () => c.go("osm", x.id) },
            h("span", {}, x.label), n ? h("span", { class: "count", "aria-label": `${plural(n, "gap")}`, title: plural(n, "gap") }, String(n)) : null); })))),
      h("div", { class: "osm-main" },
        h("div", { class: "headline" }, h("h2", {}, t.title), h("p", {}, t.sub)),
        h("div", { class: "chips", role: "group", "aria-label": `${s.label} views`, style: "margin:0 0 16px" },
          s.tabs.map(x => h("button", { class: `chip ${x.id === t.id ? "on" : ""}`, "aria-pressed": x.id === t.id ? "true" : "false", onclick: () => c.go("osm", `${s.id}.${x.id}${pick ? "|" + pick : ""}`) }, x.label))),
        body,
        h("div", { class: "osm-foot" }, gaps ? h("span", { class: "why", style: "margin:0" }, `${plural(gaps, "gap")} in this view`) : h("span", { class: "pill green" }, "No gaps in this view"),
          h("span", { class: "note", style: "margin:0" }, ` · Views are read-only: any change goes through the review queue${open ? ` · ${plural(open, "open finding")} in the project` : ""}.`)),
        statusLegend())));
}
