import { h, s } from "./vdom";
import type { El } from "./vdom";
import { createRef } from "preact";
import { Model } from "./model";
import { CLOSED, MODEL_TYPES, REQ_TYPES, Rules } from "./rules";
import type { Finding, Room, Source } from "./rules";
import { askBox, btn, confirmInterpretations, fmt, header, headline, nextStepBanner, openQuestions, pill, plural, roomPill, sec, time } from "./ui";
import type { Ctx } from "./ui";
import { createProject, uploadDrawer } from "./screens-intake";
import { agentBusy, artifactFiles, deleteProject, docMenu, downloadBlob, emailEditor, progressPanel, withdrawDrawer, zip } from "./screens-extra";
import { interpretationCard } from "./screens-review";
import { diffTable, ontologyPanel } from "./screens-model2";

// Portfolio home (wireframe p1, p22) and Project room / Readiness & gaps (wireframe p2–p6, p13, p20).

// The wireframe's five groups for the status chart (p1).
export const GROUPS: [string, string[], string][] = [
  ["Needs specialist input", ["needs_review", "confirm_interpretation"], "#b15f0e"], ["Agent working", ["agent_reviewing", "agent_planning", "executing"], "#b4a6e0"],
  ["Capturing documents", ["capturing"], "#8fb4dc"], ["Complete", ["completed"], "#4cb3b4"], ["Awaiting execution", ["awaiting_approval", "awaiting_baseline"], "#e08c6a"],
];

