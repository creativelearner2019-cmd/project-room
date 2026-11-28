import type { Ev } from "./rules";



// Design model logic for the screens: SCD ontology checks, spec.json in the cartridge generator's format, its
// validation report, version comparison and input-package manifests. A line-for-line mirror of
// plugin/server/scd_studio/model.py; tests/test_parity.py runs both on the same rooms and compares the results.

declare const __ONTOLOGY__: any;
declare const __SPEC_SCHEMA__: any;
declare const __SAMPLE_WS__: any;

export const Model = (() => {
  const ONTOLOGY = __ONTOLOGY__;
  const SPEC_SCHEMA = __SPEC_SCHEMA__;
  const CLASSES: Record<string, any> = Object.fromEntries(ONTOLOGY.classes.map((c: any) => [c.id, c]));
  const GOVERNANCE = ["requirement", "decision", "assumption"];
  const SPEC_FORMAT = "oracle-communications-studio-model-spec/v2";
  const STUDIO_KEYS = ["domains", "targetSystems", "productSpecifications", "productSpecAttributes", "customerFacingServices", "cfsAttributes",
    "fulfillmentFunctions", "fulfillmentPatterns", "granularityLevels", "routingRules", "functionalAreas", "providerFunctions",
    "actionTypes", "relationshipTypes", "productSpecFulfillmentPatternMappings", "productSpecCfsMappings",
    "productSpecAttributeCfsAttributeMappings", "orderTypes", "orderItemSpecifications", "orderComponentSpecifications",
    "orchestrationProcesses", "orchestrationSequences", "orchestrationStages", "manualTasks", "automationTasks", "subprocesses",
    "decompositionRules", "mappingRules", "parameterBindings", "transformationSequences", "hostedSpecifications", "recognitionRules",
    "xqueries", "eventHandlers", "controlDataStructures", "fulfillmentStateMaps", "lifecyclePolicies", "pointOfNoReturnPolicies",
    "roles", "workgroups", "permissions", "integrationContracts", "concurrencyModels", "targetSystemsDisplayNames",
    "fulfillmentFunctionsDisplayNames"];
  const OK = ["approved", "approved_conditions"];
  const DEAD = ["rejected", "not_applicable"];
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const sortBy = <T>(xs: T[], k: (x: T) => string) => [...xs].sort((a, b) => cmp(k(a), k(b)));
  const uniqSorted = (xs: string[]) => [...new Set(xs)].sort(cmp);

  // ---- canonical JSON (as Python json.dumps(sort_keys=True, separators=(",", ":")) with ensure_ascii) and SHA-256
  function canon(x: any): string {
    if (x === null || x === undefined) return "null";
    if (typeof x === "string") return JSON.stringify(x).replace(/[\u007f-￿]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
    if (typeof x === "number" || typeof x === "boolean") return JSON.stringify(x);
    if (Array.isArray(x)) return "[" + x.map(canon).join(",") + "]";
    return "{" + Object.keys(x).filter(k => x[k] !== undefined).sort(cmp).map(k => canon(k) + ":" + canon(x[k])).join(",") + "}";
  }
  const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d,
    0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  function sha256(text: string): string {
    const msg = new TextEncoder().encode(text); const len = msg.length; const nb = ((len + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(nb); buf.set(msg); buf[len] = 0x80; const dv = new DataView(buf.buffer);
    dv.setUint32(nb - 4, (len * 8) >>> 0); dv.setUint32(nb - 8, Math.floor((len * 8) / 0x100000000));
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]); const w = new Uint32Array(64);
    const rot = (x: number, n: number) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < nb; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) { const s0 = rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0; }
      let [a, b, c, d, e, f, g, hh] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (hh + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
        const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += hh;
    }
    return Array.from(H, x => x.toString(16).padStart(8, "0")).join("");
  }
  const hash = (x: any) => sha256(canon(x));
  const eq = (a: any, b: any) => canon(a) === canon(b);
  const str = (v: any) => (v === undefined ? "" : v === null ? "None" : String(v));

  // ---- links
  function resolveRelation(text: string, frm: string, to: string): [string | null, string | null] {
    let t = String(text || "").trim(); let q: string | null = null;
    let m = t.match(/^(.*?)\s*\((.+)\)\s*$/); if (m) { t = m[1]; q = m[2].trim(); }
    const low = t.toLowerCase();
    const fits = ONTOLOGY.relations.filter((r: any) => r.from.includes(frm) && r.to.includes(to));
    const match = (word: string): string | null => {
      for (const r of fits) if (word === r.id || word === r.label.toLowerCase() || word.replace(/_/g, " ") === r.id.replace(/_/g, " ")) return r.id;
      for (const r of fits) if (r.aliases.map((a: string) => a.toLowerCase()).includes(word)) return r.id;
      return null;
    };
    m = low.match(/^(.*\S)\s+(\d+)$/);  // "step 3", "stage 2", "task 1": an ordered relation and its position
    if (m) { const rel = match(m[1]); if (rel && ONTOLOGY.relations.find((r: any) => r.id === rel).qualifier?.type === "integer") return [rel, m[2]]; }
    return [match(low), q];
  }
  const allowedRelations = (frm: string, to: string) => ONTOLOGY.relations.filter((r: any) => r.from.includes(frm) && r.to.includes(to)).map((r: any) => r.id);
  function normalizeEdges(r: any) {
    const types: Record<string, string> = Object.fromEntries(r.nodes.map((n: any) => [n.id, n.type]));
    for (const e of r.edges) {
      if ("rel" in e) continue;
      const [rel, q] = resolveRelation(e.type || "", types[e.from] || "", types[e.to] || "");
      e.rel = rel; if (q !== null && !("qualifier" in e)) e.qualifier = q;
    }
  }

  // ---- names
  function pascal(label: string): string { const s = (label || "").match(/[A-Za-z0-9]+/g)?.map(w => w[0].toUpperCase() + w.slice(1)).join("") || ""; return /^[0-9]/.test(s) ? "N" + s : s; }
  const nameOf = (n: any): string => n.props?.name || pascal(n.label);
  const DATA_TYPES: Record<string, string> = { ...Object.fromEntries(CLASSES.attribute.attributes.dataType.enum.map((d: string) => [d.toLowerCase(), d])),
    string: "String", integer: "Number", decimal: "Number", number: "Number", boolean: "Boolean", date: "Date", datetime: "DateTime", enumeration: "String (LOV)", lov: "String (LOV)" };
  const dataType = (n: any): string => DATA_TYPES[String(n.props?.dataType ?? "").toLowerCase()] || "";
  const displayOf = (n: any): string => n.props?.displayName || n.label;

  class Graph {
    nodes: Record<string, any> = {}; edges: any[] = [];
    constructor(public r: any, settled = false) {
      for (const n of r.nodes) if (settled ? OK.includes(n.status) : !DEAD.includes(n.status)) this.nodes[n.id] = n;
      for (let e of r.edges) {
        if (!(e.from in this.nodes) || !(e.to in this.nodes) || ["rejected", "conflict"].includes(e.status)) continue;
        if (settled && e.status !== "approved") continue;
        if (!("rel" in e)) { const [rel, q] = resolveRelation(e.type || "", this.nodes[e.from].type, this.nodes[e.to].type); e = { ...e, rel, ...(q !== null && !("qualifier" in e) ? { qualifier: q } : {}) }; }
        this.edges.push(e);
      }
    }
    of(t: string) { return sortBy(Object.values(this.nodes).filter(n => n.type === t), n => n.id); }
    out(id: string, rels: string) { const w = rels.split("|"); return this.edges.filter(e => e.from === id && w.includes(e.rel)); }
    inn(id: string, rels: string) { const w = rels.split("|"); return this.edges.filter(e => e.to === id && w.includes(e.rel)); }
    targets(id: string, path: string): string[] {
      let found: string[] = [];
      for (const alt of path.split("|")) { let fr = [id]; for (const step of alt.split("/")) fr = fr.flatMap(f => this.out(f, step).map(e => e.to)); found = found.concat(fr); }
      return uniqSorted(found);
    }
    domainOf(n: any): string | null {
      const d = n.props?.domain; if (d) return d.includes(" ") ? pascal(d) : d;
      for (const e of this.inn(n.id, "contains")) return nameOf(this.nodes[e.from]);
      if (n.type === "product_spec") for (const e of this.out(n.id, "selects_pattern")) if (e.qualifier) return pascal(e.qualifier);
      if (n.type === "cfs") for (const e of this.inn(n.id, "realizes")) { const x = this.domainOf(this.nodes[e.from]); if (x) return x; }
      return null;
    }
    stepsOf(pid: string, rel = "has_step") {
      const ord = (e: any) => { const v = parseInt(e.qualifier || "0", 10); return isNaN(v) || !/^-?\d+$/.test(String(e.qualifier || "0")) ? 0 : v; };
      return [...this.out(pid, rel)].sort((a, b) => ord(a) - ord(b) || cmp(a.to, b.to)).map(e => this.nodes[e.to]);
    }
  }

  // ---- ontology check
  const inScope = (r: any, s: any) => !s.scope || s.scope.some((x: string) => (r.room.scope || []).includes(x));
  function checkModel(r: any, settled = false): any[] {
    const g = new Graph(r, settled); const out: any[] = [];
    const v = (shape: string, sev: string, n: any, msg: string) => out.push({ shape, severity: sev, item: n ? n.id : null, label: n ? n.label : null, message: msg });
    for (const e of g.edges) {
      const a = g.nodes[e.from], b = g.nodes[e.to];
      if (!e.rel) { const ok = allowedRelations(a.type, b.type);
        v("SH-LINK-TYPE", "blocking", a, `Link "${e.type}" from ${a.label} to ${b.label} is not an ontology relation` + (ok.length ? ` (allowed: ${ok.join(", ")}).` : `; no relation links a ${CLASSES[a.type].label} to a ${CLASSES[b.type].label}.`)); }
    }
    for (const s of ONTOLOGY.shapes) {
      if (!inScope(r, s)) continue;
      for (const n of g.of(s.class)) {
        if ("when" in s && !g.inn(n.id, s.when).length) continue;
        if ("path" in s && g.targets(n.id, s.path).length < (s.minCount ?? 1)) v(s.id, s.severity, n, `${n.label}: ${s.description}`);
        if ("property" in s) { const val = s.property === "domain" ? g.domainOf(n) : s.property === "dataType" ? dataType(n) : n.props?.[s.property]; if (!val) v(s.id, s.severity, n, `${n.label}: ${s.description}`); }
        if ("exclusive" in s && s.exclusive.every((x: string) => g.out(n.id, x).length)) v(s.id, s.severity, n, `${n.label}: ${s.description}`);
        if ("inverse" in s && g.inn(n.id, s.inverse).length < (s.minCount ?? 1)) v(s.id, s.severity, n, `${n.label}: ${s.description}`);
        if ("uniqueQualifier" in s) { const qs = g.out(n.id, s.uniqueQualifier).map(e => e.qualifier ?? null); if (new Set(qs).size !== qs.length || qs.includes(null)) v(s.id, s.severity, n, `${n.label}: ${s.description}`); }
      }
      if ("acyclic" in s) {
        const seen: Record<string, number> = {};
        const visit = (id: string, stack: string[]): string[] | null => {
          seen[id] = 1;
          for (const e of g.out(id, s.acyclic)) { if (seen[e.to] === 1) return [...stack, e.to]; if (!seen[e.to]) { const c = visit(e.to, [...stack, e.to]); if (c) return c; } }
          seen[id] = 2; return null;
        };
        for (const n of g.of(s.class)) if (!seen[n.id]) { const cyc = visit(n.id, [n.id]); if (cyc) { v(s.id, s.severity, g.nodes[cyc[cyc.length - 1]], `Cycle: ${cyc.map(x => g.nodes[x].label).join(" → ")}.`); break; } }
      }
    }
    return out;
  }

  // ---- spec.json
  function incremental(r: any, g?: Graph): any {
    const ws = r.workspace || {}; g = g || new Graph(r, false);
    const have = new Map<string, any>(); for (const e of ws.entities || []) if (e.class) have.set(`${e.class}\u0000${e.name.toLowerCase()}`, e);
    const byName = new Map<string, any[]>(); for (const e of ws.entities || []) byName.set(e.name.toLowerCase(), [...(byName.get(e.name.toLowerCase()) || []), e]);
    const rows: any[] = [], matched = new Set<string>(), collisions: any[] = [];
    for (const n of sortBy(Object.values(g.nodes), n => n.id)) {
      if (GOVERNANCE.includes(n.type) || n.type === "attribute") continue;
      const key = `${n.type}\u0000${nameOf(n).toLowerCase()}`; const e = have.get(key);
      if (e) {
        matched.add(key);
        const changed = ([["displayName", displayOf(n)], ["domain", g.domainOf(n)]] as [string, any][]).filter(([f, val]) => val && e[f] && e[f] !== val).map(([f]) => f);
        rows.push({ item: n.id, class: n.type, name: nameOf(n), change: changed.length ? "changed" : "unchanged", fields: changed, path: e.path, project: e.project });
      } else {
        const other = (byName.get(nameOf(n).toLowerCase()) || []).filter(x => x.class && x.class !== n.type);
        if (other.length) collisions.push({ item: n.id, name: nameOf(n), class: n.type, existing: other[0].class, path: other[0].path });
        rows.push({ item: n.id, class: n.type, name: nameOf(n), change: "new" });
      }
    }
    const keys = [...have.keys()].sort((a, b) => { const [ca, na] = a.split("\u0000"), [cb, nb] = b.split("\u0000"); return cmp(ca, cb) || cmp(na, nb); });
    const untouched = keys.filter(k => !matched.has(k)).map(k => { const e = have.get(k); return { class: e.class, name: e.name, path: e.path }; });
    const counts: any = {}; for (const c of ["new", "changed", "unchanged"]) counts[c] = rows.filter(x => x.change === c).length; counts.untouched = untouched.length;
    return { rows, untouched, collisions, counts };
  }

  function buildSpec(r: any): { spec: any; excluded: any[] } {
    const g = new Graph(r, true);
    const modelTypes = Object.keys(CLASSES).filter(c => !GOVERNANCE.includes(c));
    const excluded = sortBy(r.nodes.filter((n: any) => !OK.includes(n.status) && n.type in CLASSES), (n: any) => n.id);
    const sm: any = Object.fromEntries(STUDIO_KEYS.map(k => [k, []]));
    const doms: Record<string, string> = {};
    for (const d of g.of("domain")) doms[nameOf(d)] = displayOf(d);
    const dom = (n: any) => { const d = g.domainOf(n); if (d && !(d in doms)) doms[d] = d; return d || ""; };
    const owners: Record<string, [string, any]> = {};
    for (const [t, key, akey, ok] of [["product_spec", "productSpecifications", "productSpecAttributes", "productSpecification"], ["cfs", "customerFacingServices", "cfsAttributes", "customerFacingService"]]) {
      for (const n of g.of(t)) {
        const d = dom(n);
        sm[key].push({ name: nameOf(n), domain: d, displayName: displayOf(n), domainDisplayName: doms[d] ?? d });
        for (const e of g.out(n.id, "has_attribute")) {
          const a = g.nodes[e.to]; owners[a.id] = [t, n];
          sm[akey].push({ [ok]: nameOf(n), name: nameOf(a), dataType: dataType(a), displayName: displayOf(a), [`${ok}DisplayName`]: displayOf(n) });
        }
      }
    }
    const steps: Record<string, string> = {};
    for (const p of g.of("fulfillment_pattern")) {
      const seq = g.stepsOf(p.id); for (const s of seq) steps[nameOf(s)] = displayOf(s);
      sm.fulfillmentPatterns.push({ name: nameOf(p), description: p.props?.description ?? (p.rationale ?? ""), functionSequence: seq.map(nameOf), displayName: displayOf(p), functionSequenceDisplayNames: seq.map(displayOf) });
    }
    const sk = Object.keys(steps).sort(cmp);
    sm.fulfillmentFunctions = sk.map(k => ({ name: k, displayName: steps[k] })); sm.fulfillmentFunctionsDisplayNames = sk.map(k => steps[k]);
    sm.targetSystems = g.of("system").map(s => ({ name: nameOf(s), displayName: displayOf(s) })); sm.targetSystemsDisplayNames = g.of("system").map(displayOf);
    const patOf: Record<string, any> = {};
    for (const ps of g.of("product_spec")) for (const e of g.out(ps.id, "selects_pattern")) {
      const p = g.nodes[e.to]; if (!(ps.id in patOf)) patOf[ps.id] = p; const seq = g.stepsOf(p.id); const d = dom(ps);
      sm.productSpecFulfillmentPatternMappings.push({ domain: d, productSpecification: nameOf(ps), fulfillmentPattern: nameOf(p), functionSequence: seq.map(nameOf), domainDisplayName: doms[d] ?? d,
        productSpecificationDisplayName: displayOf(ps), fulfillmentPatternDisplayName: displayOf(p), functionSequenceDisplayNames: seq.map(displayOf) });
    }
    for (const ps of g.of("product_spec")) for (const e of g.out(ps.id, "realizes")) {
      const c = g.nodes[e.to]; const d = dom(ps);
      const p = patOf[ps.id] || g.out(c.id, "uses_pattern").map(x => g.nodes[x.to])[0] || null;
      const q = String(e.qualifier || "primary").toLowerCase();
      sm.productSpecCfsMappings.push({ domain: d, productSpecification: nameOf(ps), customerFacingService: nameOf(c),
        relationship: ["primary", "auxiliary"].includes(q) ? (e.qualifier ? e.qualifier[0].toUpperCase() + e.qualifier.slice(1).toLowerCase() : "Primary") : "Primary",
        fulfillmentPattern: p ? nameOf(p) : "", domainDisplayName: doms[d] ?? d, productSpecificationDisplayName: displayOf(ps), customerFacingServiceDisplayName: displayOf(c), fulfillmentPatternDisplayName: p ? displayOf(p) : "" });
    }
    for (const a of g.of("attribute")) for (const e of g.out(a.id, "maps_attribute")) {
      const b = g.nodes[e.to]; const [ta, oa] = owners[a.id] || [null, null]; const [tb, ob] = owners[b.id] || [null, null];
      if (ta === "product_spec" && tb === "cfs") sm.productSpecAttributeCfsAttributeMappings.push({ productSpecification: nameOf(oa), productSpecAttribute: nameOf(a), customerFacingService: nameOf(ob),
        cfsAttribute: nameOf(b), dataType: dataType(a), description: e.type ?? "", productSpecificationDisplayName: displayOf(oa), productSpecAttributeDisplayName: displayOf(a),
        customerFacingServiceDisplayName: displayOf(ob), cfsAttributeDisplayName: displayOf(b) });
    }
    sm.domains = Object.keys(doms).sort(cmp).map(k => ({ name: k, displayName: doms[k] }));
    genericSections(g, sm);
    const entity: Record<string, string> = { ...Object.fromEntries(ONTOLOGY.classes.filter((c: any) => c.spec).map((c: any) => [c.id, c.spec[0].section])), product_spec: "productSpecifications", cfs: "customerFacingServices", fulfillment_pattern: "fulfillmentPatterns", fulfillment_step: "fulfillmentFunctions",
      system: "targetSystems", domain: "domains", attribute: "attributes", rfs: "serviceModel.resourceFacingServices", resource_logical: "serviceModel.resources",
      resource_physical: "serviceModel.resources", network_entity: "serviceModel.networkEntities", requirement: "requirements", decision: "decisions", assumption: "assumptions" };
    const ws = r.workspace;
    const spec = {
      schema: SPEC_FORMAT, generatedAt: r.baseline.approvedAt || "DRAFT", studioModel: sm,
      "x-scd": {
        format: "scd-handoff/1.0", ontology: ONTOLOGY.version, label: r.baseline.status === "approved" ? "APPROVED" : "DRAFT — NOT APPROVED",
        baseline: { version: r.baseline.version, status: r.baseline.status, approver: r.baseline.approvedBy, approvedAt: r.baseline.approvedAt },
        initiative: { name: r.room.name, purpose: r.room.purpose ?? "", scope: r.room.scope || [], workspaceMode: ws ? "incremental" : "net-new", ...(ws ? { baselineWorkspace: { path: ws.path, fingerprint: ws.fingerprint } } : {}) },
        serviceModel: {
          resourceFacingServices: g.of("rfs").map(n => ({ name: nameOf(n), displayName: displayOf(n), realizes: g.inn(n.id, "realized_by").map(e => nameOf(g.nodes[e.from])),
            resources: g.targets(n.id, "assigns|configures").map(x => nameOf(g.nodes[x])), systems: g.targets(n.id, "fulfilled_by").map(x => nameOf(g.nodes[x])) })),
          resources: [...g.of("resource_logical"), ...g.of("resource_physical")].map(n => ({ name: nameOf(n), displayName: displayOf(n), kind: n.type === "resource_logical" ? "logical" : "physical",
            locatedOn: g.targets(n.id, "located_on").map(x => nameOf(g.nodes[x])) })),
          networkEntities: g.of("network_entity").map(n => ({ name: nameOf(n), displayName: displayOf(n) })) },
        requirements: g.of("requirement").map(n => ({ id: n.id, text: n.label })), decisions: g.of("decision").map(n => ({ id: n.id, text: n.label })),
        assumptions: g.of("assumption").map(n => ({ id: n.id, text: n.label })),
        acceptedFindings: r.findings.filter((f: any) => ["resolved", "accepted_risk", "not_applicable", "rejected", "deferred"].includes(f.status)).map((f: any) => ({ id: f.id, status: f.status, resolution: f.answer || f.rationale || null })),
        traceability: sortBy(Object.values(g.nodes), n => n.id).filter(n => modelTypes.includes(n.type) || GOVERNANCE.includes(n.type))
          .map(n => ({ item: n.id, entity: `${entity[n.type] ?? n.type}/${nameOf(n)}`, evidence: n.ev, status: n.status, ...(n.conditions ? { conditions: n.conditions } : {}) })),
        ...(ws ? { incremental: incremental(r, g) } : {}),
      },
    };
    return { spec, excluded };
  }

  // ---- ontology-declared sections (orchestration, PSR, runtime, lifecycle, security)
  const HAND_BUILT = new Set(["domains", "targetSystems", "productSpecifications", "productSpecAttributes", "customerFacingServices", "cfsAttributes", "fulfillmentFunctions",
    "fulfillmentPatterns", "productSpecFulfillmentPatternMappings", "productSpecCfsMappings", "productSpecAttributeCfsAttributeMappings", "targetSystemsDisplayNames", "fulfillmentFunctionsDisplayNames"]);
  function field(g: Graph, n: any, how: string): any {
    const i = how.indexOf(":"); const kind = how.slice(0, i), arg = how.slice(i + 1);
    if (kind === "prop") return String(n.props?.[arg] ?? "");
    if (kind === "ord") return g.stepsOf(n.id, arg).map(nameOf);
    const ends = kind.startsWith("out") ? g.out(n.id, arg).map(e => g.nodes[e.to]) : g.inn(n.id, arg).map(e => g.nodes[e.from]);
    const names = sortBy(ends, (x: any) => x.id).map(nameOf);
    return kind.endsWith("*") ? names : (names[0] ?? "");
  }
  function genericSections(g: Graph, sm: any) {
    for (const c of ONTOLOGY.classes) for (const spec of c.spec || []) {
      if (HAND_BUILT.has(spec.section)) continue;
      for (const n of g.of(c.id)) {
        const entry: any = { name: nameOf(n), displayName: displayOf(n), description: n.props?.description || n.rationale || "", ...(spec.const || {}) };
        for (const [f, how] of Object.entries(spec.fields || {})) entry[f] = field(g, n, how as string);
        sm[spec.section].push(entry);
      }
    }
    for (const role of g.of("role")) for (const e of g.out(role.id, "permits")) { const task = g.nodes[e.to];
      sm.permissions.push({ role: nameOf(role), task: nameOf(task), taskType: task.type === "manual_task" ? "manual" : "automation" }); }
  }
  function genericXrefs(sm: any): string[] {
    const names: Record<string, Set<string>> = {};
    for (const c of ONTOLOGY.classes) for (const spec of c.spec || []) { names[c.id] ||= new Set(); for (const x of sm[spec.section] || []) names[c.id].add(x.name); }
    const errs: string[] = [];
    for (const c of ONTOLOGY.classes) for (const spec of c.spec || []) {
      if (HAND_BUILT.has(spec.section)) continue;
      for (const [f, how] of Object.entries(spec.fields || {}) as [string, string][]) {
        const i = how.indexOf(":"); const kind = how.slice(0, i), arg = how.slice(i + 1); if (kind === "prop") continue;
        const r = ONTOLOGY.relations.find((x: any) => x.id === arg); const ends: string[] = kind.startsWith("in") ? r.from : r.to;
        if (!ends.some(e => e in names)) continue;
        const pool = new Set<string>(); ends.forEach(e => (names[e] || new Set()).forEach(v => pool.add(v)));
        (sm[spec.section] || []).forEach((x: any, j: number) => {
          if (x.name === undefined || x.name === null || !(f in x)) return;
          const vals = Array.isArray(x[f]) ? x[f] : x[f] ? [x[f]] : [];
          for (const v of vals) if (!pool.has(v)) errs.push(`${spec.section}[${j}].${f}: ${v} is not defined in spec.json`);
        });
      }
    }
    (sm.permissions || []).forEach((p: any, i: number) => {
      if (!(names.role || new Set()).has(p.role)) errs.push(`permissions[${i}]: role ${p.role} is not defined`);
      if (!(names.manual_task || new Set()).has(p.task) && !(names.automation_task || new Set()).has(p.task)) errs.push(`permissions[${i}]: task ${p.task} is not defined`);
    });
    return errs;
  }

  // ---- JSON Schema subset
  function schemaErrors(inst: any, schema: any, root?: any, path = "$"): string[] {
    root = root || schema;
    if ("$ref" in schema) return schemaErrors(inst, root.$defs[schema.$ref.split("/").pop()], root, path);
    const errs: string[] = [];
    const is: Record<string, (x: any) => boolean> = { object: x => x !== null && typeof x === "object" && !Array.isArray(x), array: Array.isArray, string: x => typeof x === "string",
      integer: x => Number.isInteger(x), boolean: x => typeof x === "boolean", number: x => typeof x === "number", null: x => x === null };
    if (schema.type) { const ts = Array.isArray(schema.type) ? schema.type : [schema.type]; if (!ts.some((t: string) => is[t](inst))) return [`${path}: expected ${ts.join(" or ")}`]; }
    if ("const" in schema && !eq(inst, schema.const)) errs.push(`${path}: must be '${schema.const}'`);
    if ("enum" in schema && !schema.enum.some((x: any) => eq(x, inst))) errs.push(`${path}: must be one of ${schema.enum.map(String).join(", ")}`);
    if (typeof inst === "string") {
      if (inst.length < (schema.minLength ?? 0)) errs.push(`${path}: must not be empty`);
      if ("pattern" in schema && !new RegExp(schema.pattern).test(inst)) errs.push(`${path}: '${inst}' does not match ${schema.pattern}`);
    }
    if (is.object(inst)) {
      for (const k of schema.required || []) if (!(k in inst)) errs.push(`${path}: missing required field ${k}`);
      const props = schema.properties || {};
      for (const [k, val] of Object.entries(inst)) { if (k in props) errs.push(...schemaErrors(val, props[k], root, `${path}.${k}`)); else if (schema.additionalProperties === false) errs.push(`${path}: field ${k} is not allowed`); }
    }
    if (Array.isArray(inst)) {
      if (inst.length < (schema.minItems ?? 0)) errs.push(`${path}: needs at least ${schema.minItems} entr${schema.minItems === 1 ? "y" : "ies"}`);
      if (schema.items) inst.forEach((x, i) => errs.push(...schemaErrors(x, schema.items, root, `${path}[${i}]`)));
      const key: string[] | undefined = schema["x-uniqueKey"];
      if (key) { const seen = new Set<string>(); inst.forEach((x, i) => { const k = is.object(x) ? key.map(p => str(x[p] === undefined ? null : x[p])) : [String(x)]; const ks = k.join("\u0000");
        if (seen.has(ks)) errs.push(`${path}[${i}]: duplicate ${key.join("/")} ${k.join("/")}`); seen.add(ks); }); }
    }
    return errs;
  }

  function validateSpec(r: any, spec: any): any {
    const sm = spec.studioModel || {};
    const names = (k: string) => new Set<string>((sm[k] || []).map((x: any) => x.name));
    const ps = names("productSpecifications"), cfs = names("customerFacingServices"), pats = names("fulfillmentPatterns"), funcs = names("fulfillmentFunctions"), doms = names("domains");
    const xref: string[] = [];
    (sm.productSpecCfsMappings || []).forEach((m: any, i: number) => {
      if (!ps.has(m.productSpecification)) xref.push(`productSpecCfsMappings[${i}]: unknown product specification ${m.productSpecification}`);
      if (!cfs.has(m.customerFacingService)) xref.push(`productSpecCfsMappings[${i}]: unknown CFS ${m.customerFacingService}`);
      if (m.fulfillmentPattern && !pats.has(m.fulfillmentPattern)) xref.push(`productSpecCfsMappings[${i}]: unknown pattern ${m.fulfillmentPattern}`);
    });
    (sm.productSpecFulfillmentPatternMappings || []).forEach((m: any, i: number) => {
      if (!ps.has(m.productSpecification)) xref.push(`productSpecFulfillmentPatternMappings[${i}]: unknown product specification ${m.productSpecification}`);
      if (!pats.has(m.fulfillmentPattern)) xref.push(`productSpecFulfillmentPatternMappings[${i}]: unknown pattern ${m.fulfillmentPattern}`);
    });
    (sm.fulfillmentPatterns || []).forEach((p: any, i: number) => p.functionSequence.forEach((f: string) => { if (!funcs.has(f)) xref.push(`fulfillmentPatterns[${i}]: function ${f} is not in fulfillmentFunctions`); }));
    xref.push(...genericXrefs(sm));
    for (const [k, owner, pool] of [["productSpecAttributes", "productSpecification", ps], ["cfsAttributes", "customerFacingService", cfs]] as [string, string, Set<string>][])
      (sm[k] || []).forEach((a: any, i: number) => { if (!pool.has(a[owner])) xref.push(`${k}[${i}]: owner ${a[owner]} does not exist`); });
    for (const k of ["productSpecifications", "customerFacingServices"]) (sm[k] || []).forEach((x: any, i: number) => { if (x.domain && !doms.has(x.domain)) xref.push(`${k}[${i}]: domain ${x.domain} is not in domains`); });
    const mandatory: string[] = []; const scope: string[] = r.room.scope || []; const osm = scope.some(s => ["OSM COM", "OSM SOM"].includes(s));
    if (osm && !(sm.productSpecifications || []).length) mandatory.push("At least one approved product specification is required for OSM.");
    const mapped = new Set<string>([...(sm.productSpecFulfillmentPatternMappings || []).map((m: any) => m.productSpecification), ...(sm.productSpecCfsMappings || []).filter((m: any) => m.fulfillmentPattern).map((m: any) => m.productSpecification)]);
    if (osm) mandatory.push(...[...ps].filter(p => !mapped.has(p)).sort(cmp).map(p => `Product specification ${p} has no fulfillment pattern mapping.`));
    mandatory.push(...(sm.fulfillmentPatterns || []).filter((p: any) => !p.functionSequence.length).map((p: any) => `Fulfillment pattern ${p.name} has an empty function sequence.`));
    const onto = checkModel(r, true);
    const inc = spec["x-scd"]?.incremental;
    const incErrors = (inc?.collisions || []).map((c: any) => `${c.name} is new as a ${CLASSES[c.class].label} but the workspace already has a ${CLASSES[c.existing].label} with that name (${c.path}).`);
    const incWarn = (r.workspace?.problems || []).map((w: string) => `Workspace: ${w}`);
    const sch = schemaErrors(spec, SPEC_SCHEMA);
    const blocking = onto.filter(o => o.severity === "blocking");
    const passed = !(sch.length || xref.length || mandatory.length || blocking.length || incErrors.length);
    const counts: any = {}; for (const k of ["domains", "productSpecifications", "customerFacingServices", "fulfillmentPatterns", "fulfillmentFunctions", "productSpecCfsMappings", "productSpecFulfillmentPatternMappings"]) counts[k] = (sm[k] || []).length;
    return { format: "scd-validation-report/1.0", spec: SPEC_FORMAT, specFingerprint: "sha256:" + hash(spec).slice(0, 16), passed,
      checks: { schema: { passed: !sch.length, errors: sch }, crossReferences: { passed: !xref.length, errors: xref }, mandatory: { passed: !mandatory.length, errors: mandatory },
        ontology: { passed: !blocking.length, errors: blocking.map(o => o.message), warnings: onto.filter(o => o.severity !== "blocking").map(o => o.message), version: ONTOLOGY.version },
        incremental: { applies: !!inc, passed: !incErrors.length, errors: incErrors, warnings: incWarn, ...(inc ? { counts: inc.counts } : {}) } },
      counts };
  }

  // ---- version comparison
  function diffSpec(a: any, b: any): any {
    const key = (x: any) => ("name" in x ? x.name : ["productSpecification", "customerFacingService", "fulfillmentPattern", "productSpecAttribute", "cfsAttribute"].map(k => str(x[k])).join("|"));
    const sa = a.studioModel || {}, sb = b.studioModel || {}; const out: any = { added: [], removed: [], changed: [], sections: {} };
    for (const sec of STUDIO_KEYS) {
      const xa = new Map<string, any>((sa[sec] || []).filter((x: any) => x && typeof x === "object").map((x: any) => [key(x), x]));
      const xb = new Map<string, any>((sb[sec] || []).filter((x: any) => x && typeof x === "object").map((x: any) => [key(x), x]));
      const add = [...xb.keys()].filter(k => !xa.has(k)).sort(cmp), rem = [...xa.keys()].filter(k => !xb.has(k)).sort(cmp);
      const chg = [...xa.keys()].filter(k => xb.has(k) && !eq(xa.get(k), xb.get(k))).sort(cmp);
      if (add.length || rem.length || chg.length) out.sections[sec] = { added: add.length, removed: rem.length, changed: chg.length };
      out.added.push(...add.map(k => ({ section: sec, key: k }))); out.removed.push(...rem.map(k => ({ section: sec, key: k })));
      out.changed.push(...chg.map(k => { const A = xa.get(k), B = xb.get(k); return { section: sec, key: k, fields: uniqSorted([...Object.keys(A), ...Object.keys(B)]).filter(f => !eq(A[f] ?? null, B[f] ?? null)) }; }));
    }
    return out;
  }
  function diffSections(a: Ev[], b: Ev[]): any {
    const xa = new Map(a.map(s => [s.loc, s.text])), xb = new Map(b.map(s => [s.loc, s.text]));
    return { added: [...xb].filter(([k]) => !xa.has(k)).map(([loc, text]) => ({ loc, text })), removed: [...xa].filter(([k]) => !xb.has(k)).map(([loc, text]) => ({ loc, text })),
      changed: [...xa].filter(([k, v]) => xb.has(k) && xb.get(k) !== v).map(([loc, before]) => ({ loc, before, after: xb.get(loc) })) };
  }

  // ---- manifests
  function manifestInputs(r: any, t: any): any {
    const pick = (n: any) => Object.fromEntries(["type", "label", "status", "ev", "props", "conditions"].map(k => [k, n[k] === undefined ? null : n[k]]));
    const items = sortBy(r.nodes.filter((n: any) => OK.includes(n.status)), (n: any) => n.id).map((n: any) => ({ id: n.id, status: n.status, sha: hash(pick(n)).slice(0, 12) }));
    const links = r.edges.filter((e: any) => e.status === "approved").map((e: any) => `${e.from}->${e.to}:${e.rel || e.type}`).sort(cmp);
    const tasks = Object.fromEntries(r.plan.tasks.map((x: any) => [x.id, x]));
    const upstreamOutputs = t.deps.map((d: string) => ({ task: d, output: tasks[d]?.output ?? null }));
    const sourceRefs = r.sources.filter((s: any) => !["superseded", "withdrawn"].includes(s.status)).map((s: any) => `${s.id}@${s.version}:${s.checksum}`);
    return { items, links, upstreamOutputs, sourceRefs };
  }
  const manifestDigest = (inputs: any) => "sha256:" + hash(inputs).slice(0, 16);
  function manifestDrift(r: any, t: any): string[] {
    const m = t.manifest; if (!m) return [];
    const now = manifestInputs(r, t); if (manifestDigest(now) === m.digest) return [];
    const before: Record<string, string> = Object.fromEntries(m.inputs.items.map((x: any) => [x.id, x.sha])), after: Record<string, string> = Object.fromEntries(now.items.map((x: any) => [x.id, x.sha]));
    const out = [...Object.keys(before).filter(i => !(i in after)).sort(cmp).map(i => `${i} is no longer approved`), ...Object.keys(after).filter(i => !(i in before)).sort(cmp).map(i => `${i} was approved since`),
      ...Object.keys(before).filter(i => i in after && before[i] !== after[i]).sort(cmp).map(i => `${i} changed`)];
    if (!eq(m.inputs.links, now.links)) out.push("approved links changed");
    // an upstream output still pending at approval (Full Auto approves every package at Start) is expected to arrive
    if (m.inputs.upstreamOutputs.some((b: any, i: number) => b.output !== null && b.output !== now.upstreamOutputs[i]?.output)) out.push("an upstream output changed");
    if (!eq(m.inputs.sourceRefs, now.sourceRefs)) out.push("source documents changed");
    return out;
  }

  return { ONTOLOGY, CLASSES, SPEC_FORMAT, STUDIO_KEYS, canon, sha256, hash, resolveRelation, allowedRelations, normalizeEdges, pascal, nameOf, displayOf, dataType,
    Graph, checkModel, buildSpec, incremental, schemaErrors, validateSpec, diffSpec, diffSections, manifestInputs, manifestDigest, manifestDrift };
})();
