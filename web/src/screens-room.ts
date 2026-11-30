import { h, s } from "./vdom";
import type { El } from "./vdom";
import { createRef } from "preact";
import { Model } from "./model";
import { CLOSED, MODEL_TYPES, REQ_TYPES, Rules } from "./rules";
import type { Finding, Room, Source } from "./rules";
import { askBox, btn, fmt, header, headline, nextStepBanner, openQuestions, pill, plural, roomPill, sec, time } from "./ui";
import type { Ctx } from "./ui";
import { newProjectDrawer, uploadDrawer } from "./screens-intake";
import { agentBusy, docMenu, progressPanel } from "./screens-extra";
import { diffTable, ontologyPanel } from "./screens-model2";

// Portfolio home (wireframe p1, p22) and Project room / Readiness & gaps (wireframe p2–p6, p13, p20).

export const GROUPS: [string, string[], string][] = [
  ["Needs specialist input", ["needs_review"], "#b15f0e"], ["Confirm interpretation", ["confirm_interpretation"], "#e1a03a"],
  ["Agent working", ["agent_reviewing", "agent_planning", "executing"], "#b4a6e0"], ["Capturing documents", ["capturing"], "#8fb4dc"],
  ["Awaiting approval", ["awaiting_approval", "awaiting_baseline"], "#e08c6a"], ["Complete", ["completed"], "#4cb3b4"],
];

export function screenHome(c: Ctx): El {
  const r = c.room;
  const pf = r.portfolio.map(p => (p.id === r.room.id ? { ...p, status: r.room.status, updated: r.room.updated.slice(0, 10) } : p));
  const cnt = (sts: string[]) => pf.filter(p => sts.includes(p.status)).length;
  const waiting = cnt(["needs_review", "confirm_interpretation", "awaiting_approval", "awaiting_baseline"]);
  const done = cnt(["completed"]);
  const parts = GROUPS.map(([l, sts, col]) => ({ l, n: cnt(sts), col })).filter(g => g.n);
  const top = [...parts].sort((a, b) => b.n - a.n)[0] || { l: "No status", n: 0, col: "#4b5b70" };
  const showAll = c.param === "all";
  const rows = [...pf].sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, showAll ? 99 : 5);
  const table = h("table", { class: "t" }, h("thead", {}, h("tr", {}, h("th", {}, "Project"), h("th", { class: "num" }, "Status"), showAll ? h("th", { class: "num" }, "Last activity") : null)),
    h("tbody", {}, rows.map(p => h("tr", {}, h("td", {}, h("a", { onclick: async () => { if (p.id === r.room.id) return c.go("room"); const res = await c.callRaw("select_room", { room_id: p.id }); if (res.ok) c.setRoom(res.room, "room"); else c.toast(res.message, true); } }, p.name)),
      h("td", { class: "num" }, roomPill(p.status)), showAll ? h("td", { class: "num" }, fmt(p.updated)) : null))));
  // pie
  const total = parts.reduce((a, b) => a + b.n, 0); let ang = -Math.PI / 2; const R = 80, cx = 100, cy = 100;
  const pie = s("svg", { viewBox: "0 0 200 200", width: 200, height: 200, role: "img", "aria-label": "Projects by status" },
    parts.map(p => { const a0 = ang, a1 = ang + (p.n / total) * Math.PI * 2; ang = a1; const big = a1 - a0 > Math.PI ? 1 : 0;
      const d = parts.length === 1 ? `M${cx - R} ${cy}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0` : `M${cx} ${cy}L${cx + R * Math.cos(a0)} ${cy + R * Math.sin(a0)}A${R} ${R} 0 ${big} 1 ${cx + R * Math.cos(a1)} ${cy + R * Math.sin(a1)}Z`;
      return s("path", { d, fill: p.col, stroke: "var(--bg-bottom)", "stroke-width": 1.5 }, s("title", {}, `${p.l}: ${p.n}`)); }));
  return h("div", {},
    h("div", { class: "crumb" }, ""), h("h1", {}, showAll ? "Projects" : "Developer Assist"), h("div", { class: "meta" }, showAll ? `${pf.length} projects` : `Welcome, ${r.user.name}`), askBox(c),
    showAll ? h("div", { class: "card" }, h("div", { class: "sec-label" }, "Projects"), h("h3", { style: "font:400 19px var(--serif);margin:0 0 6px" }, `${pf.length} projects with saved review and execution status.`), h("div", { class: "by meta", style: "margin-bottom:10px" }, `Showing the ${rows.length} most recently updated projects.`), table)
      : h("div", {},
        headline(`${waiting} projects are waiting on answers, interpretation confirmation, or plan approval.`,
          `${done} of ${pf.length} projects have completed cartridge preparation. ` + parts.map(p => `${p.n} ${p.l.toLowerCase()}`).join("; ") + "."),
        h("div", { class: "grid2" },
          sec("Projects", `${pf.length} projects with saved review and execution status.`, "Showing the 5 most recently updated projects.", table,
            h("div", { class: "btns" }, btn("View all projects", () => c.go("home", "all")), btn("New project", () => newProjectDrawer(c)))),
          sec("Project status", `${top.l} accounts for the largest share of projects.`, `${top.n} of ${pf.length} projects are in this state.`,
            h("div", { style: "display:flex;justify-content:center" }, pie),
            h("div", { class: "legend", style: "justify-content:center" }, parts.map(p => h("span", {}, h("i", { style: `background:${p.col}` }), `${p.l} (${p.n})`)))))),
    showAll ? h("div", { class: "btns" }, btn("Back", () => c.go("home")), btn("New project", () => newProjectDrawer(c))) : null);
}