export function screenHome(c: Ctx): El {
  const r = c.room;
  const pf = r.portfolio.map(p => (p.id === r.room.id ? { ...p, status: r.room.status, updated: r.room.updated.slice(0, 10) } : p));
  const cnt = (sts: string[]) => pf.filter(p => sts.includes(p.status)).length;
  const waiting = cnt(["needs_review", "confirm_interpretation", "awaiting_approval", "awaiting_baseline"]);
  const done = cnt(["completed"]);
  const parts = GROUPS.map(([l, sts, col]) => ({ l, n: cnt(sts), col }));
  const showAll = c.param === "all";
  const rows = [...pf].sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, showAll ? 99 : 5);
  const open = async (p: { id: string }) => { if (p.id === r.room.id) return c.go("room"); const res = await c.callRaw("select_room", { room_id: p.id }); if (res.ok) c.setRoom(res.room, "room"); else c.toast(res.message, true); };
  // the full list (p22) also has an Actions column: Delete project acts at once (the folder goes to the trash folder)
  const table = h("table", { class: "t" }, h("thead", {}, h("tr", {}, h("th", {}, "Project"), h("th", { class: showAll ? "" : "num" }, "Status"), showAll ? h("th", { class: "num" }, "Last activity") : null, showAll ? h("th", { class: "num" }, "Actions") : null)),
    h("tbody", {}, rows.map(p => h("tr", {}, h("td", {}, h("a", { onclick: () => open(p) }, p.name)),
      h("td", { class: showAll ? "" : "num" }, roomPill(p.status)), showAll ? h("td", { class: "num" }, fmt(p.updated)) : null,
      showAll ? h("td", { class: "num" }, h("button", { class: "iconb", "aria-label": `Delete ${p.name}`, title: "Delete project (moves it to the trash folder; it can be restored)", onclick: () => deleteProject(c, p.id, p.name) }, "🗑")) : null))));
  // pie: the wireframe's five groups; the largest share among the waiting projects names the chart
  const shown = parts.filter(g => g.n); const total = shown.reduce((a, b) => a + b.n, 0); let ang = -Math.PI / 2; const R = 80, cx = 100, cy = 100;
  const pie = s("svg", { viewBox: "0 0 200 200", width: 200, height: 200, role: "img", "aria-label": "Projects by status" },
    shown.map(p => { const a0 = ang, a1 = ang + (p.n / total) * Math.PI * 2; ang = a1; const big = a1 - a0 > Math.PI ? 1 : 0;
      const d = shown.length === 1 ? `M${cx - R} ${cy}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0` : `M${cx} ${cy}L${cx + R * Math.cos(a0)} ${cy + R * Math.sin(a0)}A${R} ${R} 0 ${big} 1 ${cx + R * Math.cos(a1)} ${cy + R * Math.sin(a1)}Z`;
      return s("path", { d, fill: p.col, stroke: "var(--bg-bottom)", "stroke-width": 1.5 }, s("title", {}, `${p.l}: ${p.n}`)); }));
  const phrase: [string[], string, string][] = [[["needs_review"], "awaiting your answers", "awaiting your answers"], [["confirm_interpretation"], "awaiting interpretation confirmation", "awaiting interpretation confirmation"],
    [["awaiting_approval", "awaiting_baseline"], "awaiting plan approval", "awaiting plan approval"], [["capturing"], "awaiting documents", "awaiting documents"], [["agent_reviewing", "agent_planning", "executing"], "being processed by the agent", "being processed by the agent"]];
  const subline = `${done} of ${pf.length} projects have completed cartridge preparation. ` + phrase.map(([sts, w]) => [cnt(sts), w] as [number, string]).filter(([n]) => n).map(([n, w]) => `${plural(n, "project")} ${w}`).join("; ") + ".";
  if (showAll) return h("div", {},
    h("div", { class: "title-row" }, h("h1", {}, "Projects"), h("button", { class: "iconb", style: "margin-left:auto", onclick: () => c.go("home"), "aria-label": "Back to the overview", title: "Back to the overview" }, "⤡")),
    h("div", { class: "meta" }, `${pf.length} projects`), askBox(c), c.inlineCard ?? null,
    h("div", { class: "card plist" }, h("div", { class: "sec-label" }, "Projects"), h("h3", { style: "font:400 19px var(--serif);margin:0 0 14px" }, `${pf.length} projects with saved review and execution status.`),
      h("div", { class: "by meta", style: "margin-bottom:10px" }, `Showing the ${rows.length} most recently updated projects.`), table),
    h("div", { class: "btns", style: "margin-top:24px" }, btn("New project", () => createProject(c))));
  // the recording: "5 of 9 projects complete. 3 need attention." and the projects as a short list (name, documents, status)
  const list = h("div", { class: "plist2" }, rows.map(p => h("div", { class: "prow" },
    h("div", { style: "flex:1;min-width:0" }, h("a", { onclick: () => open(p) }, p.name), h("small", {}, plural((p as any).documents ?? 0, "document"))), roomPill(p.status))));
  // while "Create your project" is open it takes the place of the overview
  const creating = !!c.inlineCard;
  return h("div", {},
    h("h1", {}, "SCD Developer Assistant"), h("div", { class: "meta" }, `Welcome, ${r.user.name}`), askBox(c), c.inlineCard ?? null,
    creating ? null : headline(`${done} of ${plural(pf.length, "project")} complete. ${waiting} need${waiting === 1 ? "s" : ""} attention.`, subline.replace(/^.*?\. /, "")),
    creating ? null : h("div", { class: "grid2" },
      sec("Projects", "Pick up where you left off.", "Your recent projects, document reviews, and completed resolutions.", list,
        h("div", { class: "btns" }, btn("View all projects", () => c.go("home", "all")), btn("New project", () => createProject(c)))),
      sec("Project status", "Open projects are waiting on specialist answers and source documents.", "Answer validation questions to unblock document review. Add source documents to start reviews that have not begun.",
        h("div", { style: "display:flex;justify-content:center;margin-top:14px" }, pie),
        h("div", { class: "legend", style: "justify-content:center" }, parts.map(p => h("span", {}, h("i", { style: `background:${p.col}` }), p.l))))));
}

/** The room's headline per state, as in the recording; the sub-line is the project description. */
export function roomHeadline(r: Room): [string, string] {
  const st = r.room.status; const open = Rules.openFindings(r).length;
  const desc = (r.room as any).description || r.room.purpose || "";
  const T: Record<string, string> = {
    capturing: "Turn documents into a reviewed, actionable outcome.",
    agent_reviewing: "Your agent is reviewing the uploaded documents.",
    needs_review: `${plural(open, "validation error")}. Answer the questions to continue.`,
    confirm_interpretation: open ? `${plural(open, "validation error")}. Answer the questions to continue.` : "Review the evidence before the agent plans execution.",
    agent_planning: "The agent is preparing the resolution plan.",
    awaiting_approval: `Resolution plan v${r.plan.version} is ready for your approval.`,
    executing: "The agent is executing your approved plan.",
    awaiting_baseline: "Documents resolved. Evidence and artifacts ready.",
    completed: "Documents resolved. Evidence and artifacts ready.",
  };
  return [T[st] || T.capturing, desc];
}

/** The interpretation card opens in the project room (wireframe p9) from "Review interpretations". */
export let showInterp = false;
export function openInterpretation(c: Ctx) { showInterp = true; evidenceSel = null; focus = "Evidence and interpretation"; focusFor = c.room.room.id + c.room.room.status; c.go("room"); }

