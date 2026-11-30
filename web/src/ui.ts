import { h } from "./vdom";
import type { El, Kid as VKid } from "./vdom";
import { createRef } from "preact";
import { Model } from "./model";
import { Rules } from "./rules";
import type { Result, Room } from "./rules";
import type { Backend } from "./bridge";
import { newProjectDrawer, uploadDrawer } from "./screens-intake";
import { agentBusy, dismiss, editProjectDrawer, emailEditor, isDismissed, micButton, panelCollapsed, setPanelCollapsed, undismissAll } from "./screens-extra";
import { rolesBanner, syncFromHeader } from "./screens-team";
import { extractionWork, promptContinueRun, promptInterpretation, promptPlan, promptProposeItems, promptReadDocuments } from "./prompts";

// Small DOM helpers and the shared page chrome (header, Ask box, actions panel, drawers).


export const ROOM_STATUS: Record<string, [string, string]> = {
  capturing: ["Capturing documents", "teal"], agent_reviewing: ["Agent reviewing", "teal"], needs_review: ["Needs review", "orange"],
  confirm_interpretation: ["Confirm interpretation", "orange"], agent_planning: ["Agent preparing plan", "teal"], awaiting_approval: ["Awaiting approval", "orange"],
  executing: ["Executing", "teal"], awaiting_baseline: ["Awaiting baseline approval", "orange"], completed: ["Completed", "green"],
};
export const ITEM_STATUS: Record<string, [string, string, string]> = {
  approved: ["Approved", "green", "#8bd17c"], approved_conditions: ["Approved with conditions", "green", "#8bd17c"], proposed: ["Proposed", "teal", "#2b7f9e"],
  inferred: ["Inferred", "purple", "#9b8fd0"], conflict: ["Conflict", "red", "#d8392a"], incomplete: ["Incomplete", "amber", "#e1a03a"],
  impacted: ["Impacted", "orange", "#b15f0e"], rejected: ["Rejected", "", "#4b5b70"], not_applicable: ["Not applicable", "outline", "#4b5b70"], rework: ["Rework", "orange", "#b15f0e"],
  open: ["Open", "red", "#d8392a"], resolved: ["Resolved", "green", "#8bd17c"], accepted_risk: ["Accepted risk", "amber", "#e1a03a"], deferred: ["Deferred", "outline", "#4b5b70"],
};
export const TYPE_LABEL: Record<string, string> = {
  product_spec: "Product Spec", fulfillment_pattern: "Fulfillment pattern", cfs: "CFS", rfs: "RFS", resource_logical: "Logical resource", resource_physical: "Physical resource", network_entity: "Network entity",
  system: "System", requirement: "Requirement", decision: "Decision", assumption: "Assumption", fulfillment_step: "Fulfillment step", gap: "Gap", domain: "Domain", attribute: "Characteristic",
};
// every other ontology class gets its ontology label
for (const c of Model.ONTOLOGY.classes) if (!(c.id in TYPE_LABEL)) TYPE_LABEL[c.id] = c.label;
export function roomPill(st: string) { const [l, c] = ROOM_STATUS[st] || [st, ""]; return h("span", { class: `pill ${c}` }, l); }
export function pill(st: string) { const [l, c] = ITEM_STATUS[st] || [st.replace(/_/g, " "), ""]; return h("span", { class: `pill ${c}` }, l); }
export function color(st: string) { return (ITEM_STATUS[st] || ["", "", "#4b5b70"])[2]; }
export function fmt(t: string | null | undefined) {
  if (!t) return "—"; const d = new Date(t.length <= 10 ? t + "T00:00:00" : t);
  return isNaN(+d) ? t : d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", ...(t.length > 10 ? { hour: "numeric", minute: "2-digit" } : {}) });
}
export function time(t: string) { const d = new Date(t); return isNaN(+d) ? t : d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" }); }
export function plural(n: number, w: string, p?: string) { return `${n} ${n === 1 ? w : p || w + "s"}`; }

export interface Ctx {
  room: Room; be: Backend; screen: string; param?: string; dashboard: boolean;
  go(screen: string, param?: string): void; act(tool: string, args?: any): Promise<boolean>; toast(msg: string, err?: boolean): void;
  callRaw(tool: string, args?: any): Promise<Result>; setRoom(room: Room, screen?: string, keepOverlay?: boolean): void;
  drawer(title: string, body: VKid, footer?: VKid): void; sheet(title: string, sub: string, body: VKid, footer?: VKid): void; close(): void;
}

/** "Branch main · remote origin · 2 ahead, 0 behind", as Team sharing in Edit project shows it. */
function gitLine(g: any): string {
  return `Branch ${g.branch}${g.remote ? ` · remote ${g.remote}` : " · no remote"}${g.uncommitted ? " · uncommitted changes" : ""}${g.ahead != null ? ` · ${g.ahead} ahead, ${g.behind} behind` : ""}`;
}

export function header(c: Ctx, opts: { crumb?: string; title?: string; pill?: HTMLElement | null; meta?: string } = {}) {
  const r = c.room;
  return h("div", {},
    h("div", { class: "crumb" }, opts.crumb ?? "Projects"),
    h("div", { class: "title-row" }, h("h1", {}, opts.title ?? r.room.name), opts.pill === undefined ? roomPill(r.room.status) : opts.pill,
      c.screen === "room" ? h("span", { class: "edit" },
        // shown only in a host, for a room inside a git repository: share without opening Edit project
        c.be.mode === "host" && (r as any).git?.repo ? h("button", { class: "btn quiet", onclick: () => syncFromHeader(c, () => editProjectDrawer(c)),
          title: gitLine((r as any).git) }, "⟳ Sync with team") : null,
        h("button", { class: "btn quiet", onclick: () => editProjectDrawer(c), "aria-label": "Edit project" }, "✎ Edit project")) : null),
    h("div", { class: "meta" }, opts.meta ?? `Owner: ${r.room.owner} · Last updated: ${fmt(r.room.updated)}`),
    rolesBanner(c),
    askBox(c));
}

export function askBox(c: Ctx, placeholder = "Ask Oracle") {
  const ref = createRef<HTMLInputElement>();
  const send = async () => {
    const inp = ref.current!; const t = inp.value.trim(); if (!t) return;
    if (c.be.mode === "host") { await c.be.ask(`[${c.room.room.name} · ${c.screen}] ${t}`); c.toast("Sent to the assistant in your AI host."); }
    else c.toast("Demo mode: in an AI host this question goes to the host's assistant, with this screen as context.");
    inp.value = "";
  };
  const inp = h("input", { ref, placeholder, "aria-label": "Ask the assistant", onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter") send(); } });
  return h("div", { class: "ask" }, h("span", { class: "ring" }), inp,
    h("button", { class: "attachb", onclick: () => uploadDrawer(c), "aria-label": "Attach documents", title: agentBusy(c.room) ? "Wait until the agent finishes" : "Attach documents", disabled: agentBusy(c.room) }, "📎"),
    micButton(ref, c), h("button", { onclick: send, "aria-label": "Send" }, "↑"));
}

export function headline(title: string, sub?: string) { return h("div", { class: "headline" }, h("h2", {}, title), sub ? h("p", {}, sub) : null); }
export function sec(label: string, title: string, by?: string, ...kids: VKid[]) { return h("section", { class: "sec" }, h("div", { class: "sec-label" }, label), h("h3", {}, title), by ? h("div", { class: "by" }, by) : null, ...kids); }
export function btn(label: string, on: () => void, cls = "", disabled = false, title?: string) { return h("button", { class: `btn ${cls}`, onclick: on, disabled, title }, label); }
export function gated(label: string, why: string[], on: () => void, cls = "solid") {
  return h("div", {}, btn(label, on, cls, why.length > 0, why.join(" ")), why.length ? h("div", { class: "why" }, "Not available yet: " + why.join(" ")) : null);
}

// Priority actions derived from room state (wireframe: "Actions and communications").
export function actionsPanel(c: Ctx) {
  const r = c.room; const acts: El[] = []; let hidden = 0;
  const act = (kind: string, prio: string, title: string, text: string, label: string, on: () => void) => {
    if (isDismissed(r, title)) { hidden++; return; }
    acts.push(h("div", { class: "act" }, h("div", { class: "row" }, h("span", {}, kind), h("span", {}, h("span", { class: `pill ${prio === "High" ? "orange" : "teal"}` }, `${prio} Priority`),
      h("button", { class: "x", "aria-label": `Dismiss: ${title}`, title: "Dismiss", onclick: () => { dismiss(r, title); c.go(c.screen, c.param); } }, "×"))),
      h("b", {}, title), h("p", { title: text }, text), btn(label, on))); };
  // A step only the assistant can do: in an AI host the button sends it the request; in the static dashboard
  // there is no assistant, so the button is disabled and says so.
  const askAct = (kind: string, title: string, text: string, label: string, prompt: () => string) => {
    if (isDismissed(r, title)) { hidden++; return; }
    const host = c.be.mode === "host";
    acts.push(h("div", { class: "act" }, h("div", { class: "row" }, h("span", {}, kind), h("span", {}, h("span", { class: "pill orange" }, "High Priority"),
      h("button", { class: "x", "aria-label": `Dismiss: ${title}`, title: "Dismiss", onclick: () => { dismiss(r, title); c.go(c.screen, c.param); } }, "×"))),
      h("b", {}, title), h("p", { title: text }, text),
      btn(label, async () => { await c.be.ask(prompt()); c.toast("Sent to the assistant. It works in the chat and the room updates as it goes."); }, "", !host,
        host ? undefined : "The assistant does this step inside Claude; the static dashboard has no assistant.")));
  };
  const work = extractionWork(r);
  if (!r.sources.length) act("Documents", "High", "No documents captured", "Nothing can start until the project has source documents.", "Capture documents", () => uploadDrawer(c));
  if (work.unread.length) askAct("Documents", `${plural(work.unread.length, "document")} to read with vision`,
    `${work.unread.map(s => s.title).join(", ")}: no text the server could read (scans or images).`, "Ask the assistant to read them", () => promptReadDocuments(r));
  if (work.unproposed.length) askAct("Documents", `${plural(work.unproposed.length, "document")} awaiting extraction`,
    `${work.unproposed.map(s => s.title).join(", ")}: sections are read. The assistant extracts the requirements and model, finds the gaps and proposes the interpretation; the review queue, graph and views fill as it works.`, "Ask the assistant to extract and analyse", () => promptProposeItems(r));
  if (r.nodes.length && !r.interpretations.length && !work.unproposed.length)
    askAct("Interpretation", "No interpretation yet", "The assistant proposes the service flow and decisions from the items, for you to confirm.", "Ask the assistant to propose it", () => promptInterpretation(r));
  const qs = Rules.openFindings(r);
  if (qs.length) act("Specialist input required", "High", `${plural(qs.length, "question")} remain${qs.length === 1 ? "s" : ""} unanswered`, qs.map(f => f.title).join("; "), "Answer questions", () => openQuestions(c));
  else if (r.interpretations.length && !Rules.interpsConfirmed(r)) act("Interpretation confirmation required", "High", "Interpretations awaiting confirmation", "All questions are answered; the interpretation awaits confirmation.", "Review interpretations", () => c.go("review"));
  const queue = r.nodes.filter(n => ["proposed", "inferred", "conflict", "incomplete", "rework"].includes(n.status));
  if (queue.length) act("Review queue", qs.length ? "Low" : "High", `${plural(queue.length, "item")} to review`, "Proposed, inferred and incomplete items stay out of the spec until reviewed.", "Open review queue", () => c.go("review"));
  if (!r.plan.tasks.length && r.interpretations.length && Rules.interpsConfirmed(r) && !qs.length)
    askAct("Plan", "No execution plan yet", "The interpretation is confirmed; the assistant proposes the task plan for your approval.", "Ask the assistant to propose a plan", () => promptPlan(r));
  if (r.plan.run?.status === "running")
    askAct("Execution", "Plan run in progress", "The assistant takes the next ready task, does it and submits the output for review.", "Ask the assistant to continue", () => promptContinueRun(r));
  if (r.plan.status !== "approved" && r.plan.tasks.length && Rules.interpsConfirmed(r)) act("Your approval required", "High", `Execution plan v${r.plan.version} awaits approval`, "The cartridge preparation scope is ready. Execution awaits your approval.", "Review resolution plan", () => c.go("plan"));
  if (r.plan.status === "approved" && r.plan.run?.status !== "running" && r.plan.tasks.some(t => ["needs_package", "ready", "output_review"].includes(Rules.taskState(r, t).state)))
    act("Execution", "High", "Tasks need your input", "Approve input packages or task outputs to continue.", "Open plan board", () => c.go("plan"));
  if (!Rules.baselineGate(r).length) act("Your approval required", "High", "Requirement baseline ready", "All gates pass. Approve the baseline to finalise spec.json.", "Open handoff", () => c.go("handoff"));
  if (r.baseline.status === "approved" && !r.handoff.released) act("Release", "High", "Bundle ready for release", "A release authority other than the baseline approver releases it.", "Open handoff", () => c.go("handoff"));
  if (r.handoff.released) act("Cartridge preparation complete", "Low", "spec.json handoff released", "Source context, confirmed interpretations and the approved plan are in the bundle.", "View report", () => c.go("handoff"));
  if (panelCollapsed()) return h("aside", { class: "side collapsed" }, h("button", { class: "card expand", onclick: () => { setPanelCollapsed(false); c.go(c.screen, c.param); }, "aria-label": `Show actions (${acts.length})`, title: "Show actions and communications" },
    h("span", {}, "⇤"), acts.length ? h("span", { class: "badge" }, String(acts.length)) : null));
  return h("aside", { class: "side" }, h("div", { class: "card" },
    h("h4", {}, "Actions and communications", h("button", { class: "linkish", onclick: () => { setPanelCollapsed(true); c.go(c.screen, c.param); }, "aria-label": "Collapse panel", title: "Collapse panel" }, "⇥")),
    c.screen === "home" ? h("div", { class: "newp", role: "button", tabindex: 0, onclick: () => newProjectDrawer(c) },
      h("span", {}, "◎"), h("div", { style: "flex:1" }, h("b", {}, "New project"), h("small", {}, "Provide source context for OSM cartridge creation")), h("span", {}, "›")) : null,
    h("div", { class: "prio" }, `Priority actions (${acts.length})`), acts.length ? acts : h("p", { class: "empty" }, "Nothing needs you right now."),
    hidden ? h("button", { class: "linkish", style: "margin-top:8px", onclick: () => { undismissAll(r); c.go(c.screen, c.param); } }, `Show ${plural(hidden, "dismissed action")}`) : null,
    r.handoff.released ? h("div", {}, h("div", { class: "prio", style: "margin-top:16px" }, "Communications"),
      h("div", { class: "item", style: "border:0" }, h("b", {}, "Email · COM generation inputs ready"), h("p", {}, `${r.room.name}: the handoff bundle and report are available.`), btn("Write email", () => emailEditor(c), "quiet"))) : null));
}

export function openQuestions(c: Ctx, onlyId?: string) {
  const r = c.room; const qs = Rules.openFindings(r).filter(f => !onlyId || f.id === onlyId);
  let current = qs[0];
  const ref = createRef<HTMLTextAreaElement>();
  const body = h("div", {}, !qs.length ? h("p", { class: "empty" }, "No open questions.") : null, qs.map(f => [
    h("div", { class: "bubble" }, h("div", { class: "meta" }, `${f.id} · ${f.category} · owner ${f.owner}`), h("p", { style: "margin:6px 0 0" }, f.explanation), h("p", { style: "margin:8px 0 0;font-weight:600" }, f.question)),
    h("button", { class: "suggest", onclick: () => { current = f; ref.current!.value = f.sample; ref.current!.focus(); } }, h("b", {}, "› Use sample answer"), h("span", {}, f.sample)),
    h("button", { class: "suggest", onclick: () => { current = f; ref.current!.placeholder = `Answer ${f.id}`; ref.current!.focus(); } }, h("b", {}, `› Answer ${f.id} myself`))]));
  const send = async () => { if (current && (await c.act("answer_question", { finding_id: current.id, answer: ref.current!.value }))) { c.close(); if (Rules.openFindings(c.room).length) openQuestions(c); } };
  const foot = h("div", {}, h("div", { class: "compose" }, h("textarea", { ref, rows: 3, placeholder: "Describe your answer", "aria-label": "Answer" }), btn("Send", send, "solid")), h("div", { class: "note" }, "Answers are saved as human rationale, with your name and the time, in the room's audit log."));
  c.drawer("Answer Validation Questions", body, foot);
}

export function download(name: string, text: string) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "application/json" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function evidenceBlock(r: Room, refs: string[]) {
  if (!refs.length) return h("p", { class: "empty" }, "No source evidence. Needs documented human rationale.");
  return h("div", {}, refs.map(ref => { const { src, sec: e } = Rules.ev(r, ref);
    return h("div", { class: "item" }, h("div", { class: "meta" }, `${src?.title ?? ref} · ${e?.loc ?? ""} · ${src?.version ?? ""}`), h("p", { style: "color:var(--text)" }, e ? `“${e.text}”` : "Location not found")); }));
}