export function roomHeadline(r: Room): [string, string] {
  const st = r.room.status; const open = Rules.openFindings(r);
  if (st === "needs_review") return [`${plural(open.length, "open question")} must be answered before the cartridge plan.`, "The agent found gaps and conflicts in the sources. Answers are recorded as evidence and the affected items return to review."];
  if (st === "confirm_interpretation") return ["Interpretations are ready for your confirmation.", "All questions are answered; confirm the service flow interpretation to let the agent prepare the plan."];
  if (st === "awaiting_approval") return [`The OSM cartridge preparation plan v${r.plan.version} is ready for approval.`, "Execution awaits approval. Nothing runs before an authorised reviewer approves the plan."];
  if (st === "executing") return ["The approved plan is being executed.", "Each task needs an approved input package, and every output is reviewed before downstream use."];
  if (st === "awaiting_baseline") return ["All tasks are complete. The requirement baseline needs approval.", "Technical readiness is not approval: an approver must confirm the complete baseline before spec.json is final."];
  if (st === "agent_reviewing") return [`${plural(r.sources.length, "source document")} ${r.sources.length === 1 ? "is" : "are"} waiting for the agent.`, "The assistant reads each document, records sections with exact locations, and proposes requirements, models and gaps for review."];
  if (st === "completed") return ["Reviewed inputs are ready for COM workspace generation.", "The approved spec.json bundle has been released to the cartridge generator. Workspace generation and the Design Studio build have not run."];
  return ["Your OSM cartridge project is awaiting source specifications.", "Requirements, design context and referenced contracts inform the COM specification."];
}