// A section can be expanded to fill the page (⤢) and collapsed again (⤡), as in the recording.
export let focus: string | null = null; let autoFocused = ""; let focusFor = "";
export function setFocus(c: Ctx, label: string | null) { focus = label; focusFor = c.room.room.id + c.room.room.status; c.go("room"); }
// the evidence row whose detail card is open
export let evidenceSel: string | null = null;

/** A document's state for the Captured documents list. */
export function docState(r: Room, sr: Source): [string, string] {
  if (sr.status === "superseded") return ["Superseded", "outline"];
  if (sr.status === "withdrawn") return ["Withdrawn", "red"];
  if (sr.status === "registered") return ["Awaiting extraction", "teal"];
  const cited = r.nodes.some(n => n.ev.some(e => e.split("#")[0] === sr.id));
  if (!cited) return agentBusy(r) ? ["Reviewing", "teal"] : ["Read", "outline"];
  if (["awaiting_baseline", "completed"].includes(r.room.status)) return ["Processed", "green"];
  return ["Reviewed", "teal"];
}

export function screenRoom(c: Ctx): El {
  const r = c.room; const [t, sub] = roomHeadline(r); const st = r.room.status; const busy = agentBusy(r);
  const srcName = (id?: string) => r.sources.find(x => x.id === id)?.title;
  // an expanded section belongs to the state it was opened in; a new state shows the whole room again
  if (focus && focusFor !== r.room.id + st) focus = null;
  // entering "confirm the interpretation" opens the evidence view full width once, as the recording does
  if (st === "confirm_interpretation" && !Rules.openFindings(r).length && autoFocused !== r.room.id + st) { autoFocused = r.room.id + st; focus = "Evidence and interpretation"; focusFor = r.room.id + st; }
  if (st !== "confirm_interpretation" && autoFocused.endsWith("confirm_interpretation")) autoFocused = "";
  const live = r.sources.filter(x => !["superseded", "withdrawn"].includes(x.status));
  const openF = Rules.openFindings(r);
  // ---- the recording's sections ----
  const docs = h("div", { class: "secbox" }, sec("Captured documents", live.length ? `${plural(live.length, "document")} in this case` : "No documents captured yet.",
    "Source documents · PDF, Word, Excel, PowerPoint, Visio, draw.io, Markdown, HTML, CSV, JSON, YAML, images · up to 20 MB each",
    r.sources.length ? h("div", { class: "dlist" }, r.sources.map(sr => { const [l, cls] = docState(r, sr); const gone = ["superseded", "withdrawn"].includes(sr.status);
      return h("div", { class: `drow${gone ? " dim" : ""}` },
        h("div", { style: "flex:1;min-width:0" }, h("a", { title: `${sr.version} · ${sr.classification} · ${sr.checksum}`, onclick: () => sourceDrawer(c, sr) }, sr.title),
          h("small", {}, `${sr.type} · ${sr.version} · ${sr.classification}`)),
        h("span", { class: `pill ${cls}` }, l),
        h("button", { class: "iconb", "aria-label": `Remove ${sr.title}`, title: gone ? "Already withdrawn or superseded" : "Withdraw this document (needs a rationale)", disabled: gone || busy, onclick: () => withdrawDrawer(c, sr) }, "🗑"),
        h("button", { class: "dots", "aria-label": `Actions for ${sr.title}`, "aria-haspopup": "menu", onclick: (e: Event) => { e.stopPropagation(); docMenu(c, sr, e.currentTarget as HTMLElement); } }, "⋯")); }))
      : h("p", { style: "margin:0" }, "Add the documents you want the agent to review and resolve."),
    h("div", { class: "btns" }, btn("Add documents", () => uploadDrawer(c), "", busy)),
    busy ? h("p", { class: "note", style: "margin-top:6px" }, "Unavailable: Wait for the current agent activity to finish.") : null));
  const activity = sec("Agent activity", "Every decision stays visible", undefined,
    h("div", { class: "timeline" }, r.activity.slice(0, 4).map(a => h("div", { class: "ev" }, h("small", {}, time(a.t)), h("span", {}, a.text)))),
    h("div", { class: "btns" }, btn("View audit log", () => auditDrawer(c), "quiet"), ["awaiting_baseline", "completed"].includes(st) ? btn("Start a new case", () => createProject(c), "quiet") : null));
  // the recording's findings box: one bordered box that scrolls; each finding reads "Title · document", the rule, what was observed,
  // and its state; a finding that needs an answer opens the Project discussion at that question
  const findings = h("div", { class: "secbox scrollbox", role: "region", "aria-label": "Validation findings list", tabindex: 0 },
    sec("Validation findings", openF.length ? `${plural(openF.length, "error")} need${openF.length === 1 ? "s" : ""} a resolution` : `${plural(r.findings.length, "finding")} resolved`,
    "Required settings, ontology rules, conflicts and ownership are checked against the SCD ontology. These checks do not replace engineering review.",
    h("div", { class: "flist" }, r.findings.map(f => { const open = !CLOSED.includes(f.status); const ref = (f.ev || [])[0] || ""; const doc = srcName(ref.split("#")[0]);
      const body = [h("div", { style: "flex:1;min-width:0" }, h("b", {}, f.title + (doc ? ` · ${doc}` : "")), h("p", { class: "clamp" }, f.explanation),
          h("p", {}, f.answer ? `Answer: ${f.answer}` : f.rationale ? `Decision: ${f.rationale}` : `Observed: ${ref ? ref.split("#")[1] : "no source location"}`)),
        open ? h("span", { class: "pill needs" }, "Needs answer") : f.status === "resolved" ? h("span", { class: "pill green" }, "Answer confirmed") : pill(f.status)];
      // the button's name starts with "Answer FD-n" (hidden text) and includes everything it shows
      if (!open) return h("div", { class: "fitem" }, ...body);
      return h("div", { class: "fitem" }, h("button", { class: "fmain", title: `${f.id} · ${f.question}`, onclick: () => openQuestions(c, f.id) }, h("span", { class: "sr-only" }, `Answer ${f.id}: `), ...body)); })),
    openF.length ? h("div", { class: "btns" }, btn("Resolve findings", () => resolveFindings(c), "", false, "Decide several findings at once: suggested answer, accept risk, defer, not applicable or reject")) : null));
  const evidence = evidenceSection(c);
  const done = r.plan.tasks.length > 0 && r.plan.tasks.every(x => x.status === "done");
  const plan = sec("Resolution plan", done ? `Plan v${r.plan.version} executed successfully` : st === "executing" ? `Plan v${r.plan.version} is being executed` : st === "agent_planning" ? "The agent is preparing the plan" : `Plan v${r.plan.version} is ready for review`, undefined,
    h("p", { style: "margin:0" }, r.plan.tasks.length ? `${plural(r.plan.tasks.length, "task")} for the cartridge preparation package: ${(r.plan.goal || "the engineering handoff").replace(/\.$/, "")}. ${done ? "The approved changes were applied and checked. " : ""}Original source files are preserved.` : "The plan appears here once the agent proposes it."),
    r.plan.tasks.length ? h("div", { class: "btns" }, btn("Review resolution plan", () => c.go("plan"))) : null);
  const files = artifactFiles(r);
  const artifacts = sec("Generated artifacts", `${plural(r.artifacts.length, "artifact")} ready to download`, "Specification inputs, validation report, evidence and the approved plan.",
    artifactTable(c), h("div", { class: "btns" }, btn("View generated artifacts", () => c.go("handoff")),
      btn("Download complete package", () => { downloadBlob(`artifacts-${r.room.id}.zip`, zip(files)); c.toast(`Downloaded ${files.length} files as one zip.`); }), r.handoff.released ? btn("Notify", () => emailEditor(c), "quiet") : null));
  const S: Record<string, El> = { "Captured documents": docs, "Agent activity": activity, "Validation findings": findings, "Evidence and interpretation": evidence, "Resolution plan": plan, "Generated artifacts": artifacts };
  // ---- which sections each state shows (the recording) ----
  let order: string[];
  if (["awaiting_baseline", "completed"].includes(st) || r.handoff.released) order = ["Captured documents", "Resolution plan", "Generated artifacts", "Agent activity"];
  else if (["agent_planning", "awaiting_approval", "executing"].includes(st)) order = ["Captured documents", "Resolution plan", "Validation findings", "Agent activity"];
  else if (st === "confirm_interpretation") order = openF.length ? ["Captured documents", "Validation findings", "Evidence and interpretation", "Agent activity"] : ["Evidence and interpretation", "Captured documents", "Validation findings", "Agent activity"];
  else if (r.findings.length) order = ["Captured documents", "Validation findings", ...(r.interpretations.length ? ["Evidence and interpretation"] : []), "Agent activity"];
  else order = ["Captured documents", "Agent activity"];
  const wrap = (label: string) => h("div", { class: "secwrap" }, h("button", { class: "iconb secx", "aria-label": `Expand ${label}`, title: "Expand", onclick: () => setFocus(c, label) }, "⤢"), S[label]);
  // ---- one section expanded to the full page ----
  const interpCard = showInterp && r.interpretations.length ? h("div", { class: "inline-interp" }, interpretationCard(c, () => { showInterp = false; c.go("room"); })) : null;
  if (focus && S[focus]) return h("div", { class: "focusview" }, header(c), progressPanel(c), focus === "Evidence and interpretation" ? interpCard : null,
    h("div", { class: "secwrap focused" }, h("button", { class: "iconb secx", "aria-label": `Collapse ${focus}`, title: "Collapse", onclick: () => setFocus(c, null) }, "⤡"), S[focus]));
  focus = null;
  // ---- beyond the recording: readiness, approvals and the model rules, below the sections ----
  const pct = (x: number) => Math.round(x * 100);
  // nothing to measure is "not started", never 100%: a share of zero items is no progress
  const findingsDone = r.findings.length ? r.findings.filter(f => CLOSED.includes(f.status)).length / r.findings.length : null;
  const share = (types: string[]) => r.nodes.some(n => types.includes(n.type)) ? Rules.share(r, types) : null;
  const tasksDone = r.plan.tasks.length ? r.plan.tasks.filter(x => x.status === "done").length / r.plan.tasks.length : 0;
  const dims: [string, number | null, string][] = [
    ["Requirements", share(REQ_TYPES), "Requirements, decisions and assumptions reviewed"],
    ["Service & resource design", share(MODEL_TYPES), "Product, CFS, RFS, resources and flow reviewed"],
    ["Gaps & findings", findingsDone, "Findings resolved, accepted or dismissed with rationale"],
    ["Execution", r.plan.tasks.length ? tasksDone : null, "Task outputs approved"],
    ["Model completeness", (() => { const ms = r.nodes.filter(n => MODEL_TYPES.includes(n.type) && !["rejected", "not_applicable"].includes(n.status)); if (!ms.length) return null;
      const bad = new Set(Model.checkModel(r).filter((v: any) => v.severity === "blocking").map((v: any) => v.item)); return ms.filter(n => !bad.has(n.id)).length / ms.length; })(), "Items that satisfy every blocking ontology rule"],
    ["Validation", r.handoff.validation === "passed" ? 1 : 0, "spec.json schema, cross-reference and mandatory-field checks"],
  ];
  const approvals: [string, string][] = [
    ["Interpretations", Rules.interpsConfirmed(r) ? "approved" : "proposed"],
    [`Plan v${r.plan.version}`, r.plan.status === "approved" ? "approved" : r.plan.status === "needs_rereview" ? "impacted" : "proposed"],
    ["Requirement baseline", r.baseline.status === "approved" ? "approved" : r.baseline.status === "needs_rereview" ? "impacted" : "proposed"],
    ["Handoff release", r.handoff.released ? "approved" : "proposed"],
  ];
  const readiness = sec("Readiness", "Technical readiness and formal approval are tracked separately.", "Computed by the scd-project-room server from the room's current state.",
    h("table", { class: "t" }, h("tbody", {}, dims.map(([l, v, d]) => h("tr", {}, h("td", { style: "width:42%" }, h("b", {}, l), h("div", { class: "note" }, d)),
      h("td", {}, h("div", { class: "bar" }, h("i", { class: v === null ? "" : v >= 1 ? "good" : v < 0.5 ? "warn" : "", style: `width:${v === null ? 0 : pct(v)}%` })),
        h("span", { class: "note" }, v === null ? "Not started · nothing to review yet" : `${pct(v)}% complete`)))))));
  const formal = sec("Formal approvals", "Approval is recorded per decision, by an authorised person.", undefined,
    h("table", { class: "t" }, h("tbody", {}, approvals.map(([l, sx]) => h("tr", {}, h("td", {}, l), h("td", { class: "num" }, sx === "approved" ? pill("approved") : sx === "impacted" ? h("span", { class: "pill orange" }, "Needs re-review") : h("span", { class: "pill outline" }, "Not approved")))))));
  const prog = r.progress?.kind === "executing" && r.progress.status !== "running" ? null : progressPanel(c);
  return h("div", {}, header(c), prog, nextStepBanner(c),
    interpCard, headline(t, sub), h("div", { class: "grid2" }, order.map(wrap)),
    // beyond the recording, folded away so the room stays one screen long
    h("details", { class: "extras fold" }, h("summary", {}, "Readiness, formal approvals and model rules"),
      h("div", { class: "grid2" }, readiness, formal), r.nodes.length ? h("div", { style: "margin-top:28px" }, ontologyPanel(c)) : null));
}

