declare const __SAMPLE_WS__: any;
import { App, PostMessageTransport } from "@modelcontextprotocol/ext-apps";
import { Model } from "./model";
import { CLOSED, NEEDS_RATIONALE, Rules, SETTLED, UPLOAD } from "./rules";
import type { Audit, GNode, Person, Progress, Result, Room, Task } from "./rules";
import { ITEM_STATUS } from "./ui";


// Connects the screens to their data.
// HostBackend: inside an MCP Apps host, through the official MCP Apps SDK; the host proxies
//   tools/call to the scd-studio Python server, which enforces every rule.
// DemoBackend: opened as a plain file (static dashboard preview). Same tool names, simulated
//   locally with the same rules, clearly labelled as demo.

export interface Backend { mode: "host" | "demo"; theme?: string; initialView?: any; initialParam?: string; onChange?: (r: Room) => void; load(): Promise<Room>; call(tool: string, args?: any): Promise<Result>; ask(text: string): Promise<void>; save?(name: string, blob: Blob): Promise<{ ok: boolean; message: string }> }

// HostBackend: inside an MCP Apps host, through the official MCP Apps SDK (@modelcontextprotocol/ext-apps).
// The SDK runs the ui/initialize handshake, proxies tools/call to the scd-studio server (which enforces every
// rule), sends ui/message, and reports size changes to the host itself (autoResize).
export class HostBackend implements Backend {
  mode: "host" = "host"; theme?: string; initialView?: any; initialParam?: string;
  private app = new App({ name: "scd-studio-ui", version: "0.3.14" }, {}, { autoResize: true });
  private first: Promise<Room>; private resolveFirst!: (r: Room) => void;
  constructor() {
    this.first = new Promise(res => (this.resolveFirst = res));
    // registered before connect(): the host may send the opening tool result right after the handshake
    this.app.addEventListener("toolresult", p => {
      const sc: any = p.structuredContent; if (sc?.view) this.initialView = sc.view; if (typeof sc?.param === "string" && sc.param) this.initialParam = sc.param;
      if (sc?.room) this.resolveFirst(sc.room); else if (sc?.schemaVersion) this.resolveFirst(sc);
    });
    this.app.addEventListener("hostcontextchanged", c => { if (c.theme) applyTheme(c.theme); });
  }
  async load(): Promise<Room> {
    await this.app.connect(new PostMessageTransport(window.parent, window.parent));
    this.theme = this.app.getHostContext()?.theme;
    const timeout = new Promise<null>(res => setTimeout(() => res(null), 1500));
    const got = await Promise.race([this.first, timeout]);
    return got || (await this.call("get_room")).room;
  }
  async call(tool: string, args: any = {}): Promise<Result> {
    const r = await this.app.callServerTool({ name: tool, arguments: args }, { timeout: 30000 });
    const sc = r.structuredContent; if (!sc) throw new Error((r.content?.[0] as any)?.text || "No result from server");
    return sc as unknown as Result;
  }
  async ask(text: string) { await this.app.sendMessage({ role: "user", content: [{ type: "text", text }] }); }
  /** Downloads are blocked inside the host's sandboxed frame: ask the host to download (ui/download-file); when the
   *  host cannot, save the file into the project folder's exports/ through the server. */
  async save(name: string, blob: Blob): Promise<{ ok: boolean; message: string }> {
    const mimeType = blob.type || "application/octet-stream";
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let b64 = ""; for (let i = 0; i < bytes.length; i += 0x8000) b64 += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    b64 = btoa(b64);
    const textual = mimeType.startsWith("text/") || mimeType === "application/json";
    if (this.app.getHostCapabilities()?.downloadFile) {
      try {
        const resource: any = { uri: `file:///${encodeURIComponent(name)}`, mimeType, ...(textual ? { text: await blob.text() } : { blob: b64 }) };
        const r = await this.app.downloadFile({ contents: [{ type: "resource", resource }] });
        if (!r.isError) return { ok: true, message: `Downloaded ${name}.` };
      } catch { /* fall through to saving on disk */ }
    }
    const res = await this.call("export_file", { name, content_b64: b64 });
    return { ok: res.ok, message: res.message };
  }
}

