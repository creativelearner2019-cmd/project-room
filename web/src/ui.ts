import { dispositionDrawer } from "./screens-room";
import { h } from "./vdom";
import type { El, Kid as VKid } from "./vdom";
import { createRef } from "preact";
import { Model } from "./model";
import { Rules } from "./rules";
import type { Finding, Result, Room } from "./rules";
import type { Backend } from "./bridge";
import { createProject, uploadDrawer } from "./screens-intake";
import { agentBusy, deleteProject, dismiss, editProjectDrawer, emailEditor, isDismissed, micButton, panelCollapsed, setPanelCollapsed, undismissAll } from "./screens-extra";
import { rolesBanner, syncFromHeader } from "./screens-team";
import { openInterpretation } from "./screens-room";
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
  /** a card in the page, under the Ask box (wireframe p3, p23); inlineCard is the open one, if any */
  inline(title: string, sub: string, body: VKid, footer?: VKid): void; readonly inlineCard?: El | null;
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
        h("button", { class: "iconb", onclick: () => editProjectDrawer(c), "aria-label": "Edit project", title: "Edit project" }, "✎"),
        Rules.has(r, "approver") ? h("button", { class: "iconb", onclick: () => deleteProject(c, r.room.id, r.room.name), "aria-label": "Delete project", title: "Delete project (moves it to the trash folder; it can be restored)" }, "🗑") : null) : null),
    h("div", { class: "meta" }, opts.meta ?? `Owner: ${r.room.owner} · Last updated: ${fmt(r.room.updated)}`),
    rolesBanner(c),
    askBox(c), c.inlineCard ?? null);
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