export function screenRoom(c: Ctx): El {
  const r = c.room; const [t, sub] = roomHeadline(r);
  const pct = (x: number) => Math.round(x * 100);
  // null = nothing to count yet: shown as "Not started", never as 100% (an empty room is not a finished one)
  const share = (types: string[]): number | null => r.nodes.some(n => types.includes(n.type)) ? Rules.share(r, types) : null;
  const findingsDone = r.findings.length ? r.findings.filter(f => CLOSED.includes(f.status)).length / r.findings.length : null;
  const tasksDone = r.plan.tasks.length ? r.plan.tasks.filter(x => x.status === "done").length / r.plan.tasks.length : null;
  const dims: [string, number | null, string, string][] = [
    ["Requirements", share(REQ_TYPES), "Requirements, decisions and assumptions reviewed", ""],
    ["Service & resource design", share(MODEL_TYPES), "Product, CFS, RFS, resources and flow reviewed", ""],
    ["Gaps & findings", findingsDone, "Findings resolved, accepted or dismissed with rationale", ""],
    ["Execution", tasksDone, "Task outputs approved", ""],
    ["Model completeness", (() => { const ms = r.nodes.filter(n => MODEL_TYPES.includes(n.type) && !["rejected", "not_applicable"].includes(n.status)); if (!ms.length) return null;
      const bad = new Set(Model.checkModel(r).filter((v: any) => v.severity === "blocking").map((v: any) => v.item)); return ms.filter(n => !bad.has(n.id)).length / ms.length; })(), "Items that satisfy every blocking ontology rule", ""],
    ["Validation", r.handoff.validation === "passed" ? 1 : 0, "spec.json schema, cross-reference and mandatory-field checks", ""],
  ];
  const approvals: [string, string][] = [
    ["Interpretations", Rules.interpsConfirmed(r) ? "approved" : "proposed"],
    [`Plan v${r.plan.version}`, r.plan.status === "approved" ? "approved" : r.plan.status === "needs_rereview" ? "impacted" : "proposed"],
    ["Requirement baseline", r.baseline.status === "approved" ? "approved" : r.baseline.status === "needs_rereview" ? "impacted" : "proposed"],
    ["Handoff release", r.handoff.released ? "approved" : "proposed"],
  ];
  const readiness = sec("Readiness", "Technical readiness and formal approval are tracked separately.", "Computed by the scd-project-room server from the room's current state.",
    h("table", { class: "t" }, h("tbody", {}, dims.map(([l, v, d]) => h("tr", {}, h("td", { style: "width:42%" }, h("b", {}, l), h("div", { class: "note" }, d)),
      h("td", {}, h("div", { class: "bar" }, h("i", { class: v === null ? "" : v >= 1 ? "good" : v < 0.5 ? "warn" : "", style: `width:${v === null ? 0 : pct(v)}%` })), h("span", { class: "note" }, v === null ? "Not started" : `${pct(v)}% complete`)))))),
    h("div", { class: "sec-label", style: "margin-top:18px" }, "Formal approvals"),
    h("table", { class: "t" }, h("tbody", {}, approvals.map(([l, st]) => h("tr", {}, h("td", {}, l), h("td", { class: "num" }, st === "approved" ? pill("approved") : st === "impacted" ? h("span", { class: "pill orange" }, "Needs re-review") : h("span", { class: "pill outline" }, "Not approved")))))));
  const findings = sec("Gaps and findings", `${plural(r.findings.length, "finding")} across ${plural(r.sources.length, "source document")}`, "Source review agent · Architecture and service requirements are compared for sequencing, activation prerequisites, and ownership exceptions.",
    r.findings.map(f => h("div", { class: "item" },
      h("div", { class: "top" }, h("b", {}, `${f.title}`), CLOSED.includes(f.status) ? pill(f.status) : h("span", { class: "pill red" }, "Needs answer")),
      h("p", {}, f.explanation),
      h("p", { class: "note" }, `${f.id} · ${f.category} · ${f.severity} severity · owner ${f.owner} · due ${fmt(f.due)} · blocks ${f.blocks}`),
      f.answer ? h("p", {}, h("b", {}, "Answer: "), f.answer) : null, f.rationale ? h("p", {}, h("b", {}, "Rationale: "), f.rationale) : null,
      !CLOSED.includes(f.status) ? h("div", { class: "btns", style: "margin-top:8px" }, btn("Answer", () => openQuestions(c, f.id), "quiet"), btn("Other decision…", () => dispositionDrawer(c, f), "quiet")) : null)));
  const docs = sec("Captured documents", r.sources.length ? `${plural(r.sources.length, "source document")} ${r.sources.length === 1 ? "is" : "are"} available for OSM cartridge preparation.` : "No source documents have been added.", "Source intake agent · Capture and review",
    h("table", { class: "t" }, h("thead", {}, h("tr", {}, h("th", {}, "Document"), h("th", {}, "Version"), h("th", {}, "Class"), h("th", { class: "num" }, "Status"))),
      h("tbody", {}, r.sources.map(sr => h("tr", { class: ["superseded", "withdrawn"].includes(sr.status) ? "dim" : "" }, h("td", {}, h("a", { title: `${sr.checksum} · ${sr.origin}`, onclick: () => sourceDrawer(c, sr) }, sr.title)), h("td", {}, sr.version), h("td", {}, sr.classification),
        h("td", { class: "num" }, sr.status === "registered" ? h("span", { class: "pill teal" }, "Awaiting extraction") : sr.status === "superseded" ? h("span", { class: "pill outline" }, "Superseded") : sr.status === "withdrawn" ? h("span", { class: "pill red" }, "Withdrawn") : h("span", { class: "pill green" }, "Extracted"),
          h("button", { class: "dots", "aria-label": `Actions for ${sr.title}`, "aria-haspopup": "menu", onclick: (e: Event) => { e.stopPropagation(); docMenu(c, sr, e.currentTarget as HTMLElement); } }, "⋯")))))),
    r.sources.length ? null : h("p", { class: "empty" }, "No source documents have been added."),
    h("div", { class: "btns" }, btn("Add documents", () => uploadDrawer(c), "", agentBusy(r), agentBusy(r) ? "Wait until the agent finishes its current activity." : undefined),
      agentBusy(r) ? h("span", { class: "note" }, "Adding documents is paused while the agent works.") : null));
  const activity = sec("Agent activity", `The latest activity records the project state at ${time(r.activity[0]?.t ?? r.room.updated)}.`, undefined,
    h("div", { class: "timeline" }, r.activity.slice(0, 8).map(a => h("div", { class: "ev" }, h("small", {}, time(a.t)), h("span", {}, a.text)))),
    h("div", { class: "btns" }, btn("View audit log", () => auditDrawer(c), "quiet")));
  return h("div", {}, header(c), progressPanel(c), nextStepBanner(c), headline(t, sub), h("div", { class: "grid2" }, findings, docs, readiness, activity),
    r.nodes.length ? h("div", { style: "margin-top:28px" }, ontologyPanel(c)) : null);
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