export class DemoBackend implements Backend {
  mode: "demo" = "demo"; private r: Room; private rooms = new Map<string, Room>();
  onChange?: (r: Room) => void; private timer: any = null;
  constructor(seed: Room) { this.r = Rules.normalize(JSON.parse(JSON.stringify(seed))); this.r.room.status = Rules.roomStatus(this.r); this.rooms.set(this.r.room.id, this.r); }
  private syncPortfolio() {
    const known = this.r.portfolio.filter(p => !this.rooms.has(p.id));
    const mine = [...this.rooms.values()].map(x => ({ id: x.room.id, name: x.room.name, status: Rules.roomStatus(x), updated: x.room.updated.slice(0, 10), documents: x.sources.filter(s => !["superseded", "withdrawn"].includes(s.status)).length }));
    this.r.portfolio = [...mine, ...known].sort((a, b) => b.updated.localeCompare(a.updated));
  }
  async load() { return this.copy(); }
  private push() { this.r.room.status = Rules.roomStatus(this.r); this.syncPortfolio(); this.onChange?.(this.copy()); }
  // Demo stand-in for the assistant: walks a list of steps on a timer, reporting progress like report_progress does.
  // A step is a label, or a label with the sub-lines shown while it runs and once it is done; `summary` writes the card's line.
  private simulate(kind: Progress["kind"], label: string, steps: (string | { label: string; doing?: string; did?: string })[], each: () => void, end: () => void, ms = 900,
    summary?: (done: number, total: number) => string) {
    clearInterval(this.timer); let i = 0;
    const S = steps.map(x => typeof x === "string" ? { label: x } : x);
    const sub = (j: number, st: string) => (st === "active" ? S[j].doing : st === "done" ? S[j].did : undefined);
    const mark = (p: Progress) => { p.steps.forEach((x, j) => { const d = sub(j, x.state); if (d) x.detail = d; else delete x.detail; }); if (summary) p.detail = summary(p.done, p.total); };
    this.r.progress = { kind, label, done: 0, total: S.length, status: "running", steps: S.map((x, j) => ({ label: x.label, state: j ? "pending" : "active" })), started: this.now(), updated: this.now() };
    mark(this.r.progress);
    this.push();
    this.timer = setInterval(() => {
      const p = this.r.progress!; if (p.status !== "running") { clearInterval(this.timer); return; }
      each(); if (p.status !== "running") { clearInterval(this.timer); this.push(); return; }  // the step stopped the activity
      p.steps[i].state = "done"; i++; p.done = i; p.updated = this.now();
      if (i < S.length) p.steps[i].state = "active"; else { p.status = "done"; clearInterval(this.timer); end(); }
      mark(p); this.push();
    }, ms);
  }
  async ask(_text: string) { /* no host AI in demo mode */ }
  private copy(): Room { return JSON.parse(JSON.stringify(this.r)); }
  private now() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19); }
  private hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, "0"); }
  private audit(action: string, target: string, from: string, to: string, rationale?: string) {
    const r = this.r; const prev = r.audit.length ? r.audit[r.audit.length - 1].hash : "genesis";
    const e: Audit = { id: `AU-${r.audit.length + 1}`, t: this.now(), actor: r.user.name, role: r.user.roles.join("+"), action, target, from, to, rationale: rationale as string | null, hash: "" };  // undefined (not null) as always: JSON drops it
    e.hash = this.hash(prev + JSON.stringify({ ...e, hash: "" }));
    r.audit.push(e);
  }
  private log(text: string) { this.r.activity.unshift({ t: this.now(), text }); }
  private done(message: string): Result { this.r.room.status = Rules.roomStatus(this.r); this.r.room.updated = this.now(); this.syncPortfolio(); return { ok: true, message, room: this.copy() }; }
  private fail(message: string): Result { return { ok: false, message, room: this.copy() }; }
  // a material change invalidates approvals that depend on it
  private invalidate(what: string) {
    const r = this.r; let msg = "";
    if (r.plan.status === "approved") { r.plan.status = "needs_rereview"; msg += " Plan sent back for re-review."; }
    if (r.baseline.status === "approved") { r.baseline.status = "needs_rereview"; msg += " Baseline approval invalidated."; }
    if (msg) { this.log(`${what} changed after approval.${msg}`); this.audit("invalidate", "approvals", "approved", "needs_rereview", `Material change: ${what}`); }
  }
  async call(tool: string, a: any = {}): Promise<Result> {
    const r = this.r;
    switch (tool) {
      case "get_room": case "list_rooms": return this.done("Loaded.");
      case "create_room": {
        if (!a.name?.trim() || !a.purpose?.trim()) return this.fail("Give the project a name and a purpose.");
        if (!(a.scope || []).length) return this.fail("Choose at least one product in scope.");
        const id = "room-" + a.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        if (this.rooms.has(id)) return this.fail("A project with that name already exists.");
        const prev = this.r; const me = prev.user;
        const nr: Room = { schemaVersion: prev.schemaVersion, room: { id, name: a.name.trim(), owner: me.name, status: "capturing", updated: this.now(), scope: a.scope, purpose: a.purpose.trim() },
          user: me, people: prev.people, portfolio: prev.portfolio, sources: [], nodes: [], edges: [], findings: [],
          interpretations: [], progress: null,
          plan: { version: 1, status: "draft", approvedBy: null, approvedAt: null, goal: "", tasks: [] }, baseline: { status: "not_approved", version: null, approvedBy: null, approvedAt: null },
          handoff: { status: "draft", bundleId: null, checksum: null, validation: "not_run", released: false }, artifacts: [], activity: [], audit: [], views: [] };
        this.rooms.set(id, nr); this.r = nr; this.audit("create", id, "none", "capturing"); this.log(`Project created by ${me.name}.`);
        return this.done(`Created ${nr.room.name}. Add documents to start.`);
      }
      case "select_room": {
        const next = this.rooms.get(a.room_id); if (!next) return this.fail("The demo only holds the projects you open or create in this session.");
        next.user = this.r.user; next.portfolio = this.r.portfolio; this.r = next; return this.done(`Opened ${next.room.name}.`);
      }
      case "upload_source": {
        if (!(Rules.has(r, "reviewer") || Rules.has(r, "approver") || Rules.has(r, "technical_lead"))) return this.fail("You need a project role to add documents.");
        const name = String(a.filename || "").split(/[\\/]/).pop()!.trim(); const ext = UPLOAD.ext(name);
        let bytes: Uint8Array; try { bytes = Uint8Array.from(atob(a.content_base64), ch => ch.charCodeAt(0)); } catch { return this.fail(`${name}: the upload was corrupted. Try again.`); }
        const pre = UPLOAD.check(name, bytes.length); if (pre) return this.fail(`${name}: ${pre}`);
        const why = UPLOAD.sniff(ext, bytes.slice(0, 8)); if (why) return this.fail(`Quarantined: ${name} ${why}.`);
        let hx = 2166136261; for (let i = 0; i < bytes.length; i++) { hx ^= bytes[i]; hx = Math.imul(hx, 16777619); }
        const digest = "fnv:" + (hx >>> 0).toString(16);
        if (a.replaces && !r.sources.some(x => x.id === a.replaces && !["superseded", "withdrawn"].includes(x.status))) return this.fail(`${a.replaces} is not a current document.`);
        const title = a.replaces ? r.sources.find(x => x.id === a.replaces)!.title : name;
        const prev = r.sources.find(x => x.title === title && x.status !== "superseded");
        if (prev && prev.checksum === digest) return this.fail(`${name} is already registered at this version.`);
        const sid = `S${r.sources.length + 1}`; const version = prev ? `r${+prev.version.slice(1) + 1}` : "r1";
        if (prev) { prev.status = "superseded"; r.nodes.forEach(n => { if (n.ev.some(e => e.startsWith(prev.id + "#")) && SETTLED.includes(n.status)) n.status = "impacted"; }); }
        r.sources.push({ id: sid, title, type: ext.slice(1).toUpperCase(), origin: `Uploaded by ${r.user.name}`, version, received: this.now().slice(0, 10), checksum: digest,
          classification: a.classification || "Internal", status: "registered", sections: [], path: `sources/${name}`, bytes: bytes.length });
        this.audit("register", sid, "none", "registered", `${title} ${version}`); this.log(`Captured ${title} (${version}).`);
        if (prev) this.invalidate(`Source ${name}`);
        const res = { ...this.done(`Registered ${name} as ${sid}.`), sourceId: sid } as Result;
        setTimeout(() => { const pend = this.r.sources.filter(x => x.status === "registered"); if (!pend.length || this.r.progress?.status === "running") return;
          this.simulate("validating", "Validating documents", pend.map(x => ({ label: x.title, doing: "Checking required fields, formats, and discrepancies", did: "Reviewed" })), () => {}, () => this.log("Demo mode: extraction needs an AI host; documents stay registered."), 1100,
          (d, n) => `${d} of ${n} document${n === 1 ? "" : "s"} reviewed. Checking fields, formats, and discrepancies.`); }, 50);
        return res;
      }
      case "set_actor": {
        const p = r.people.find(x => x.id === a.user_id); if (!p) return this.fail("Unknown person.");
        r.user = { ...p, initials: p.name.split(" ").map(x => x[0]).join("") }; return this.done(`Acting as ${p.name}.`);
      }
      case "answer_question": {
        const f = r.findings.find(x => x.id === a.finding_id); if (!f) return this.fail("Unknown finding.");
        if (!Rules.has(r, "reviewer") && !Rules.has(r, "technical_lead")) return this.fail("You need the reviewer or technical-lead role.");
        if (!a.answer?.trim()) return this.fail("Write an answer first.");
        const from = f.status; f.status = "resolved"; f.answer = a.answer.trim();
        for (const id of f.affects) { const n = r.nodes.find(x => x.id === id); if (n && ["incomplete", "conflict"].includes(n.status)) { n.status = "proposed"; n.rationale = `Updated from answer to ${f.id}: ${f.answer}`; } }
        for (const it of r.interpretations) for (const fl of it.fields) if (fl.state === "warn" && this.fieldMatches(fl.key, f.id)) { fl.value = f.answer!; fl.state = "ok"; }
        this.audit("answer", f.id, from, "resolved", f.answer); this.log(`Answer recorded for ${f.id}. Affected items returned to review.`);
        this.invalidate(`Finding ${f.id}`);
        return this.done("Answer recorded. Affected items are back in the review queue.");
      }
      case "disposition_finding": {
        const f = r.findings.find(x => x.id === a.finding_id); if (!f) return this.fail("Unknown finding.");
        if (!a.rationale?.trim()) return this.fail("A rationale is required for this decision.");
        if (a.disposition === "accepted_risk" && !Rules.has(r, "approver")) return this.fail("Only an approver can accept a risk.");
        const from = f.status; f.status = a.disposition; f.rationale = a.rationale;
        this.audit(a.disposition, f.id, from, a.disposition, a.rationale); this.log(`${f.id} marked ${a.disposition.replace("_", " ")}.`);
        this.invalidate(`Finding ${f.id}`);
        return this.done(`${f.id} updated.`);
      }
      case "set_relationship": {
        if (!Rules.has(r, "reviewer") && !Rules.has(r, "approver")) return this.fail("You need the reviewer role.");
        const rel = String(a.relationship || "").trim(); const R2 = rel ? rel[0].toUpperCase() + rel.slice(1).toLowerCase() : "";
        if (!["Primary", "Auxiliary"].includes(R2)) return this.fail("relationship must be Primary or Auxiliary.");
        const types: Record<string, string> = Object.fromEntries(r.nodes.map(n => [n.id, n.type]));
        const e: any = r.edges.find((x: any) => x.from === a.product_id && x.to === a.cfs_id && (x.rel || Model.resolveRelation(x.type || "", types[x.from] || "", types[x.to] || "")[0]) === "realizes");
        if (!e) return this.fail(`${a.product_id} is not mapped to ${a.cfs_id}.`);
        const from = String(e.qualifier || "not stated");
        if ("qualifier" in e && from.toLowerCase() === R2.toLowerCase()) return this.fail(`Already ${R2}.`);
        e.qualifier = R2;
        const lab = (id: string) => r.nodes.find(n => n.id === id)?.label || id; const what = `${lab(a.product_id)} → ${lab(a.cfs_id)}`;
        this.audit("qualify", `${a.product_id}->${a.cfs_id}`, from, R2, a.rationale?.trim() || undefined); this.log(`${what}: ${R2}.`);
        if (e.status === "approved") this.invalidate(what);
        return this.done(`${what} is now ${R2}.`);
      }
      case "review_items": {
        const ids: string[] = a.item_ids || []; if (!ids.length) return this.fail("Select at least one item.");
        let ok = 0; const refused: string[] = [];
        for (const id of ids) { const res = await this.call("review_item", { item_id: id, decision: a.decision, rationale: a.rationale }); if (res.ok) ok++; else refused.push(`${id}: ${res.message}`); }
        const word: Record<string, string> = { approve: "approved", approve_conditions: "approved with conditions", reject: "rejected", rework: "returned for rework", not_applicable: "not applicable" };
        const msg = `${ok} item${ok === 1 ? "" : "s"} ${word[a.decision] || a.decision}.${refused.length ? ` Not changed: ${refused.slice(0, 5).join("; ")}${refused.length > 5 ? " …" : ""}` : ""}`;
        return ok ? this.done(msg) : this.fail(msg);
      }
      case "review_item": {
        const n = r.nodes.find(x => x.id === a.item_id); if (!n) return this.fail("Unknown item.");
        if (!Rules.has(r, "reviewer") && !Rules.has(r, "approver")) return this.fail("You need the reviewer role.");
        if (NEEDS_RATIONALE.includes(a.decision) && !a.rationale?.trim()) return this.fail("This decision needs a rationale.");
        const blocking = r.findings.filter(f => f.affects.includes(n.id) && !CLOSED.includes(f.status));
        if (["approve", "approve_conditions"].includes(a.decision) && blocking.length) return this.fail(`Resolve ${blocking.map(f => f.id).join(", ")} before approving this item.`);
        const map: Record<string, string> = { approve: "approved", approve_conditions: "approved_conditions", reject: "rejected", rework: "rework", not_applicable: "not_applicable" };
        const from = n.status;
        if (a.decision === "annotate") { this.audit("annotate", n.id, from, from, a.rationale); return this.done("Note added."); }
        n.status = map[a.decision] as GNode["status"]; if (a.decision === "approve_conditions") n.conditions = a.rationale;
        r.edges.filter(e => (e.from === n.id || e.to === n.id) && e.status !== "approved").forEach(e => {
          const o = r.nodes.find(x => x.id === (e.from === n.id ? e.to : e.from));
          if (o && SETTLED.includes(o.status) && SETTLED.includes(n.status)) e.status = n.status === "rejected" || o.status === "rejected" ? "rejected" : "approved";
        });
        this.audit(a.decision, n.id, from, n.status, a.rationale); this.log(`${n.label}: ${ITEM_STATUS[n.status][0].toLowerCase()}.`);
        if (from !== n.status && SETTLED.includes(from)) this.invalidate(n.label);
        return this.done(`${n.label} is now ${ITEM_STATUS[n.status][0].toLowerCase()}.`);
      }
      case "correct_interpretation": {
        if (!a.text?.trim()) return this.fail("Describe the correction first.");
        const it = r.interpretations.find(x => x.id === a.interp_id) || r.interpretations.find(x => x.status !== "confirmed"); if (!it) return this.fail("No interpretation to correct.");
        it.corrections.push({ t: this.now(), actor: r.user.name, text: a.text.trim(), version: it.version }); const from = it.status; it.status = "revision_requested";
        this.audit("correct", it.id, from, "revision_requested", a.text.trim()); this.log("Correction recorded. The interpretation agent will propose a revised interpretation.");
        // demo stand-in for the interpretation agent revising it
        this.simulate("validating", "Revising interpretation", ["Read the correction", "Re-check source context", "Propose revised flow"], () => {}, () => {
          it.history.push({ version: it.version, t: this.now(), headline: it.headline, steps: JSON.parse(JSON.stringify(it.steps)), fields: JSON.parse(JSON.stringify(it.fields)) });
          it.version += 1; it.status = "awaiting_confirmation"; it.revisionNote = `Revised from: “${a.text.trim()}”`;
          if (/parallel/i.test(a.text) && it.steps.length >= 3) {
            it.steps[1].deps = []; it.steps[2].deps = [it.steps[0].id, it.steps[1].id];
            const ws = it.fields.find(x => x.key === "Work sequence"); if (ws) ws.value = "Provision access and configure the router in parallel; activate when both finish.";
            it.headline = "Access provisioning and router configuration can run in parallel."; it.subline = "Activation waits for successful provisioning and router reachability.";
          } else it.subline = "Revised after your correction.";
          const ro = it.fields.find(x => x.key === "Router ownership"); if (ro && /customer/i.test(a.text)) { ro.value = "Skip configuration for customer-managed routers."; ro.state = "ok"; }
          this.audit("revise", it.id, "revision_requested", "awaiting_confirmation", it.revisionNote); this.log(`Interpretation agent revised ${it.id} to version ${it.version}.`);
        }, 700);
        return this.done("Correction recorded. The interpretation agent is revising it.");
      }
      case "confirm_interpretation": {
        const it = r.interpretations.find(x => x.id === a.interp_id) || r.interpretations.find(x => x.status !== "confirmed"); if (!it) return this.fail("No interpretation to confirm.");
        const why = Rules.interpretationGate(r); if (it.status === "revision_requested") why.push("A correction is waiting for the revised interpretation.");
        if (why.length) return this.fail(why.join(" "));
        it.status = "confirmed"; it.fields.forEach(f => (f.state = "ok")); it.steps.forEach(st => (st.state = st.state === "warn" ? "ok" : st.state));
        const left = r.interpretations.filter(x => x.status !== "confirmed").length;
        this.audit("confirm", it.id, "awaiting_confirmation", "confirmed");
        // as in the recording, confirming the interpretation is the review of the evidence behind it
        const n = left ? 0 : await this.approvePending("Approved with the confirmed interpretation.");
        const with_ = n ? ` ${n} evidence item${n === 1 ? "" : "s"} approved with it.` : "";
        this.log(`Interpretation ${it.id} confirmed.` + (left ? ` ${left} still to confirm.` : `${with_} The planning agent can prepare the resolution plan.`));
        return this.done("Interpretation confirmed." + (left ? ` ${left} more to confirm.` : with_));
      }
      case "update_roles": {
        if (!Rules.has(r, "approver")) return this.fail("Only an approver can change people and roles.");
        if (!a.rationale?.trim()) return this.fail("Say why the people or roles change.");
        const ps = a.people as Person[]; const roles = ["viewer", "reviewer", "approver", "release_authority", "technical_lead"];
        if (!ps?.length) return this.fail("The people list cannot be empty.");
        const ids = new Set<string>(), logins = new Set<string>();
        for (const p of ps) { if (!p.id?.trim() || !p.name?.trim()) return this.fail("Every person needs an id and a name."); if (ids.has(p.id)) return this.fail(`Person id ${p.id} is used twice.`); ids.add(p.id);
          const bad = p.roles.filter(x => !roles.includes(x)); if (bad.length) return this.fail(`Unknown role ${bad.join(", ")}.`);
          for (const l of (p as any).logins || []) { if (logins.has(l)) return this.fail(`Login ${l} belongs to two people.`); logins.add(l); } }
        if (!ps.some(p => p.roles.includes("approver"))) return this.fail("Keep at least one approver.");
        const before = r.people.find(p => p.id === r.user.id), after = ps.find(p => p.id === r.user.id);
        if (before && (!after || [...after.roles].sort().join() !== [...before.roles].sort().join())) return this.fail("You cannot change your own roles or logins; another approver must.");
        const rv: any = (r as any).roles || { version: 0 }; const version = rv.version + 1;
        r.people = ps.map(p => ({ ...p, roles: roles.filter(x => (p.roles as string[]).includes(x)) })) as Person[];
        (r as any).roles = { version, approvedBy: r.user.name, approvedAt: this.now(), digest: "sha256:" + Model.hash({ version, people: r.people }).slice(0, 24) };
        this.audit("roles", "people", rv.digest || "none", (r as any).roles.digest, a.rationale.trim()); this.log(`People and roles updated to version ${version} by ${r.user.name}.`);
        return this.done(`People and roles saved (version ${version}).`);
      }
      case "search_room": return this.fail("Demo mode searches in the browser.");
      case "sync_room": case "room_history": return this.fail("Demo mode: sharing through git needs the AI host.");
      case "update_room": {
        if (!Rules.has(r, "approver") && r.room.owner !== r.user.name) return this.fail("Only the project owner or an approver can edit project details.");
        if (a.jira_refs) { const bad = a.jira_refs.filter((j: string) => j.trim() && !/^[A-Z][A-Z0-9]+-\d+$/.test(j.trim())); if (bad.length) return this.fail(`Not a Jira key: ${bad.join(", ")} (expected e.g. SCD-104).`); }
        const ch: any = {}; for (const [k, v] of [["name", a.name], ["owner", a.owner], ["description", a.description], ["lifecycle", a.lifecycle], ["release", a.release], ["workspaceBaseline", a.workspace_baseline]]) if (v && String(v).trim()) ch[k as string] = String(v).trim();
        if (a.participants) ch.participants = a.participants.filter((x: string) => x.trim()); if (a.jira_refs) ch.jiraRefs = a.jira_refs.filter((x: string) => x.trim()).map((x: string) => x.trim());
        Object.assign(r.room, ch); this.audit("edit", r.room.id, "details", "details", Object.keys(ch).join(", ")); this.log("Project details updated.");
        return this.done("Project details saved.");
      }
      case "delete_room": {
        if (!Rules.has(r, "approver")) return this.fail("Only an approver can delete a project.");
        if ((a.confirm_name || "").trim() !== r.room.name) return this.fail("This screen shows a different project than the active one. Reopen the project room and try again.");
        const gone = r.room.name; this.rooms.delete(r.room.id); this.r.portfolio = this.r.portfolio.filter(p => p.id !== r.room.id);
        const next = [...this.rooms.values()][0]; if (!next) return this.fail("The demo needs at least one project.");
        next.user = r.user; next.portfolio = r.portfolio; this.r = next;
        return this.done(`Moved ${gone} to the trash folder. It can be restored from there.`);
      }
      case "withdraw_source": {
        const src = r.sources.find(x => x.id === a.source_id); if (!src) return this.fail("Unknown source.");
        if (!a.rationale?.trim()) return this.fail("Say why the document is withdrawn."); if (src.status === "withdrawn") return this.fail("Already withdrawn.");
        src.status = "withdrawn"; let hit = 0;
        r.nodes.forEach(n => { if (n.ev.length && n.ev.every(e => e.split("#")[0] === src.id) && !["rejected", "not_applicable"].includes(n.status)) { n.status = "impacted"; hit++; } });
        this.audit("withdraw", src.id, "extracted", "withdrawn", a.rationale); this.log(`Withdrew ${src.title}. ${hit} item(s) that relied only on it are impacted.`);
        if (hit) this.invalidate(`Source ${src.title}`);
        return this.done(`Withdrew ${src.title}; ${hit} item(s) need re-review.`);
      }
      case "start_plan": {
        const p = r.plan; if (!p.tasks.length) return this.fail("There is no plan to start.");
        if (p.run?.status === "running") return this.fail("The plan is already running.");
        if (p.status !== "approved") { const why = Rules.planGate(r); if (why.length) return this.fail(why.join(" ")); p.status = "approved"; p.approvedBy = r.user.name; p.approvedAt = this.now(); }
        else if (!Rules.has(r, "approver")) return this.fail("You need the approver role.");
        if (a.mode !== "step") {
          // Start after a stopped run picks up where it failed, and covers evidence still waiting for approval
          p.tasks.filter(t => t.status === "failed").forEach(t => { t.status = "not_started"; t.package = "pending"; this.audit("rework", t.id, "failed", "not_started", "Reopened by Start after the run stopped."); });
          if (Rules.interpsConfirmed(r)) { const n = await this.approvePending(`Approved with the Full Auto start of plan v${p.version}.`); if (n) this.log(`${n} evidence item${n === 1 ? "" : "s"} approved with the start.`); }
        }
        const pk: string[] = []; if (a.mode !== "step") p.tasks.forEach(t => { if (t.status !== "done" && t.package !== "approved") { this.freeze(t); pk.push(t.id); } });
        p.run = { mode: a.mode === "step" ? "step" : "full_auto", status: "running", startedBy: r.user.name, startedAt: this.now(), packages: pk };
        this.audit("start", `plan v${p.version}`, "approved", "running", `Explicit Start (${a.mode === "step" ? "step by step" : "Full Auto"})${pk.length ? `; input packages ${pk.join(", ")} approved` : ""}`);
        this.log(`Plan v${p.version} started (${a.mode === "step" ? "step by step" : "Full Auto"}) by ${r.user.name}.`);
        if (a.mode !== "step") this.autoRun();
        return this.done(`Plan v${p.version} started.`);
      }
      case "request_plan_change": {
        if (!a.text?.trim()) return this.fail("Describe the change first."); if (r.plan.run?.status === "running") return this.fail("The plan is running; wait for it to finish or fail.");
        (r.plan.changeRequests ||= []).push({ t: this.now(), actor: r.user.name, text: a.text.trim() });
        this.audit("request_change", `plan v${r.plan.version}`, r.plan.status, r.plan.status, a.text.trim()); this.log("Plan change requested. The planning agent proposes a new version.");
        return this.done("Change request recorded; the planning agent proposes a new plan version.");
      }
      case "regenerate_report": {
        const v = (r.report?.version || 0) + 1; r.report = { version: v, generatedAt: this.now(), by: r.user.name };
        this.audit("regenerate", "report", `v${v - 1}`, `v${v}`); this.log(`Report regenerated (version ${v}).`);
        return this.done(`Report regenerated (version ${v}).`);
      }
      case "approve_plan": {
        const why = Rules.planGate(r); if (why.length) return this.fail(why.join(" "));
        const from = r.plan.status; r.plan.status = "approved"; r.plan.approvedBy = r.user.name; r.plan.approvedAt = this.now();
        this.audit("approve", `plan v${r.plan.version}`, from, "approved"); this.log(`Approved plan v${r.plan.version}. Runs can now be created.`);
        return this.done(`Plan v${r.plan.version} approved.`);
      }
      case "approve_input_package": {
        const t = r.plan.tasks.find(x => x.id === a.task_id); if (!t) return this.fail("Unknown task.");
        if (!Rules.has(r, "approver") && !Rules.has(r, "reviewer")) return this.fail("You need the reviewer role.");
        const st = Rules.taskState(r, t); if (st.state !== "needs_package") return this.fail(st.why);
        this.freeze(t); this.audit("approve", `${t.id} input package`, "pending", "approved", `manifest ${t.manifest!.id} ${t.manifest!.digest}`); this.log(`Input package for ${t.id} approved.`);
        return this.done(`Input package for ${t.id} approved.`);
      }
      case "run_task": {
        const t = r.plan.tasks.find(x => x.id === a.task_id); if (!t) return this.fail("Unknown task.");
        const st = Rules.taskState(r, t); if (st.state !== "ready") return this.fail(st.why);
        t.output = `${t.id}-output.json (run ${r.audit.length + 1})`;
        const why = t.capability === "scd-spec-handoff" ? this.validateHandoff() : null;
        t.status = why ? "failed" : "output_review";
        if (why) { this.audit("fail", t.id, "ready", "failed", why); this.log(`${t.agent} failed ${t.title}. ${why}`); return this.done(`${t.title} failed: ${why}`); }
        this.log(`${t.agent} finished ${t.title}. Output waits for review.`); this.audit("run", t.id, "ready", "output_review");
        return this.done(`${t.title} finished. Review its output.`);
      }
      case "review_output": {
        const t = r.plan.tasks.find(x => x.id === a.task_id); if (!t || t.status !== "output_review") return this.fail("No output waiting for review.");
        if (a.decision === "reject" && !a.rationale?.trim()) return this.fail("Rejecting an output needs a rationale.");
        t.status = a.decision === "approve" ? "done" : "failed";
        if (t.status === "failed" && t.capability === "scd-spec-handoff") r.handoff.validation = "not_run";
        this.audit(a.decision === "approve" ? "approve" : "reject", `${t.id} output`, "output_review", t.status, a.rationale);
        this.log(t.status === "done" ? `${t.id} output approved for downstream use.` : `${t.id} output rejected; dependent tasks stay blocked.`);
        if (r.plan.run?.status === "running" && r.plan.tasks.every(x => x.status === "done")) { r.plan.run.status = "completed"; r.plan.run.finishedAt = this.now(); this.log(`Resolution plan v${r.plan.version} completed.`); }
        return this.done(t.status === "done" ? "Output approved." : "Output rejected and recorded as evidence.");
      }
      case "retry_task": {
        const t = r.plan.tasks.find(x => x.id === a.task_id); if (!t || t.status !== "failed") return this.fail("Only failed tasks can be retried.");
        t.status = "not_started"; t.package = "pending"; this.audit("rework", t.id, "failed", "not_started"); this.log(`${t.id} reopened for rework; a new input package is needed.`);
        return this.done("Task reopened for rework.");
      }
      case "approve_baseline": {
        const why = Rules.baselineGate(r); if (why.length) return this.fail(why.join(" "));
        r.baseline = { status: "approved", version: (r.baseline.version || 0) + 1, approvedBy: r.user.name, approvedAt: this.now() };
        { const spec = Rules.spec(r).spec; r.specHistory!.push({ version: r.baseline.version!, approvedBy: r.user.name, approvedAt: r.baseline.approvedAt!, fingerprint: "sha256:" + Model.hash(spec).slice(0, 16), spec }); }
        r.artifacts.forEach(x => { if (x.status === "Draft") x.status = "Approved"; if (x.name === "Validation report") x.status = "Passed"; });
        this.audit("approve", `baseline v${r.baseline.version}`, "not_approved", "approved"); this.log(`Requirement baseline v${r.baseline.version} approved.`);
        return this.done(`Baseline v${r.baseline.version} approved.`);
      }
      case "release_bundle": {
        const why = Rules.releaseGate(r); if (why.length) return this.fail(why.join(" "));
        const rep = Model.validateSpec(r, Rules.spec(r).spec);
        if (!rep.passed) return this.fail("spec.json no longer passes validation: " + Object.values(rep.checks).flatMap((c: any) => c.errors).slice(0, 3).join("; "));
        r.handoff.released = true; r.handoff.status = "released"; r.handoff.releasedBy = r.user.name; r.handoff.releasedAt = this.now();
        const a5 = r.artifacts.find(x => x.name === "COM workspace"); if (a5) a5.status = "Ready to generate";
        this.audit("release", r.handoff.bundleId || "bundle", "approved", "released"); this.log("Handoff bundle released to the cartridge generator.");
        return this.done("Bundle released to the cartridge generator.");
      }
      case "check_model": {
        const rep = Model.validateSpec(r, Rules.spec(r).spec); const onto = Model.checkModel(r); const b = onto.filter((v: any) => v.severity === "blocking");
        return { ...this.done(`${b.length} blocking and ${onto.length - b.length} warning ontology finding(s); handoff validation ${rep.passed ? "passes" : "fails"}.`), ontologyFindings: onto, validationReport: rep } as Result;
      }
      case "compare_versions": {
        let d: any;
        if (a.kind === "spec") {
          const get = (v: string) => v === "draft" ? Rules.spec(r).spec : r.specHistory!.find(x => `v${x.version}` === v)?.spec;
          const A = get(a.a), B = get(a.b); if (!A || !B) return this.fail(`Unknown spec version; available: ${["draft", ...r.specHistory!.map(x => `v${x.version}`)].join(", ")}.`);
          d = Model.diffSpec(A, B);
        } else if (a.kind === "source") {
          const A = r.sources.find(s => s.id === a.a), B = r.sources.find(s => s.id === a.b); if (!A || !B) return this.fail("Unknown source id.");
          d = Model.diffSections(A.sections, B.sections);
        } else return this.fail("kind must be spec or source.");
        const n = d.added.length + d.removed.length + d.changed.length;
        return { ok: true, message: n ? `${a.kind} ${a.a} → ${a.b}: ${d.added.length} added, ${d.removed.length} removed, ${d.changed.length} changed.` : `${a.kind} ${a.a} and ${a.b} are the same.`, room: this.copy(), diff: d } as any;
      }
      case "extract_sections": return this.fail("Demo mode: reading files needs the AI host; there the local parser extracts sections with page, slide or sheet anchors.");
      case "import_workspace": {
        if (a.path !== "sample") return this.fail("Demo mode can't read folders on your computer. Use the sample workspace, or open this in an AI host.");
        const prev = r.workspace; const inv = JSON.parse(JSON.stringify(__SAMPLE_WS__));
        r.workspace = { ...inv, importedAt: this.now(), importedBy: r.user.name };
        const title = "Design Studio workspace (sample)";
        if (!r.sources.some(s => s.title === title)) r.sources.push({ id: `S${r.sources.length + 1}`, title, type: "Design Studio workspace", origin: inv.path, version: "r1", received: this.now().slice(0, 10),
          checksum: inv.fingerprint, classification: "Internal", status: "extracted", path: inv.path,
          sections: inv.entities.map((e: any) => ({ loc: e.path, text: `${e.native} ${e.name}` + (e.displayName && e.displayName !== e.name ? ` (${e.displayName})` : "") + (e.domain ? `; domain ${e.domain}` : "") })) });
        this.audit("import", "workspace", prev ? prev.fingerprint : "none", inv.fingerprint, `${inv.counts.projects} projects, ${inv.counts.entities} entities`);
        this.log(`Imported the Design Studio workspace: ${inv.counts.projects} projects, ${inv.counts.entities} entities. New work is now an incremental update.`);
        return this.done(`Workspace imported: ${inv.counts.projects} projects, ${inv.counts.entities} entities. spec.json now records new, changed and untouched entities.`);
      }
      case "open_rework": {
        if (!Rules.has(r, "approver")) return this.fail("Only an approver can open a rework.");
        if (!a.reason?.trim()) return this.fail("Say what the rework must fix.");
        if (r.reworks!.some(w => w.status === "open")) return this.fail("A rework is already open.");
        if (r.baseline.status !== "approved") return this.fail("Rework starts from an approved baseline; use the normal review flow before that.");
        if (!a.task_ids?.length || a.task_ids.some((x: string) => !r.plan.tasks.some(t => t.id === x))) return this.fail(`Name the tasks to redo (${r.plan.tasks.map(t => t.id).join(", ")}).`);
        const scope = new Set<string>(a.task_ids); let changed = true;
        while (changed) { changed = false; for (const t of r.plan.tasks) if (!scope.has(t.id) && t.deps.some(d => scope.has(d))) { scope.add(t.id); changed = true; } }
        const id = `RW-${r.reworks!.length + 1}`;
        const snap = JSON.parse(JSON.stringify({ nodes: r.nodes, edges: r.edges, findings: r.findings, plan: r.plan, baseline: r.baseline, handoff: r.handoff, artifacts: r.artifacts, interpretations: r.interpretations }));
        this.copies.set(id, snap);
        r.reworks!.push({ id, status: "open", reason: a.reason.trim(), tasks: [...scope].sort(), openedBy: r.user.name, openedAt: this.now(), baselineVersion: r.baseline.version!,
          copy: `rework/${id}/baseline-copy.json`, copySha: "sha256:" + Model.hash(snap).slice(0, 16) });
        r.plan.tasks.forEach(t => { if (scope.has(t.id)) { t.status = "not_started"; t.package = "pending"; delete t.manifest; } });
        if (r.plan.tasks.some(t => scope.has(t.id) && t.capability === "scd-spec-handoff")) r.handoff.validation = "not_run";
        this.audit("open_rework", id, `baseline v${r.baseline.version}`, "rework", a.reason.trim());
        this.log(`Rework ${id} opened on a copy of baseline v${r.baseline.version}: tasks ${[...scope].sort().join(", ")} are redone. The approved baseline stays as it is until the rework is accepted.`);
        return this.done(`Rework ${id} opened for ${[...scope].sort().join(", ")}.`);
      }
      case "close_rework": {
        const w = r.reworks!.find(x => x.status === "open"); if (!w) return this.fail("No rework is open.");
        if (!Rules.has(r, "approver")) return this.fail("Only an approver can close a rework.");
        if (!["accept", "discard"].includes(a.decision)) return this.fail("decision must be accept or discard.");
        if (!a.rationale?.trim()) return this.fail("A rationale is required.");
        let msg: string;
        if (a.decision === "accept") {
          const undone = r.plan.tasks.filter(t => w.tasks.includes(t.id) && t.status !== "done").map(t => t.id);
          if (undone.length) return this.fail(`Finish and approve ${undone.join(", ")} before accepting the rework.`);
          Object.assign(w, { status: "accepted", closedBy: r.user.name, closedAt: this.now(), rationale: a.rationale.trim() });
          r.baseline.status = "needs_rereview"; r.handoff.released = false; r.handoff.status = "draft";
          msg = "Rework accepted. Approve the baseline again to publish a new spec version.";
        } else {
          Object.assign(r, JSON.parse(JSON.stringify(this.copies.get(w.id))));
          Object.assign(w, { status: "discarded", closedBy: r.user.name, closedAt: this.now(), rationale: a.rationale.trim() });
          msg = `Rework discarded; the room is back to baseline v${w.baselineVersion} exactly as approved.`;
        }
        this.audit(`${a.decision}_rework`, w.id, "rework", w.status, a.rationale.trim()); this.log(msg);
        return this.done(msg);
      }
      case "validate_view": { const e = Rules.validateView(a.spec); return e.length ? this.fail(e.join(" ")) : this.done("View spec is valid."); }
      case "save_view": {
        const e = Rules.validateView(a.spec); if (e.length) return this.fail(e.join(" "));
        r.views.push({ ...a.spec, id: `V${r.views.length + 1}`, savedBy: r.user.name }); this.log(`Saved view "${a.spec.title}".`);
        return this.done("View saved to the project room.");
      }
    }
    return this.fail(`Unknown tool ${tool}.`);
  }
  // Demo stand-in for the assistant running a Full Auto plan: next ready task, run, accept validated output.
  private autoRun() {
    const r = this.r; const steps = r.plan.tasks.filter(t => t.status !== "done");
    this.simulate("executing", `Running plan v${r.plan.version}`, steps.map(t => t.title), () => {
      const t = r.plan.tasks.find(x => Rules.taskState(r, x).state === "ready"); if (!t) return;
      t.output = `${t.id}-output.json`;
      const why = t.capability === "scd-spec-handoff" ? this.validateHandoff() : null;
      if (why) {
        t.status = "failed"; this.audit("fail", t.id, "running", "failed", why); this.log(`${t.agent} failed ${t.title}. ${why}`);
        const p = r.progress!; p.status = "failed"; p.steps[p.done].state = "failed"; p.detail = why;
        if (r.plan.run) Object.assign(r.plan.run, { status: "stopped", finishedAt: this.now(), reason: `${t.id} failed: ${why}` }); return;
      }
      t.status = "done";
      this.audit("output", t.id, "running", "done", "Accepted under the Full Auto start approval."); this.log(`${t.agent} finished ${t.title}.`);
    }, () => {
      const blocked = r.plan.tasks.filter(t => t.status !== "done");
      if (r.plan.run) { r.plan.run.status = blocked.length ? "stopped" : "completed"; r.plan.run.finishedAt = this.now(); if (blocked.length) r.plan.run.reason = Rules.taskState(r, blocked[0]).why; }
      this.log(blocked.length ? `Run stopped: ${Rules.taskState(r, blocked[0]).why}` : `Resolution plan v${r.plan.version} completed.`);
    }, 1100);
  }
  /** Approve every proposed or inferred item in one decision; conflicts, incomplete and rework items stay for a person. */
  private async approvePending(rationale: string): Promise<number> {
    let n = 0;
    for (const x of this.r.nodes.filter(x => x.status === "proposed" || x.status === "inferred"))
      if ((await this.call("review_item", { item_id: x.id, decision: "approve", rationale })).ok) n++;
    return n;
  }
  private copies = new Map<string, any>();
  private freeze(t: Task) {
    const r = this.r; const inputs = Model.manifestInputs(r, t); const n = (r.manifestLog ||= []).length + 1;
    const id = `MF-${r.room.id}-p${r.plan.version}-${t.id}-${n}`;
    t.manifest = { id, task: t.id, planVersion: r.plan.version, capability: t.capability, approvedBy: r.user.name, approvedAt: this.now(), digest: Model.manifestDigest(inputs), inputs };
    r.manifestLog!.push({ id, task: t.id, digest: t.manifest.digest, at: t.manifest.approvedAt }); t.package = "approved";
  }
  // The handoff task builds spec.json and validates it for real; returns why it failed, or null.
  private validateHandoff(): string | null {
    const r = this.r; const spec = Rules.spec(r).spec; const rep = Model.validateSpec(r, spec);
    r.handoff.report = { passed: rep.passed, specFingerprint: rep.specFingerprint, counts: rep.counts,
      checks: Object.fromEntries(Object.entries(rep.checks).map(([k, v]: [string, any]) => [k, { passed: v.passed, errors: v.errors.slice(0, 20), ...(v.warnings ? { warnings: v.warnings.slice(0, 20) } : {}) }])) };
    if (!rep.passed) { r.handoff.validation = "failed"; const errs = Object.values(rep.checks).flatMap((c: any) => c.errors); return `spec.json failed validation (${errs.length} problem(s)): ${errs.slice(0, 3).join("; ")}`; }
    r.handoff.validation = "passed"; r.handoff.bundleId = `bundle-${r.room.id}-v${(r.baseline.version || 0) + 1}`; r.handoff.checksum = rep.specFingerprint; return null;
  }
  private fieldMatches(key: string, fid: string) {
    return (fid === "FD-2" && key === "Activation prerequisite") || (fid === "FD-3" && key === "Router ownership") || (fid === "FD-4" && key === "Exception handling");
  }
}

export function applyTheme(t: string) { document.documentElement.dataset.theme = t === "light" ? "light" : "dark"; }