// ---------- steps only the assistant can do ----------
// The button sends the request (ui/message). Claude may send it at once, ask the person to allow it, or put it in
// the message box for them to send: the screen can't tell which, so it shows "waiting for the assistant" with a
// spinner until the assistant reports progress (or changes the room), and keeps polling meanwhile.
export const AWAIT_MS = 15 * 60 * 1000;
export let awaiting: { key: string; at: number; prompt: string; mark: string } | null = null;
export function clearAwaiting() { awaiting = null; }
const roomMark = (r: Room) => `${r.progress?.started ?? ""}|${r.nodes.length}|${r.interpretations.length}|${r.plan.version}`;
/** Polling keeps going while a request waits for the assistant; it stops once the assistant picks it up. */
export function awaitingAssistant(r: Room): boolean {
  if (!awaiting) return false;
  if (Date.now() - awaiting.at > AWAIT_MS || roomMark(r) !== awaiting.mark) { awaiting = null; return false; }
  return true;
}
export async function sendAsk(c: Ctx, key: string, prompt: string, sent = "Sent to the assistant. If Claude asks to allow it, or places it in your message box, allow it or press Enter.") {
  awaiting = { key, at: Date.now(), prompt, mark: roomMark(c.room) };
  c.go(c.screen, c.param);
  try { await c.be.ask(prompt); c.toast(sent); }
  catch (e: any) { awaiting = null; c.go(c.screen, c.param); c.toast(String(e?.message || e), true); }
}
export const EXTRACT_LABEL = "Ask the assistant to extract and analyse";
export interface AiStep { kind: string; title: string; text: string; label: string; prompt: () => string }
export function aiSteps(r: Room): AiStep[] {
  const out: AiStep[] = []; const work = extractionWork(r);
  if (work.unread.length) out.push({ kind: "Documents", title: `${plural(work.unread.length, "document")} to read with vision`,
    text: `${work.unread.map(s => s.title).join(", ")}: no text the server could read (scans or images).`, label: "Ask the assistant to read them", prompt: () => promptReadDocuments(r) });
  if (work.unproposed.length) out.push({ kind: "Documents", title: `${plural(work.unproposed.length, "document")} awaiting extraction`,
    text: `${work.unproposed.map(s => s.title).join(", ")}: sections are read. The assistant extracts the requirements and model, finds the gaps and proposes the interpretation; the review queue, graph and views fill as it works.`,
    label: EXTRACT_LABEL, prompt: () => promptProposeItems(r) });
  if (r.nodes.length && !r.interpretations.length && !work.unproposed.length)
    out.push({ kind: "Interpretation", title: "No interpretation yet", text: "The assistant proposes the service flow and decisions from the items, for you to confirm.", label: "Ask the assistant to propose it", prompt: () => promptInterpretation(r) });
  const qs = Rules.openFindings(r);
  if (!r.plan.tasks.length && r.interpretations.length && Rules.interpsConfirmed(r) && !qs.length)
    out.push({ kind: "Plan", title: "No execution plan yet", text: "The interpretation is confirmed; the assistant proposes the task plan for your approval.", label: "Ask the assistant to propose a plan", prompt: () => promptPlan(r) });
  if (r.plan.run?.status === "running")
    out.push({ kind: "Execution", title: "Plan run in progress", text: "The assistant takes the next ready task, does it and submits the output for review.", label: "Ask the assistant to continue", prompt: () => promptContinueRun(r) });
  return out;
}
/** The send button, or a spinner while the request waits for the assistant or the assistant works on it. */
function aiButton(c: Ctx, st: AiStep): El {
  const r = c.room; const host = c.be.mode === "host";
  if (agentBusy(r)) return h("div", { class: "waiting", role: "status" }, h("span", { class: "spin on", "aria-hidden": "true" }), h("span", {}, `The assistant is working: ${r.progress!.done} of ${r.progress!.total} steps`));
  if (awaitingAssistant(r) && awaiting!.key === st.label)
    return h("div", {}, h("div", { class: "waiting", role: "status" }, h("span", { class: "spin on", "aria-hidden": "true" }), h("span", {}, "Waiting for the assistant to start…")),
      h("p", { class: "hint" }, "If Claude asks to allow the request, allow it; if it is in your message box, press Enter."),
      h("button", { class: "linkish", onclick: () => sendAsk(c, st.label, st.prompt()) }, "Send again"));
  return btn(st.label, () => sendAsk(c, st.label, st.prompt()), "", !host, host ? undefined : "The assistant does this step inside Claude; the static dashboard has no assistant.");
}
/** The room screen's top banner: what the assistant should do next, so it is visible without the side panel. */
export function nextStepBanner(c: Ctx): El | null {
  if (agentBusy(c.room)) return null;  // the progress panel above it shows the run, with its spinner
  const steps = aiSteps(c.room).filter(st => !isDismissed(c.room, st.title)); if (!steps.length) return null;
  return h("section", { class: "nextstep card", "aria-label": "Next step" }, steps.map(st => h("div", { class: "ns" },
    h("div", { style: "flex:1;min-width:0" }, h("div", { class: "sec-label" }, `Next step · ${st.kind}`), h("b", {}, st.title), h("p", {}, st.text)),
    h("div", { class: "ns-act" }, aiButton(c, st)))));
}