/** Evidence and interpretation (the recording): what the agent will use, per answered finding and interpretation; a name opens its detail. */
function evidenceSection(c: Ctx): El {
  const r = c.room; const confirmed = Rules.interpsConfirmed(r);
  const srcOf = (refs: string[]) => r.sources.find(x => x.id === (refs[0] || "").split("#")[0])?.title || "—";
  const rows = [
    ...r.findings.filter(f => f.status === "resolved" && f.answer).map(f => ({ id: f.id, name: f.title, doc: srcOf(f.ev || []), state: confirmed ? "Confirmed" : "Proposed", f })),
    ...r.interpretations.map(it => ({ id: it.id, name: `Service flow · ${it.headline}`, doc: r.sources.find(x => x.id === it.source)?.title || it.source, state: it.status === "confirmed" ? "Confirmed" : "Proposed", f: null as Finding | null })),
  ];
  const sel = rows.find(x => x.id === evidenceSel);
  const open = (id: string) => { if (r.interpretations.some(x => x.id === id)) { showInterp = true; evidenceSel = null; } else { evidenceSel = id; showInterp = false; } focus = "Evidence and interpretation"; focusFor = r.room.id + r.room.status; c.go("room"); };
  const detail = sel && sel.f ? (() => { const f = sel.f!; const ref = (f.ev || [])[0] || ""; const { sec: e } = Rules.ev(r, ref);
    return h("section", { class: "inline-card evdetail", "aria-label": `${f.title} · ${sel.doc}` },
      h("header", {}, h("div", { style: "flex:1;min-width:0" }, h("div", { class: "meta" }, "Agent interpretation"), h("b", { class: "evt" }, `${f.title} · ${sel.doc}`)),
        h("button", { class: "x", "aria-label": "Close evidence details", title: "Close evidence details", onclick: () => { evidenceSel = null; c.go("room"); } }, "×")),
      h("div", { class: "body" }, h("div", { class: "grid2 tight" },
        h("div", {}, h("h4", {}, "Source evidence"), h("dl", {}, h("dt", {}, "Source reference"), h("dd", {}, ref || "—"), h("dt", {}, "Observed"), h("dd", {}, f.explanation)),
          e ? h("p", { class: "quote" }, `“${e.text.slice(0, 280)}${e.text.length > 280 ? "…" : ""}”`) : null),
        h("div", {}, h("h4", {}, "Proposed interpretation"), h("dl", {}, h("dt", {}, "Specialist answer"), h("dd", {}, f.answer || "—"), h("dt", {}, "Validation basis"), h("dd", {}, f.question || f.category)))),
        h("h4", {}, "Traceability"), h("p", { class: "trace" }, `${sel.doc} → ${f.title} → specialist answer: ${f.answer} → ${f.affects.length ? `${plural(f.affects.length, "affected item")}` : "plan input"}`),
        h("div", { class: "btns" }, btn("Correct interpretation", () => openQuestions(c, undefined, { correct: f })))));
  })() : null;
  return sec("Evidence and interpretation", "Review the evidence before the agent plans execution",
    "Select an evidence name to inspect the source, the agent's interpretation, and traceability. Confirm the interpretation from Priority actions when ready.",
    detail,
    rows.length ? h("table", { class: "t" }, h("thead", {}, h("tr", {}, h("th", {}, "Evidence"), h("th", {}, "Source document"), h("th", { class: "num" }, "Review state"))),
      h("tbody", {}, rows.map(x => h("tr", {}, h("td", {}, h("a", { onclick: () => open(x.id) }, x.name)), h("td", {}, x.doc),
        h("td", { class: "num" }, h("span", { class: `pill ${x.state === "Confirmed" ? "green" : "teal"}` }, x.state))))))
      : h("p", { class: "empty" }, "No evidence yet."),
    // the next step, said where the person is looking: confirm once no question is open
    !Rules.openFindings(r).length && r.interpretations.length && !confirmed
      ? h("div", { class: "nextstep" }, h("b", {}, "Next step: confirm the interpretation"),
          h("p", {}, "Every question is answered or decided. Check the evidence above, then confirm; confirming also approves the extracted items, and the agent prepares the resolution plan for your approval."),
          h("div", { class: "btns" }, btn("Confirm interpretation", () => confirmInterpretations(c), "solid"), btn("Review interpretations", () => openInterpretation(c))))
      : r.interpretations.length ? h("div", { class: "btns" }, btn("Review interpretations", () => openInterpretation(c)),
          confirmed && !r.plan.tasks.length ? h("span", { class: "note" }, "Confirmed. The agent is preparing the resolution plan.") : null,
          confirmed && r.plan.tasks.length ? btn("Open resolution plan", () => c.go("plan"), "solid") : null) : null);
}

