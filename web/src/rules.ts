import { Model } from "./model";




// Deterministic rules shared by every screen. The Python server enforces the same rules;
// in an AI host the server's answer is authoritative, these only drive previews and hints.

export interface Ev { loc: string; text: string }
export interface Source { id: string; title: string; type: string; origin: string; version: string; received: string; checksum: string; classification: string; status: string; sections: Ev[]; path?: string; bytes?: number }
export interface GNode { id: string; type: string; label: string; status: string; ev: string[]; rationale?: string; confidence?: number; stage?: string; conditions?: string; props?: Record<string, any> }
export interface GEdge { from: string; to: string; type: string; status: string; rel?: string | null; qualifier?: string }
export interface Finding { id: string; title: string; category: string; severity: string; explanation: string; owner: string; due: string; blocks: string; status: string; ev: string[]; question: string; sample: string; answer?: string; rationale?: string; affects: string[] }
export interface IStep { id: string; label: string; sub: string; state: string; deps: string[] }
export interface Interp { id: string; source: string; status: string; agent: string; version: number; headline: string; subline: string; steps: IStep[];
  fields: { key: string; value: string; state: string }[]; context: string; corrections: { t: string; actor: string; text: string; version: number }[];
  history: { version: number; t: string; headline: string; steps: IStep[]; fields: { key: string; value: string; state: string }[] }[]; revisionNote?: string }
export interface Progress { kind: string; label: string; done: number; total: number; detail?: string; status: string; steps: { label: string; state: string }[]; started: string; updated: string }
export interface Manifest { id: string; task: string; planVersion: number; capability: string; approvedBy: string; approvedAt: string; digest: string; inputs: any }
export interface Task { id: string; title: string; agent: string; capability: string; deps: string[]; blockers: string[]; package: string; status: string; detail: string; output?: string; manifest?: Manifest }
export interface Person { id: string; name: string; roles: string[]; initials?: string }
export interface Audit { id: string; t: string; actor: string; role: string; action: string; target: string; from: string; to: string; rationale?: string; hash: string }
export interface ViewSpec { type: string; title: string; filter?: { types?: string[]; statuses?: string[] }; groupBy?: string; columns?: string; pattern?: string; compare?: { kind: string; a: string; b: string } }
export interface Room {
  schemaVersion: string;
  room: { id: string; name: string; owner: string; status: string; updated: string; scope: string[]; purpose: string;
    description?: string; lifecycle?: string; participants?: string[]; jiraRefs?: string[]; release?: string; workspaceBaseline?: string };
  user: Person; people: Person[];
  portfolio: { id: string; name: string; status: string; updated: string; folder?: string }[];
  sources: Source[]; nodes: GNode[]; edges: GEdge[]; findings: Finding[];
  interpretations: Interp[];
  progress?: Progress | null;
  report?: { version: number; generatedAt: string; by: string };
  plan: { version: number; status: string; approvedBy: string | null; approvedAt: string | null; goal: string; tasks: Task[];
    run?: { mode: string; status: string; startedBy: string; startedAt: string; packages: string[]; finishedAt?: string; reason?: string };
    changeRequests?: { t: string; actor: string; text: string }[] };
  baseline: { status: string; version: number | null; approvedBy: string | null; approvedAt: string | null };
  handoff: { status: string; bundleId: string | null; checksum: string | null; validation: string; released: boolean; releasedBy?: string; releasedAt?: string; report?: any };
  workspace?: { path: string; fingerprint: string; importedAt: string; importedBy: string; families: string[]; projects: any[]; entities: any[]; problems: string[]; counts: any } | null;
  specHistory?: { version: number; approvedBy: string; approvedAt: string; fingerprint: string; spec: any }[];
  reworks?: { id: string; status: string; reason: string; tasks: string[]; openedBy: string; openedAt: string; baselineVersion: number; copy: string; copySha: string; closedBy?: string; closedAt?: string; rationale?: string }[];
  manifestLog?: { id: string; task: string; digest: string; at: string }[];
  artifacts: { name: string; status: string; summary: string }[];
  activity: { t: string; text: string }[];
  audit: Audit[]; views: (ViewSpec & { id: string; savedBy: string })[];
}
export interface Result { ok: boolean; message: string; room: Room }

