import { h, s } from "./vdom";
import type { El } from "./vdom";
import { createRef } from "preact";
import { Model } from "./model";
import { CLOSED, MODEL_TYPES, REQ_TYPES, Rules } from "./rules";
import type { Finding, Room, Source } from "./rules";
import { askBox, btn, fmt, header, headline, nextStepBanner, openQuestions, pill, plural, roomPill, sec, time } from "./ui";
import type { Ctx } from "./ui";
import { createProject, uploadDrawer } from "./screens-intake";
import { agentBusy, artifactFiles, deleteProject, docMenu, downloadBlob, emailEditor, progressPanel, zip } from "./screens-extra";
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
  const needs = cnt(["needs_review"]); const waitAll = pf.filter(p => p.status !== "completed").length;
  const chartTitle = needs >= Math.max(...parts.filter(g => g.l !== "Needs specialist input").map(g => g.n), 0) ? "Specialist answers accounts for the largest share of waiting projects."
    : `${[...parts].sort((a, b) => b.n - a.n)[0].l} accounts for the largest share of waiting projects.`;
  const phrase: [string[], string, string][] = [[["needs_review"], "awaiting your answers", "awaiting your answers"], [["confirm_interpretation"], "awaiting interpretation confirmation", "awaiting interpretation confirmation"],
    [["awaiting_approval", "awaiting_baseline"], "awaiting plan approval", "awaiting plan approval"], [["capturing"], "awaiting documents", "awaiting documents"], [["agent_reviewing", "agent_planning", "executing"], "being processed by the agent", "being processed by the agent"]];
  const subline = `${done} of ${pf.length} projects have completed cartridge preparation. ` + phrase.map(([sts, w]) => [cnt(sts), w] as [number, string]).filter(([n]) => n).map(([n, w]) => `${plural(n, "project")} ${w}`).join("; ") + ".";
  if (showAll) return h("div", {},
    h("div", { class: "title-row" }, h("h1", {}, "Projects"), h("button", { class: "iconb", style: "margin-left:auto", onclick: () => c.go("home"), "aria-label": "Back to the overview", title: "Back to the overview" }, "⤡")),
    h("div", { class: "meta" }, `${pf.length} projects`), askBox(c), c.inlineCard ?? null,
    h("div", { class: "card plist" }, h("div", { class: "sec-label" }, "Projects"), h("h3", { style: "font:400 19px var(--serif);margin:0 0 14px" }, `${pf.length} projects with saved review and execution status.`),
      h("div", { class: "by meta", style: "margin-bottom:10px" }, `Showing the ${rows.length} most recently updated projects.`), table),
    h("div", { class: "btns", style: "margin-top:24px" }, btn("New project", () => createProject(c))));
  return h("div", {},
    h("h1", {}, "SCD Developer Assistant"), h("div", { class: "meta" }, `Welcome, ${r.user.name}`), askBox(c), c.inlineCard ?? null,
    headline(`${waiting} projects are waiting on answers, interpretation confirmation, or plan approval.`, subline),
    h("div", { class: "grid2" },
      sec("Projects", `${pf.length} projects with saved review and execution status.`, "Showing the 5 most recently updated projects.", table,
        h("div", { class: "btns" }, btn("View all projects", () => c.go("home", "all")), btn("New project", () => createProject(c)))),
      sec("Project status", chartTitle, `${needs} of ${waitAll} waiting projects are awaiting specialist answers. Source questions are awaiting answers for the cartridge scope.`,
        h("div", { style: "display:flex;justify-content:center;margin-top:14px" }, pie),
        h("div", { class: "legend", style: "justify-content:center" }, parts.map(p => h("span", {}, h("i", { style: `background:${p.col}` }), p.l))))));
}