// Priority actions derived from room state (wireframe: "Actions and communications").
export function actionsPanel(c: Ctx) {
  const r = c.room; const acts: El[] = []; let hidden = 0;
  const act = (kind: string, prio: string, title: string, text: string, label: string, on: () => void) => {
    if (isDismissed(r, title)) { hidden++; return; }
    acts.push(h("div", { class: "act" }, h("div", { class: "row" }, h("span", {}, kind), h("span", {}, h("span", { class: `pill ${prio === "High" ? "orange" : "teal"}` }, `${prio} Priority`),
      h("button", { class: "x", "aria-label": `Dismiss: ${title}`, title: "Dismiss", onclick: () => { dismiss(r, title); c.go(c.screen, c.param); } }, "×"))),
      h("b", {}, title), h("p", { title: text }, text), btn(label, on))); };
  // Steps only the assistant can do; on the room screen they are in the banner at the top instead.
  const askAct = (st: AiStep) => {
    if (isDismissed(r, st.title)) { hidden++; return; }
    acts.push(h("div", { class: "act" }, h("div", { class: "row" }, h("span", {}, st.kind), h("span", {}, h("span", { class: "pill orange" }, "High Priority"),
      h("button", { class: "x", "aria-label": `Dismiss: ${st.title}`, title: "Dismiss", onclick: () => { dismiss(r, st.title); c.go(c.screen, c.param); } }, "×"))),
      h("b", {}, st.title), h("p", { title: st.text }, st.text), aiButton(c, st)));
  };
  // the portfolio home lists the projects that wait on the person (wireframe p1, p22)
  if (c.screen === "home") {
    const pf = r.portfolio.map(p => (p.id === r.room.id ? { ...p, status: r.room.status } : p));
    const open = async (id: string) => { if (id === r.room.id) return c.go("room"); const res = await c.callRaw("select_room", { room_id: id }); if (res.ok) c.setRoom(res.room, "room"); else c.toast(res.message, true); };
    const per: Record<string, [string, string]> = { needs_review: ["Specialist input needed", "The agent has questions about source context for cartridge preparation."],
      confirm_interpretation: ["Interpretations ready", "All questions are answered; interpretations await confirmation."], awaiting_approval: ["Resolution plan ready", "The cartridge preparation plan awaits execution approval."] };
    // one per kind of wait, the most recently updated project first
    const firsts = Object.keys(per).map(k => [...pf].sort((a, b) => b.updated.localeCompare(a.updated)).find(p => p.status === k)).filter(Boolean) as typeof pf;
    firsts.forEach(p => act("Projects", "High", `${per[p.status][0]}: ${p.name}`, per[p.status][1], "Open project", () => open(p.id)));
  }
  // one primary action per state, worded as in the recording; the review queue and release steps follow when they apply
  if (c.screen !== "home") {
    const qs = Rules.openFindings(r);
    const confirmAll = () => confirmInterpretations(c);
    if (!r.sources.length) act("Documents", "Low", "Upload documents for the agent", "The agent starts reviewing as soon as the documents are captured.", "Capture documents", () => uploadDrawer(c));
    if (c.screen !== "room") aiSteps(r).forEach(askAct);
    if (qs.length) act("Specialist input required", "High", "The agent has questions about your documents", `Answer the questions in Project discussion, then review the evidence. ${plural(qs.length, "question")} open: ${qs.map(f => f.title).join("; ")}.`, "Answer questions", () => openQuestions(c));
    else if (r.interpretations.length && !Rules.interpsConfirmed(r)) act("Your next step", "Low", "Review evidence and interpretation", "Review the source evidence and proposed interpretation. Confirming also approves the extracted items; the agent then prepares the resolution plan.", "Confirm interpretation", confirmAll);
    if (r.plan.status !== "approved" && r.plan.tasks.length && Rules.interpsConfirmed(r)) act("Your approval required", "High", `Review execution plan v${r.plan.version}`, "The agent generated the plan. Open the execution screen to approve and start it.", "Execute plan", () => c.go("plan"));
    if (r.plan.status === "approved" && r.plan.run?.status !== "running" && r.plan.tasks.some(t => ["needs_package", "ready", "output_review"].includes(Rules.taskState(r, t).state)))
      act("Execution", "High", "Tasks need your input", "Approve input packages or task outputs to continue.", "Open resolution plan", () => c.go("plan"));
    if (r.plan.run?.status === "stopped" && r.plan.tasks.some(t => t.status === "failed"))
      act("Execution", "High", "The run stopped", `${r.plan.run.reason || "A task failed"}. Start again picks up from the failed task.`, "Open resolution plan", () => c.go("plan"));
    // proposed and inferred items are approved with the interpretation (as in the recording); only items that need a person's decision are listed
    const queue = r.nodes.filter(n => ["conflict", "incomplete", "rework"].includes(n.status));
    if (queue.length && !qs.length && (Rules.interpsConfirmed(r) || !r.interpretations.length)) act("Review queue", "Low", `${plural(queue.length, "item")} need a decision`, "Conflicting, incomplete and returned items stay out of the spec until someone decides.", "Open review queue", () => c.go("review"));
    if (!Rules.baselineGate(r).length) act("Your approval required", "High", "Requirement baseline ready", "All gates pass. Approve the baseline to finalise spec.json.", "View outcome", () => c.go("handoff"));
    if (r.baseline.status === "approved" && !r.handoff.released) act("Release", "High", "Bundle ready for release", "A release authority other than the baseline approver releases it.", "View outcome", () => c.go("handoff"));
    if (r.handoff.released || (r.plan.tasks.length && r.plan.tasks.every(t => t.status === "done")))
      act("Resolution complete", "Low", "Your outcome and artifacts are ready", "Review the execution result and download the resolution package.", "View outcome", () => c.go("handoff"));
  }
  // while the agent works the panel steps aside, as in the recording: nothing needs the person until it finishes
  if (c.screen !== "home" && agentBusy(r)) return null;
  if (panelCollapsed()) return h("aside", { class: "side collapsed" }, h("button", { class: "card expand", onclick: () => { setPanelCollapsed(false); c.go(c.screen, c.param); }, "aria-label": `Show actions (${acts.length})`, title: "Show actions and communications" },
    h("span", {}, "⇤"), acts.length ? h("span", { class: "badge" }, String(acts.length)) : null));
  return h("aside", { class: "side" }, h("div", { class: "card" },
    h("h4", {}, "Actions and communications", h("button", { class: "linkish", onclick: () => { setPanelCollapsed(true); c.go(c.screen, c.param); }, "aria-label": "Collapse panel", title: "Collapse panel" }, "⇥")),
    c.screen === "home" ? h("div", { class: "newp", role: "button", tabindex: 0, onclick: () => createProject(c), onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); createProject(c); } } },
      h("span", {}, "◎"), h("div", { style: "flex:1" }, h("b", {}, "New project"), h("small", {}, "Capture documents and start an agent review")), h("span", {}, "›")) : null,
    h("div", { class: "prio" }, `Priority actions (${acts.length})`), acts.length ? acts : h("p", { class: "empty" }, "Nothing needs you right now."),
    hidden ? h("button", { class: "linkish", style: "margin-top:8px", onclick: () => { undismissAll(r); c.go(c.screen, c.param); } }, `Show ${plural(hidden, "dismissed action")}`) : null,
    r.handoff.released && c.screen !== "home" ? h("div", {}, h("div", { class: "prio", style: "margin-top:22px" }, "Communications"),
      h("button", { class: "comm", onclick: () => emailEditor(c), "aria-label": "Write email: COM generation inputs ready" }, h("span", { class: "ic", "aria-hidden": "true" }, "✉"),
        h("span", {}, h("small", {}, "Email"), h("b", {}, "COM generation inputs ready"), h("span", {}, `${r.room.name}: the COM generation inputs and report are available.`)))) : null));
}