export const CLOSED = ["resolved", "accepted_risk", "not_applicable", "rejected", "deferred"];
export const SETTLED = ["approved", "approved_conditions", "rejected", "not_applicable"];
export const REQ_TYPES = ["requirement", "decision", "assumption"];
export const MODEL_TYPES: string[] = Object.keys(Model.CLASSES).filter(c => !REQ_TYPES.includes(c)); // from the SCD ontology
export const NEEDS_RATIONALE = ["reject", "approve_conditions", "not_applicable", "rework", "accepted_risk", "deferred"];

export const Rules = {
  normalize(r: any): Room {
    if (!r.interpretations) { const one = r.interpretation; r.interpretations = one && one.steps?.length ? [one] : []; delete r.interpretation; }
    for (const it of r.interpretations) {
      it.version ||= 1; it.history ||= [];
      it.corrections = (it.corrections || []).map((c: any) => (typeof c === "string" ? { t: "", actor: "", text: c, version: 1 } : c));
      let prev: string | null = null;
      it.steps.forEach((st: any, i: number) => { st.id ||= `s${i + 1}`; if (!st.deps) st.deps = prev ? [prev] : []; prev = st.id; });
    }
    Model.normalizeEdges(r); r.specHistory ||= []; r.reworks ||= [];
    for (const n of r.nodes) n.props ||= {};
    return r as Room;
  },
  interpsConfirmed(r: Room): boolean { return r.interpretations.length > 0 && r.interpretations.every(x => x.status === "confirmed"); },
  openFindings(r: Room, stage?: "plan" | "handoff"): Finding[] {
    return r.findings.filter(f => !CLOSED.includes(f.status) && (!stage || f.blocks === "plan" || (stage === "handoff" && f.blocks === "handoff")));
  },
  unsettled(r: Room, types: string[]): GNode[] { return r.nodes.filter(n => types.includes(n.type) && !SETTLED.includes(n.status)); },
  share(r: Room, types: string[]): number {
    const ns = r.nodes.filter(n => types.includes(n.type));
    return ns.length ? ns.filter(n => SETTLED.includes(n.status)).length / ns.length : 1;
  },
  taskState(r: Room, t: Task): { state: string; why: string } {
    if (t.status === "done") return { state: "done", why: "Output approved." };
    if (t.status === "output_review") return { state: "output_review", why: "Output waits for human review before downstream use." };
    if (t.status === "running") return { state: "running", why: "The assistant is executing this task." };
    if (t.status === "failed") return { state: "failed", why: "Run failed; the failure is recorded as evidence." };
    if (r.plan.status !== "approved") return { state: "waiting_plan", why: "The plan version is not approved yet." };
    const deps = t.deps.filter(d => r.plan.tasks.find(x => x.id === d)?.status !== "done");
    if (deps.length) return { state: "waiting", why: `Waiting for ${deps.join(", ")} to finish and be approved.` };
    const bl = t.blockers.filter(b => { const f = r.findings.find(x => x.id === b); return f && !CLOSED.includes(f.status); });
    if (bl.length) return { state: "blocked", why: `Blocked by open finding ${bl.join(", ")}.` };
    if (t.package !== "approved") return { state: "needs_package", why: "Input package needs approval before it can run." };
    const drift = Model.manifestDrift(r, t);
    if (drift.length) return { state: "needs_package", why: "Inputs changed since the package was approved (" + drift.slice(0, 4).join("; ") + "). Approve a new package." };
    return { state: "ready", why: "Predecessors, blockers and approvals are complete." };
  },
  has(r: Room, role: string): boolean { return r.user.roles.includes(role); },
  planGate(r: Room): string[] {
    const why: string[] = [];
    if (!Rules.has(r, "approver")) why.push("You need the approver role.");
    const open = Rules.openFindings(r, "plan").filter(f => f.blocks === "plan");
    if (open.length) why.push(`${open.length} plan-blocking finding${open.length > 1 ? "s are" : " is"} open (${open.map(f => f.id).join(", ")}).`);
    if (!Rules.interpsConfirmed(r)) why.push("Not every interpretation is confirmed.");
    if (r.plan.status === "approved") why.push("Plan is already approved.");
    return why;
  },
  interpretationGate(r: Room): string[] {
    const why: string[] = [];
    const flowIds = new Set(r.nodes.filter(n => n.type === "fulfillment_step" || n.type === "fulfillment_pattern").map(n => n.id));
    const open = r.findings.filter(f => f.affects.some(a => flowIds.has(a)) && !CLOSED.includes(f.status));
    if (open.length) why.push(`${open.length} question${open.length > 1 ? "s" : ""} about the flow still open (${open.map(f => f.id).join(", ")}).`);
    if (!Rules.has(r, "reviewer")) why.push("You need the reviewer role.");
    return why;
  },
  baselineGate(r: Room): string[] {
    const why: string[] = [];
    if (!Rules.has(r, "approver")) why.push("You need the approver role.");
    const open = Rules.openFindings(r, "handoff");
    if (open.length) why.push(`${open.length} finding${open.length > 1 ? "s" : ""} still open.`);
    const un = Rules.unsettled(r, [...REQ_TYPES, ...MODEL_TYPES]);
    if (un.length) why.push(`${un.length} requirement or design item${un.length > 1 ? "s are" : " is"} not reviewed yet.`);
    if (r.plan.status !== "approved") why.push("Execution plan not approved.");
    const notDone = r.plan.tasks.filter(t => t.status !== "done");
    if (notDone.length) why.push(`${notDone.length} task output${notDone.length > 1 ? "s" : ""} not approved.`);
    if (r.handoff.validation !== "passed") why.push("spec.json validation has not passed.");
    const blocking = Model.checkModel(r, true).filter(v => v.severity === "blocking");
    if (blocking.length) why.push(`${blocking.length} ontology rule(s) fail on approved content (${blocking[0].message}).`);
    if ((r.reworks || []).some(w => w.status === "open")) why.push("A rework is open; accept or discard it first.");
    if (r.baseline.status === "approved") why.push("Baseline already approved.");
    return why;
  },
  releaseGate(r: Room): string[] {
    const why: string[] = [];
    if (!Rules.has(r, "release_authority")) why.push("You need the release-authority role.");
    if (r.baseline.status !== "approved") why.push("Baseline is not approved.");
    if (r.handoff.validation !== "passed") why.push("Validation has not passed.");
    if (r.baseline.approvedBy && r.baseline.approvedBy === r.user.name) why.push("Separation of duties: the baseline approver cannot release.");
    if (r.handoff.released) why.push("Bundle already released.");
    if ((r.reworks || []).some(w => w.status === "open")) why.push("A rework is open.");
    return why;
  },
  roomStatus(r: Room): string {
    if (r.handoff.released) return "completed";
    if (!r.sources.length) return "capturing";
    if (!r.nodes.length) return "agent_reviewing";
    const pg = r.progress; if (pg && pg.status === "running" && ["validating", "extracting", "planning"].includes(pg.kind)) return pg.kind === "planning" ? "agent_planning" : "agent_reviewing";
    if ((r.plan.status === "approved" || r.plan.run?.status === "running") && r.plan.tasks.some(t => t.status !== "done")) return "executing";
    if (r.plan.status === "approved") return "awaiting_baseline";
    const qs = r.findings.filter(f => f.blocks === "plan" && !CLOSED.includes(f.status));
    if (qs.length) return "needs_review";
    if (!r.interpretations.length) return "agent_reviewing";
    if (!Rules.interpsConfirmed(r)) return "confirm_interpretation";
    if (!r.plan.tasks.length) return "agent_planning";
    return "awaiting_approval";
  },
  // downstream items reached from a node (impact)
  downstream(r: Room, id: string): string[] {
    const seen = new Set<string>(); const q = [id];
    while (q.length) { const c = q.shift()!; for (const e of r.edges) if (e.from === c && !seen.has(e.to) && e.rel !== "next") { seen.add(e.to); q.push(e.to); } }
    return [...seen];
  },
  upstream(r: Room, id: string): string[] {
    const seen = new Set<string>(); const q = [id];
    while (q.length) { const c = q.shift()!; for (const e of r.edges) if (e.to === c && !seen.has(e.from) && e.rel !== "next") { seen.add(e.from); q.push(e.from); } }
    return [...seen];
  },
  ev(r: Room, ref: string): { src?: Source; sec?: Ev } {
    const [sid, loc] = ref.split("#"); const src = r.sources.find(s => s.id === sid);
    return { src, sec: src?.sections.find(s => s.loc === loc) };
  },
  // spec.json from approved content only
  spec(r: Room): { spec: any; excluded: GNode[] } { return Model.buildSpec(r); },
  validateView(v: any): string[] {
    const errs: string[] = [];
    const allowed = ["type", "title", "filter", "groupBy", "columns", "compare", "pattern"];
    if (!v || typeof v !== "object" || Array.isArray(v)) return ["The view must be a JSON object."];
    for (const k of Object.keys(v)) if (!allowed.includes(k)) errs.push(`Field "${k}" is not allowed in a view spec.`);
    if (!["table", "chart", "graph", "matrix", "flow", "compare"].includes(v.type)) errs.push("type must be one of table, chart, graph, matrix, flow, compare.");
    if (v.type === "compare") { const c = v.compare; if (!c || typeof c !== "object" || !["spec", "source"].includes(c.kind) || typeof c.a !== "string" || typeof c.b !== "string")
      errs.push('compare needs {"kind": "spec" or "source", "a": ..., "b": ...}: spec versions like "v1" or "draft", or source ids.'); }
    else if ("compare" in v) errs.push("compare is only for type compare.");
    if ("pattern" in v && (v.type !== "flow" || typeof v.pattern !== "string")) errs.push("pattern is only for type flow and must be an item id.");
    if (typeof v.title !== "string" || !v.title.trim() || v.title.length > 80) errs.push("title must be text up to 80 characters.");
    const types = [...REQ_TYPES, ...MODEL_TYPES, "gap"]; const sts = ["approved", "approved_conditions", "proposed", "inferred", "conflict", "incomplete", "impacted", "rejected", "not_applicable", "rework"];
    if (v.filter !== undefined) {
      if (typeof v.filter !== "object") errs.push("filter must be an object.");
      else {
        for (const k of Object.keys(v.filter)) if (!["types", "statuses"].includes(k)) errs.push(`filter.${k} is not allowed.`);
        (v.filter.types || []).forEach((t: string) => { if (!types.includes(t)) errs.push(`Unknown item type "${t}".`); });
        (v.filter.statuses || []).forEach((s: string) => { if (!sts.includes(s)) errs.push(`Unknown status "${s}".`); });
      }
    }
    if (v.groupBy !== undefined && !["type", "status"].includes(v.groupBy)) errs.push("groupBy must be type or status.");
    if (v.columns !== undefined && v.columns !== "status") errs.push("columns must be status.");
    return errs;
  },
};