export function roomHeadline(r: Room): [string, string] {
  const st = r.room.status; const open = Rules.openFindings(r);
  const reviewed = r.sources.filter(x => r.nodes.some(n => n.ev.some(e => e.split("#")[0] === x.id))).length;
  if (st === "needs_review") return open.length === 1 ? [open[0].title.replace(/\.$/, "") + ".", "The agent is clarifying source details that inform the cartridge scope."]
    : [`${plural(open.length, "open question")} must be answered before the cartridge plan.`, "The agent is clarifying source details that inform the cartridge scope."];
  if (st === "confirm_interpretation") { const it = r.interpretations.find(x => x.status !== "confirmed");
    return [it?.headline || "Interpretations are ready for your confirmation.", "Confirmed interpretations retain their source references for the engineering handoff."]; }
  if (st === "agent_planning") return [`${plural(r.interpretations.filter(x => x.status === "confirmed").length, "confirmed interpretation")} ${r.interpretations.filter(x => x.status === "confirmed").length === 1 ? "is" : "are"} shaping the cartridge preparation plan.`, "Confirmed interpretations and source references define the preparation scope."];
  if (st === "awaiting_approval") return ["The OSM cartridge preparation plan is ready for approval.", `Plan v${r.plan.version} defines the approved input adjustments and preparation artifacts. Execution awaits approval.`];
  if (st === "executing") return ["The approved plan is being executed.", "Each task needs an approved input package, and every output is reviewed before downstream use."];
  if (st === "awaiting_baseline") return ["All tasks are complete. The requirement baseline needs approval.", "Technical readiness is not approval: an approver must confirm the complete baseline before spec.json is final."];
  if (st === "agent_reviewing") return [`${reviewed} of ${plural(r.sources.length, "source document")} ${reviewed === 1 ? "has" : "have"} been reviewed.`, "Captured inputs are being reviewed for missing or conflicting details."];
  if (st === "completed") return ["Reviewed inputs are ready for COM workspace generation.", "Source context, confirmed interpretations, and the approved plan are available. Workspace generation and the Design Studio build have not run."];
  return ["Your OSM cartridge project is awaiting source specifications.", "Requirements, design context, generation configuration, and referenced contracts inform the COM specification."];
}

/** The interpretation card opens in the project room (wireframe p9) from "Review interpretations". */
export let showInterp = false;
export function openInterpretation(c: Ctx) { showInterp = true; c.go("room"); }