/** Cartridge artifacts (wireframe p20, p26): artifact, status, summary and a download where there is something to download. */
export function artifactTable(c: Ctx): El {
  const r = c.room; const files = artifactFiles(r);
  const fileFor = (name: string) => /spec/i.test(name) ? files.find(f => f[0].includes("spec.json")) : /validation/i.test(name) ? files.find(f => f[0] === "validation-report.json") : /evidence/i.test(name) ? files.find(f => f[0] === "evidence-manifest.json") : /summary|report/i.test(name) ? files.find(f => f[0] === "report.md") : undefined;
  return h("table", { class: "t" }, h("thead", {}, h("tr", {}, h("th", {}, "Artifact"), h("th", {}, "Status"), h("th", {}, "Summary"), h("th", { class: "num" }, "Download"))),
    h("tbody", {}, r.artifacts.map(a => { const f = fileFor(a.name);
      return h("tr", {}, h("td", {}, a.name), h("td", {}, h("span", { class: `pill ${["Approved", "Passed", "Ready to generate", "Inputs ready", "Input review only"].includes(a.status) ? "teal" : a.status === "Draft" ? "amber" : ""}` }, a.status)), h("td", {}, a.summary),
        h("td", { class: "num" }, f ? h("button", { class: "iconb", "aria-label": `Download ${a.name}`, title: `Download ${f[0]}`, onclick: () => downloadBlob(f[0], new Blob([f[1]], { type: "text/plain" })) }, "⤓") : null)); })));
}