// File checks the screens run before upload. The server repeats them; these only give early feedback.
export const UPLOAD = {
  supported: [".md", ".txt", ".html", ".pdf", ".docx", ".xlsx", ".csv", ".pptx", ".drawio", ".vsdx", ".png", ".jpg", ".jpeg", ".json", ".yaml", ".yml", ".xml", ".svg"],
  convert: { ".doc": ".docx", ".xls": ".xlsx", ".ppt": ".pptx", ".vsd": ".vsdx" } as Record<string, string>,
  quarantine: [".docm", ".xlsm", ".pptm", ".exe", ".dll", ".bat", ".cmd", ".ps1", ".sh", ".js", ".vbs"],
  maxBytes: 20 * 1024 * 1024,
  ext(name: string) { const i = name.lastIndexOf("."); return i < 0 ? "" : name.slice(i).toLowerCase(); },
  check(name: string, size: number): string | null {
    const e = UPLOAD.ext(name);
    if (UPLOAD.convert[e]) return `Older format: save it as ${UPLOAD.convert[e]} first.`;
    if (UPLOAD.quarantine.includes(e)) return "Can carry macros or code: not accepted.";
    if (!UPLOAD.supported.includes(e)) return `${e || "This type"} is not a supported source type.`;
    if (size > UPLOAD.maxBytes) return "Larger than the 20 MB upload limit: ask the assistant to register it from disk.";
    if (size === 0) return "The file is empty.";
    return null;
  },
  sniff(ext: string, head: Uint8Array): string | null {
    const starts = (...b: number[]) => b.every((x, i) => head[i] === x);
    if (ext === ".pdf" && !starts(0x25, 0x50, 0x44, 0x46)) return "does not look like a PDF";
    if ([".docx", ".xlsx", ".pptx", ".vsdx"].includes(ext) && !starts(0x50, 0x4b, 0x03, 0x04)) return `does not look like a ${ext} file`;
    if (ext === ".png" && !starts(0x89, 0x50, 0x4e, 0x47)) return "does not look like a PNG image";
    if ((ext === ".jpg" || ext === ".jpeg") && !starts(0xff, 0xd8)) return "does not look like a JPEG image";
    return null;
  },
};