export function screenRoom(c: Ctx): El {
  const r = c.room; const [t, sub] = roomHeadline(r); const st = r.room.status; const busy = agentBusy(r);
  const srcName = (id?: string) => r.sources.find(x => x.id === id)?.title;
  // ---- the wireframe's sections ----
  const docs = sec("Captured documents", r.sources.length ? `${plural(r.sources.length, "source document")} ${r.sources.length === 1 ? "is" : "are"} available for OSM cartridge preparation.` : "No source documents have been added.", "Source intake agent · Capture and review",
    r.sources.length ? h("table", { class: "t" }, h("thead", {}, h("tr", {}, h("th", {}, "Document"), h("th", { class: "num" }, "Actions"))),
      h("tbody", {}, r.sources.map(sr => h("tr", { class: ["superseded", "withdrawn"].includes(sr.status) ? "dim" : "" },
        h("td", {}, h("a", { title: `${sr.version} · ${sr.classification} · ${sr.checksum}`, onclick: () => sourceDrawer(c, sr) }, sr.title),
          sr.status === "registered" ? h("span", { class: "pill teal", style: "margin-left:8px" }, "Awaiting extraction") : sr.status === "superseded" ? h("span", { class: "pill outline", style: "margin-left:8px" }, "Superseded") : sr.status === "withdrawn" ? h("span", { class: "pill red", style: "margin-left:8px" }, "Withdrawn") : null),
        h("td", { class: "num" }, h("button", { class: "dots", "aria-label": `Actions for ${sr.title}`, "aria-haspopup": "menu", onclick: (e: Event) => { e.stopPropagation(); docMenu(c, sr, e.currentTarget as HTMLElement); } }, "⋯"))))))
      : h("p", { style: "margin:0" }, "The project has no captured source records yet."),
    h("div", { class: "btns" }, btn("Add documents", () => uploadDrawer(c), "", busy)),
    busy ? h("p", { class: "note", style: "margin-top:6px" }, "Unavailable: Wait for the current agent activity to finish.") : null);
  const activity = sec("Agent activity", `The latest activity records the project state at ${time(r.activity[0]?.t ?? r.room.updated).replace(/:\d\d /, " ")}.`, undefined,
    h("div", { class: "timeline" }, r.activity.slice(0, 8).map(a => h("div", { class: "ev" }, h("small", {}, time(a.t)), h("span", {}, a.text)))),
    h("div", { class: "btns" }, btn("View audit log", () => auditDrawer(c), "quiet")));
  const findings = sec("Validation findings", `${plural(r.findings.length, "finding")} across ${plural(new Set(r.findings.flatMap(f => (f.ev || []).map(e => e.split("#")[0]))).size || r.sources.length, "source document")}`,
    "Source review agent · Architecture and service requirements are compared for sequencing, activation prerequisites, and ownership exceptions.",
    h("div", { class: "flist scroll", role: "region", "aria-label": "Validation findings list", tabindex: 0 }, r.findings.map(f => { const open = !CLOSED.includes(f.status); const doc = srcName((f.ev || [])[0]?.split("#")[0]);
      return h("div", { class: "fitem" },
        h("div", { style: "flex:1;min-width:0" }, h("b", {}, f.title + (doc ? ` · ${doc}` : "")), h("p", {}, f.explanation),
          f.answer ? h("p", {}, "Answer: " + f.answer) : f.rationale ? h("p", {}, "Rationale: " + f.rationale) : null,
          open ? h("div", { class: "links" }, h("button", { class: "linkish", onclick: () => openQuestions(c, f.id) }, `Answer ${f.id}`), h("button", { class: "linkish", onclick: () => dispositionDrawer(c, f) }, "Other decision…")) : null),
        open ? h("span", { class: "pill red" }, "Needs answer") : f.status === "resolved" ? h("span", { class: "pill green" }, "Answer confirmed") : pill(f.status)); })));
  const confirmedN = r.interpretations.filter(x => x.status === "confirmed").length;
  const evidence = sec("Evidence and interpretation", r.interpretations.find(x => x.status !== "confirmed")?.subline || r.interpretations[0]?.subline || "The service flow interpretation.",
    `Interpretation agent · ${confirmedN} of ${plural(r.interpretations.length, "interpretation")} confirmed. Each proposed change retains its original value, confirmed answer, and source reference.`,
    h("table", { class: "t" }, h("thead", {}, h("tr", {}, h("th", {}, "Summary"), h("th", { class: "num" }, "Value"))),
      h("tbody", {}, ([["Source interpretations", r.interpretations.length], ["Source documents", r.sources.length], ["Confirmed interpretations", confirmedN], ["Awaiting confirmation", r.interpretations.length - confirmedN]] as [string, number][])
        .map(([k, v]) => h("tr", {}, h("td", {}, k), h("td", { class: "num" }, String(v)))))),
    h("div", { class: "btns" }, btn("Review interpretations", () => { showInterp = true; c.go("room"); })));
  const plan = sec("Resolution plan", "Cartridge preparation plan", "Cartridge planning agent · Cartridge preparation scope and engineering handoff",
    h("p", { style: "margin:0" }, `Plan v${r.plan.version} defines ${plural(r.plan.tasks.length, "task")} for the cartridge preparation package: ${(r.plan.goal || "the engineering handoff").replace(/\.$/, "")}. Original source files are preserved.`),
    h("div", { class: "btns" }, btn(r.plan.status === "approved" ? "Open resolution plan" : "Review resolution plan", () => c.go("plan"))));
  const artifacts = sec("Cartridge artifacts", "Specification inputs and source checks are available.", "Packaging agent · COM generation inputs and delivery status",
    artifactTable(c), h("div", { class: "btns" }, btn("View report", () => c.go("handoff")), btn("Download all artifacts", () => { const files = artifactFiles(r); downloadBlob(`artifacts-${r.room.id}.zip`, zip(files)); c.toast(`Downloaded ${files.length} files as one zip.`); }), btn("Notify", () => emailEditor(c))));
  // ---- which sections each state shows (wireframe p2–p6, p8, p14–p15, p20) ----
  let top: El[] = []; let rest: El[] = [];
  if (st === "completed" || r.handoff.released) { top = [artifacts]; rest = [docs, activity]; }
  else if (Rules.openFindings(r).length) rest = r.interpretations.length && st !== "needs_review" ? [findings, docs, evidence, activity] : [findings, docs, activity];
  else if (st === "confirm_interpretation" && r.interpretations.length) rest = [evidence, docs, activity];
  else if (["awaiting_approval", "awaiting_baseline", "executing"].includes(st) && r.plan.tasks.length) rest = [plan, docs, activity];
  else rest = [docs, activity];
  // ---- beyond the wireframe: readiness, approvals and the model rules, below the wireframe's sections ----
  const pct = (x: number) => Math.round(x * 100);
  const findingsDone = r.findings.length ? r.findings.filter(f => CLOSED.includes(f.status)).length / r.findings.length : 1;
  const tasksDone = r.plan.tasks.length ? r.plan.tasks.filter(x => x.status === "done").length / r.plan.tasks.length : 0;
  const dims: [string, number, string][] = [
    ["Requirements", Rules.share(r, REQ_TYPES), "Requirements, decisions and assumptions reviewed"],
    ["Service & resource design", Rules.share(r, MODEL_TYPES), "Product, CFS, RFS, resources and flow reviewed"],
    ["Gaps & findings", findingsDone, "Findings resolved, accepted or dismissed with rationale"],
    ["Execution", tasksDone, "Task outputs approved"],
    ["Model completeness", (() => { const ms = r.nodes.filter(n => MODEL_TYPES.includes(n.type) && !["rejected", "not_applicable"].includes(n.status)); if (!ms.length) return 0;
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
      h("td", {}, h("div", { class: "bar" }, h("i", { class: v >= 1 ? "good" : v < 0.5 ? "warn" : "", style: `width:${pct(v)}%` })), h("span", { class: "note" }, `${pct(v)}% complete`)))))));
  const formal = sec("Formal approvals", "Approval is recorded per decision, by an authorised person.", undefined,
    h("table", { class: "t" }, h("tbody", {}, approvals.map(([l, sx]) => h("tr", {}, h("td", {}, l), h("td", { class: "num" }, sx === "approved" ? pill("approved") : sx === "impacted" ? h("span", { class: "pill orange" }, "Needs re-review") : h("span", { class: "pill outline" }, "Not approved")))))));
  return h("div", {}, header(c), progressPanel(c), nextStepBanner(c),
    showInterp && r.interpretations.length ? h("div", { class: "inline-interp" }, interpretationCard(c, () => { showInterp = false; c.go("room"); })) : null,
    headline(t, sub), top.length ? h("div", { style: "margin-bottom:40px" }, top) : null, h("div", { class: "grid2" }, rest),
    h("div", { class: "extras" }, h("div", { class: "grid2" }, readiness, formal), r.nodes.length ? h("div", { style: "margin-top:28px" }, ontologyPanel(c)) : null));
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

export function dispositionDrawer(c: Ctx, f: Finding) {
  const sel = createRef<HTMLSelectElement>(), ta = createRef<HTMLTextAreaElement>();
  c.drawer(`Decide ${f.id}`, h("div", {}, h("div", { class: "bubble" }, h("b", {}, f.title), h("p", { style: "margin:6px 0 0" }, f.explanation)),
    h("label", { class: "field" }, h("span", {}, "Decision"), h("select", { ref: sel }, h("option", { value: "accepted_risk" }, "Accept risk (approver only)"), h("option", { value: "deferred" }, "Defer"), h("option", { value: "not_applicable" }, "Not applicable"), h("option", { value: "rejected" }, "Reject finding"))),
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
