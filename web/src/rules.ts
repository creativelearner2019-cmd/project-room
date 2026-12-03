import { viewErrors } from "./validation";
import VIEW_SCHEMA from "../../plugin/server/scd_studio/schemas/view.schema.json";
import { Model } from "./model";




// Deterministic rules shared by every screen. The Python server enforces the same rules;
// in an AI host the server's answer is authoritative, these only drive previews and hints.

// Room data types are generated from the JSON Schemas (src/generated/contracts.ts); the screens use these names.
import type { AuditEntry, Edge, Finding as FindingT, Interpretation, Manifest as ManifestT, Node, Person as PersonT, Progress as ProgressT, Room as RoomT,
  Section, Source as SourceT, Step, Task as TaskT, ViewSpec as ViewSpecT } from "./generated/contracts";
export type Ev = Section; export type Source = SourceT; export type GNode = Node; export type GEdge = Edge; export type Finding = FindingT;
export type IStep = Step; export type Interp = Interpretation; export type Progress = ProgressT; export type Manifest = ManifestT; export type Task = TaskT;
export type Person = PersonT; export type Audit = AuditEntry; export type ViewSpec = ViewSpecT; export type Room = RoomT;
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
  has(r: Room, role: string): boolean { return (r.user.roles as string[]).includes(role); },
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
    // separation of duties is off unless the room turns it on (policy.separateRelease): an approver may release
    const strict = !!(r as any).policy?.separateRelease;
    if (strict && !Rules.has(r, "release_authority")) why.push("You need the release-authority role.");
    if (!strict && !Rules.has(r, "release_authority") && !Rules.has(r, "approver")) why.push("You need the approver or release-authority role.");
    if (r.baseline.status !== "approved") why.push("Baseline is not approved.");
    if (r.handoff.validation !== "passed") why.push("Validation has not passed.");
    if (strict && r.baseline.approvedBy && r.baseline.approvedBy === r.user.name) why.push("Separation of duties: the baseline approver cannot release.");
    if (r.handoff.released) why.push("Bundle already released.");
    if ((r.reworks || []).some(w => w.status === "open")) why.push("A rework is open.");
    return why;
  },
  roomStatus(r: Room): Room["room"]["status"] {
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
  // a view spec against view.schema.json (Ajv), reported in the rules' own sentences
  validateView(v: any): string[] { return viewErrors(v, VIEW_SCHEMA); },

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