// Project discussion (the recording): the agent asks one question at a time in a chat beside the page. The answered
// questions stay in the transcript; "Use sample answer" fills the composer, "Answer remaining with samples" answers the rest.
// With `correct`, the same chat takes a correction to the interpretation of an answered finding.
/** Confirm every proposed interpretation; in Claude, then ask the assistant for the resolution plan. */
export async function confirmInterpretations(c: Ctx) {
  const r = c.room;
  for (const it of r.interpretations.filter(x => x.status !== "confirmed")) if (!(await c.act("confirm_interpretation", { interp_id: it.id }))) return;
  if (c.be.mode === "host" && !c.room.plan.tasks.length) await sendAsk(c, "Ask the assistant to propose a plan", promptPlan(c.room), "Interpretation confirmed. Asked the assistant to prepare the resolution plan.");
}

export function openQuestions(c: Ctx, onlyId?: string, opts: { correct?: Finding } = {}) {
  const r = c.room; const all = Rules.openFindings(r);
  const cur = opts.correct ? undefined : all.find(x => x.id === onlyId) || all[0];
  const answered = r.findings.filter(f => f.status === "resolved" && f.answer);
  const ref = createRef<HTMLTextAreaElement>();
  const bot = (...kids: VKid[]) => h("div", { class: "chat" }, h("span", { class: "av", "aria-hidden": "true" }, "◒"), h("div", { class: "bubble" }, ...kids));
  const mine = (text: string) => h("div", { class: "chat me" }, h("div", { class: "bubble mine" }, text));
  const transcript = answered.flatMap(f => [bot(h("p", {}, `${f.explanation} ${f.question}`)), mine(f.answer!),
    bot(h("p", {}, `Recorded the answer to ${f.id} (${f.title}) for the proposed plan. The original document is unchanged; execution still requires approval.`))]);
  const withSample = all.filter(x => x.sample);
  const answerRest = async () => {
    for (const f of withSample) if (!(await c.act("answer_question", { finding_id: f.id, answer: f.sample }))) break;
    c.close(); openQuestions(c);
  };
  const tail: VKid[] = opts.correct
    ? [bot(h("p", {}, `What should change in the interpretation of ${opts.correct.title}? The current answer is “${opts.correct.answer}”. Describe the correction; the agent revises the interpretation and asks you to confirm it again.`))]
    : cur ? [bot(h("div", { class: "meta" }, `Question ${all.indexOf(cur) + 1} of ${all.length} · ${cur.id} · ${cur.category} · owner ${cur.owner}`),
        h("p", { style: "margin:6px 0 0" }, cur.explanation), h("p", { style: "margin:8px 0 0;font-weight:600" }, cur.question),
        cur.sample ? h("p", { style: "margin:8px 0 0" }, `Proposed value: ${cur.sample}. Reply “confirm” to use it, or enter the verified value.`) : null),
      cur.sample ? h("button", { class: "suggest", onclick: () => { ref.current!.value = cur.sample!; ref.current!.focus(); } }, h("b", {}, "› Use sample answer"), h("span", {}, cur.sample)) : null,
      withSample.length > 1 ? h("button", { class: "suggest", onclick: answerRest }, h("b", {}, "› Answer remaining with samples"), h("span", {}, "Save the answers, then review evidence and interpretation.")) : null,
      h("div", { class: "btns" }, h("button", { class: "linkish", title: "Accept the risk, defer, mark not applicable or dismiss, with a rationale", onclick: () => { c.close(); dispositionDrawer(c, cur); } }, "Other decision…")),
      all.length > 1 ? h("div", { class: "btns" }, all.filter(x => x.id !== cur.id).map(x => h("button", { class: "linkish", onclick: () => openQuestions(c, x.id) }, `${x.id}: ${x.title}`))) : null]
    : [bot(h("p", {}, answered.length ? "All specialist questions are answered. Review the evidence and the proposed interpretation, then select Confirm interpretation. The agent prepares the resolution plan only after that confirmation." : "No open questions."))];
  const send = async () => {
    const v = ref.current!.value.trim();
    if (opts.correct) { if (await c.act("correct_interpretation", { text: `${opts.correct.id} ${opts.correct.title}: ${v}` })) c.close(); return; }
    if (!cur) return;
    const answer = /^confirm$/i.test(v) && cur.sample ? cur.sample : v;
    if (await c.act("answer_question", { finding_id: cur.id, answer })) { c.close(); openQuestions(c); }
  };
  const body = h("div", { class: "discussion" }, h("div", { class: "meta", style: "margin:-4px 0 14px" }, "SCD Developer Assistant · Specialist input"), ...transcript, ...tail);
  const foot = opts.correct || cur ? h("div", {}, h("div", { class: "compose" }, h("span", { class: "ring", "aria-hidden": "true" }),
      h("textarea", { ref, rows: 2, placeholder: opts.correct ? "Describe the correction" : "Use a sample answer or enter the verified value", "aria-label": "Answer",
        onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } } }), btn("Send", send, "quiet")),
    h("div", { class: "note" }, "Answers are saved with your name and the time in the room's audit log. No external specialist is contacted.")) : undefined;
  c.drawer("Project discussion", body, foot);
  setTimeout(() => { const b = document.querySelector(".drawer .body"); if (b) b.scrollTop = b.scrollHeight; }, 0);
}

export function download(name: string, text: string) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "application/json" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function evidenceBlock(r: Room, refs: string[]) {
  if (!refs.length) return h("p", { class: "empty" }, "No source evidence. Needs documented human rationale.");
  return h("div", {}, refs.map(ref => { const { src, sec: e } = Rules.ev(r, ref);
    return h("div", { class: "item" }, h("div", { class: "meta" }, `${src?.title ?? ref} · ${e?.loc ?? ""} · ${src?.version ?? ""}`), h("p", { style: "color:var(--text)" }, e ? `“${e.text}”` : "Location not found")); }));
}