/** Resolve findings: one decision per open finding, all recorded at once. Answers use the suggested value; accept risk,
 *  defer, not applicable and reject need a rationale (a shared one, or the row's own). */
export function resolveFindings(c: Ctx) {
  const r = c.room; const open = Rules.openFindings(r); const approver = Rules.has(r, "approver");
  const CHOICES: [string, string][] = [["", "Leave open"], ["answer", "Use suggested answer"], ["accepted_risk", "Accept risk"], ["deferred", "Defer"], ["not_applicable", "Not applicable"], ["rejected", "Reject finding"]];
  const rows = open.map(f => ({ f, sel: createRef<HTMLSelectElement>(), why: createRef<HTMLInputElement>() }));
  const shared = createRef<HTMLTextAreaElement>(); const all = createRef<HTMLSelectElement>(); const err = createRef<HTMLDivElement>();
  const apply = async () => {
    const picked = rows.map(x => ({ ...x, d: x.sel.current!.value, w: x.why.current!.value.trim() || shared.current!.value.trim() })).filter(x => x.d);
    if (!picked.length) { err.current!.textContent = "Choose a decision for at least one finding."; return; }
    const missing = picked.filter(x => x.d !== "answer" && !x.w); if (missing.length) { err.current!.textContent = `A rationale is needed for ${missing.map(x => x.f.id).join(", ")}: write one for the row or a shared one.`; return; }
    let ok = 0; const failed: string[] = [];
    for (const x of picked) {
      const res: any = x.d === "answer" ? await c.callRaw("answer_question", { finding_id: x.f.id, answer: x.f.sample })
        : await c.callRaw("disposition_finding", { finding_id: x.f.id, disposition: x.d, rationale: x.w });
      if (res?.ok) { ok++; c.setRoom(res.room, c.screen, true); } else failed.push(`${x.f.id}: ${res?.message || "refused"}`);
    }
    if (failed.length) { err.current!.textContent = `Recorded ${ok}; not recorded: ${failed.join("; ")}`; return; }
    c.close(); c.toast(`Recorded ${plural(ok, "decision")}.`);
  };
  const setAll = () => { const v = all.current!.value; rows.forEach(x => { const o = Array.from(x.sel.current!.options).find(o => o.value === v && !o.disabled); if (o) x.sel.current!.value = v; }); };
  c.drawer("Resolve findings", h("div", {},
    h("p", { class: "note", style: "margin-top:0" }, "Choose a decision per finding and record them together. Accepted risks and deferrals stay visible in the readiness report and the handoff summary."),
    h("div", { class: "grid2 tight" }, h("label", { class: "field" }, h("span", {}, "Set every row to"), h("select", { ref: all, "aria-label": "Set every row to", onchange: setAll }, CHOICES.map(([v, l]) => h("option", { value: v, disabled: v === "accepted_risk" && !approver }, l))))),
    h("label", { class: "field" }, h("span", {}, "Shared rationale"), h("textarea", { ref: shared, rows: 2, "aria-label": "Shared rationale", placeholder: "Used for every decision without its own rationale" })),
    h("div", { class: "rlist" }, rows.map(x => h("div", { class: "rrow" },
      h("div", { style: "flex:1;min-width:0" }, h("b", {}, `${x.f.id} · ${x.f.title}`), h("small", {}, x.f.sample ? `Suggested answer: ${x.f.sample}` : "No suggested answer")),
      h("select", { ref: x.sel, "aria-label": `Decision for ${x.f.id}` }, CHOICES.map(([v, l]) => h("option", { value: v, disabled: (v === "answer" && !x.f.sample) || (v === "accepted_risk" && !approver) }, l))),
      h("input", { ref: x.why, "aria-label": `Rationale for ${x.f.id}`, placeholder: "Own rationale (optional)" })))),
    h("div", { ref: err, class: "why", role: "alert" })),
    h("div", { class: "btns" }, btn("Record decisions", apply, "solid"), btn("Cancel", () => c.close(), "quiet")));
}

export function dispositionDrawer(c: Ctx, f: Finding, preset?: string) {
  const sel = createRef<HTMLSelectElement>(), ta = createRef<HTMLTextAreaElement>();
  c.drawer(`Decide ${f.id}`, h("div", {}, h("div", { class: "bubble" }, h("b", {}, f.title), h("p", { style: "margin:6px 0 0" }, f.explanation)),
    h("label", { class: "field" }, h("span", {}, "Decision"), h("select", { ref: sel }, [["accepted_risk", "Accept risk (approver only)"], ["deferred", "Defer"], ["not_applicable", "Not applicable"], ["rejected", "Reject finding"]].map(([v, l]) => h("option", { value: v, selected: preset === v }, l)))),
    h("label", { class: "field" }, h("span", {}, "Rationale"), h("textarea", { ref: ta, rows: 4, placeholder: "Rationale (required)" })),
    h("p", { class: "note" }, "Accepting a risk or deferring keeps the finding visible in the readiness report and the handoff summary.")),
    h("div", { class: "btns" }, btn("Record decision", async () => { if (await c.act("disposition_finding", { finding_id: f.id, disposition: sel.current!.value, rationale: ta.current!.value })) c.close(); }, "solid")));
}

export function sourceDrawer(c: Ctx, sr: Source) {
  c.drawer(sr.title, h("div", {},
    h("table", { class: "t" }, h("tbody", {}, ([["Type", sr.type], ["Origin", sr.origin], ["Version", sr.version], ["Received", fmt(sr.received)], ["Checksum", sr.checksum], ["Classification", sr.classification]] as [string, string][]).map(([k, v]) => h("tr", {}, h("td", {}, k), h("td", {}, v))))),
    (() => { const prev = c.room.sources.filter(x => x.title === sr.title && x.id !== sr.id && x.status === "superseded").pop();
      return prev ? h("details", { class: "adjust" }, h("summary", {}, `Compare with the previous version (${prev.version})`), diffTable(c, Model.diffSections(prev.sections, sr.sections), "source")) : null; })(),
    h("div", { class: "sec-label", style: "margin-top:16px" }, "Sections used as evidence"),
    sr.sections.map(e => h("div", { class: "item" }, h("div", { class: "meta" }, e.loc), h("p", { style: "color:var(--text)" }, `“${e.text}”`),
      h("p", { class: "note" }, "Used by: " + c.room.nodes.filter(n => n.ev.includes(`${sr.id}#${e.loc}`)).map(n => n.label).join(", "))))));
}

export function auditDrawer(c: Ctx) {
  c.drawer("Audit log", h("div", {}, h("p", { class: "note" }, "Append-only. Each entry is hash-chained to the previous one."),
    [...c.room.audit].reverse().map(a => h("div", { class: "item" }, h("div", { class: "meta" }, `${fmt(a.t)} · ${a.actor} (${a.role})`), h("b", {}, `${a.action} · ${a.target}`),
      h("p", {}, `${a.from} → ${a.to}`), a.rationale ? h("p", {}, `“${a.rationale}”`) : null, h("p", { class: "note" }, `hash ${a.hash}`)))));
}
