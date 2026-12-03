import { Model } from "./model";
import { CLOSED, MODEL_TYPES, REQ_TYPES, Rules, SETTLED } from "./rules";
import type { GNode, Room, Task, ViewSpec } from "./rules";
import { ITEM_STATUS, TYPE_LABEL, askBox, btn, color, download, fmt, gated, header, headline, pill, plural, sec } from "./ui";
import { h, s } from "./vdom";
import type { El } from "./vdom";
import { createRef } from "preact";
import type { Ctx } from "./ui";
import { layered, statusLegend, wrap } from "./screens-model";
import { FlowDiagram, dagreLayout } from "./diagrams";
import type { FEdge, FNode } from "./diagrams";
import { approvedAdjustments, artifactFiles, downloadBlob, dur, emailEditor, zip, liveSince, parseT, planChangeDrawer, planRunPanel, progressPanel, reportReceipt } from "./screens-extra";
import { compareView, flowView, manifestBlock, reworkCard, validationCard, versionCard } from "./screens-model2";

// Plan board (wireframe p14–p18), Handoff cockpit (p19–p21, p26–p29), Exploration view.

export const TASK_ST: Record<string, [string, string, string]> = {
  done: ["Done", "green", "#8bd17c"], ready: ["Ready", "teal", "#2b7f9e"], needs_package: ["Needs input approval", "amber", "#e1a03a"],
  blocked: ["Blocked", "red", "#d8392a"], waiting: ["Waiting", "outline", "var(--wait)"], waiting_plan: ["Plan not approved", "outline", "var(--wait)"],
  output_review: ["Output to review", "purple", "#9b8fd0"], running: ["Running", "teal", "#4cb3b4"], failed: ["Failed", "red", "#d8392a"],
};
export function taskGraph(c: Ctx): El {
  const r = c.room;
  if (!r.plan.tasks.length) return h("p", { class: "empty" }, "No plan yet. The planning agent proposes one once the interpretation is confirmed.");
  const bw = 170, bh = 62;
  const lay = dagreLayout(r.plan.tasks.map(t => ({ id: t.id, w: bw, h: bh })), r.plan.tasks.flatMap(t => t.deps.map(d => ({ from: d, to: t.id }))), { nodesep: 16, ranksep: 46, marginx: 10 });
  const nodes: FNode[] = r.plan.tasks.map(t => { const q = lay.pos.get(t.id)!; const st = Rules.taskState(r, t); const [lbl, , col] = TASK_ST[st.state];
    return { id: t.id, x: q.x, y: q.y, w: bw, h: bh, title: `${t.title}: ${st.why}`,
      style: `background:var(--panel);border:1.5px solid ${col};border-radius:6px;padding:6px 10px;display:flex;flex-direction:column;justify-content:space-between;color:var(--text)`,
      content: h("div", { style: "display:flex;flex-direction:column;justify-content:space-between;height:100%" }, h("div", { style: "font-size:11px;font-weight:600;line-height:14px" }, wrap(`${t.id} · ${t.title}`, 25).map(ln => h("div", {}, ln))),
        h("div", { style: `font-size:10px;color:${col}` }, lbl)) }; });
  const edges: FEdge[] = r.plan.tasks.flatMap(t => t.deps.map(dp => ({ from: dp, to: t.id })));
  return h(FlowDiagram, { label: "Task graph", nodes, edges, W: lay.W + 10, H: lay.H + 5, maxWidth: Math.round((lay.W + 10) * 1.6) });
}

export function manifest(r: Room, t: Task) {
  const inputs = r.nodes.filter(n => SETTLED.includes(n.status) && n.status !== "rejected").map(n => n.id);
  return { manifestId: `MF-${r.room.id}-p${r.plan.version}-${t.id}`, task: t.id, planVersion: r.plan.version, capability: t.capability, skillVersion: "0.1.0",
    requestor: r.user.name, hostContext: "supplied by AI host at run time", approvedInputs: inputs,
    upstreamOutputs: t.deps.map(dp => r.plan.tasks.find(x => x.id === dp)?.output || `${dp} (pending)`),
    sourceRefs: r.sources.map(sr => `${sr.id}@${sr.version}:${sr.checksum}`), expectedOutputs: [`${t.id}-output.json`], correlationId: `corr-${t.id}-${r.audit.length}` };
}

// The plan as the wireframe's execution view (p16–p18): the goal, one headline, the Full Auto card with the steps,
// then (beyond the wireframe) the task graph and the per-task controls for step-by-step runs.
export let goalOpen = false;
let wasRunning = "";
export function screenPlan(c: Ctx): El {
  const r = c.room; const why = Rules.planGate(r).filter(w => !w.startsWith("Plan is already"));
  const approved = r.plan.status === "approved"; const run = r.plan.run; const running = run?.status === "running";
  const allDone = r.plan.tasks.length > 0 && r.plan.tasks.every(x => x.status === "done");
  const goal = r.plan.goal || "Prepare the OSM cartridge engineering handoff.";
  const title = allDone ? `Resolution plan v${r.plan.version} completed` : running ? `Executing approved plan v${r.plan.version}.` : approved ? `Plan v${r.plan.version} is approved and ready to run.`
    : why.length ? `The cartridge preparation plan v${r.plan.version} is waiting on ${plural(why.length, "condition")}.` : "The OSM cartridge preparation plan is ready for execution.";
  // the recording: "Resolution plan" with a sub-line per state, then the Ask box
  const sub = running ? "Follow each step as the approved plan is executed." : allDone ? "The approved plan ran to completion. The outcome holds the generated artifacts." : "Review the proposed changes before approving execution.";
  const bar = h("div", {}, h("div", { class: "crumb" }, r.room.name), h("h1", {}, "Resolution plan"), h("div", { class: "meta" }, sub), askBox(c), c.inlineCard ?? null);
  // when a run finishes while the plan is open, go to the outcome, as the recording does
  if (wasRunning === r.room.id && allDone && !running) { wasRunning = ""; setTimeout(() => { if (c.screen === "plan") c.go("handoff"); }, 600); }
  if (running) wasRunning = r.room.id;
  const goalEl = h("div", { class: `pgoal ${goalOpen ? "open" : ""}` }, h("p", {}, goal),
    h("button", { class: "iconb", "aria-expanded": goalOpen, "aria-label": goalOpen ? "Show less" : "Show the whole goal", onclick: () => { goalOpen = !goalOpen; c.go("plan", c.param); } }, goalOpen ? "⌃" : "⌄"));
  const tools = h("div", { class: "pactions" }, h("button", { class: "iconb", "aria-label": "Copy the goal", title: "Copy the goal", onclick: () => { navigator.clipboard?.writeText(goal).then(() => c.toast("Copied the goal."), () => c.toast("Copy is not available here.", true)); } }, "⧉"),
    h("button", { class: "iconb", "aria-label": "Refresh", title: "Refresh", onclick: () => c.go("plan", c.param) }, "↻"));
  const stepsDone = h("ul", { class: "ticks" }, r.plan.tasks.map(tk => { const st = Rules.taskState(r, tk);
    return h("li", { class: st.state === "done" ? "done" : st.state === "running" ? "active" : "" }, h("span", { class: "tick", "aria-hidden": "true" }, st.state === "done" ? "✓" : ""),
      h("div", {}, h("b", {}, tk.title), h("ul", {}, h("li", {}, `${tk.agent}${st.state === "done" ? " · Completed successfully" : ""}`), tk.output && st.state === "done" ? h("li", {}, tk.output) : null))); }));
  let hero: El;
  if (allDone) hero = h("div", {}, tools, h("h2", { class: "phead" }, title),
    h("p", { class: "meta" }, run?.finishedAt ? `Finished ${fmt(run.finishedAt)}${run.startedAt ? ` · took ${dur(Math.max(0, Math.round((parseT(run.finishedAt) - parseT(run.startedAt)) / 1000)))}` : ""}` : "Every task output is approved."),
    stepsDone, approvedAdjustments(r), h("div", { class: "btns" }, btn("View outcome", () => c.go("handoff"), "solid")),
    h("div", { class: "pfollow" }, askBox(c, "Ask a follow-up question?")));
  else if (running) hero = sec("Resolution plan", "Executing your approved plan", `${run!.mode === "full_auto" ? "Full Auto run" : "Step-by-step run"} · plan v${r.plan.version}`,
    progressPanel(c, ["executing"]) || h("div", {}, h("p", { class: "working" }, liveSince(run!.startedAt)), h("p", { class: "note" }, "Waiting for the assistant to pick up the first task…")),
    stepsDone, approvedAdjustments(r));
  else hero = h("div", {}, h("p", { class: "meta", style: "margin:18px 0 0" }, `${title} Start records approval of this exact plan and runs it once. Original source files are preserved.`),
    h("div", { class: "fullauto" }, planRunPanel(c)));
  // the task graph and per-task controls fold away unless a task needs a person
  const needsPerson = r.plan.status === "approved" && r.plan.tasks.some(t => ["needs_package", "ready", "output_review", "failed", "rework"].includes(Rules.taskState(r, t).state));
  return h("div", { class: "planview" }, bar, hero,
    h("details", { class: "extras fold", open: needsPerson && !(running && run?.mode === "full_auto") }, h("summary", {}, "Task graph and task details"),
      h("div", { class: "card" }, h("div", { class: "sec-label" }, "Task graph"), taskGraph(c),
        h("div", { class: "legend" }, Object.values(TASK_ST).map(([l, , col]) => h("span", {}, h("i", { style: `background:${col}` }), l))),
        (() => { const groups = new Map<string, string[]>(); r.plan.tasks.forEach(x => { const k = x.deps.join(","); groups.set(k, [...(groups.get(k) || []), x.id]); }); const par = [...groups.values()].filter(g => g.length > 1);
          return par.length ? h("p", { class: "note" }, `Parallel path: ${par.map(g => g.join(" and ")).join("; ")} can run at the same time once their shared predecessor is approved.`) : null; })()),
      h("div", { class: "card", style: "margin-top:24px" }, h("div", { class: "meta" }, "◇ Resolution plan · Cartridge planning agent"),
        h("h3", { style: "font:700 16px var(--sans);margin:10px 0" }, goal), taskList(c),
        approved ? h("p", { class: "note", style: "margin-top:12px" }, `Plan v${r.plan.version} approved. A material change to an approved input sends it back for re-review.`) : null)));
}

function taskList(c: Ctx): El {
  const r = c.room; const auto = r.plan.run?.status === "running" && r.plan.run.mode === "full_auto";
  return h("ul", { class: "steps" }, r.plan.tasks.map(tk => {
    const st = Rules.taskState(r, tk); const [lbl, cls] = TASK_ST[st.state];
    const acts: El[] = [];
    if (auto) return h("li", {}, h("span", { class: `dot ${st.state === "done" ? "done" : ""}` }), h("div", {}, h("b", {}, `${tk.id} · ${tk.title}`), h("p", {}, `${tk.agent} · ${tk.capability} · ${tk.detail}`),
      h("p", { class: "note" }, st.state === "done" ? "Output validated and accepted under the Full Auto start." : "Runs automatically when its turn comes.")), h("span", { class: `pill ${cls}` }, lbl));
    if (st.state === "needs_package") acts.push(btn("Review input package", () => packageDrawer(c, tk), "quiet"));
    if (st.state === "ready") acts.push(btn(c.be.mode === "host" ? "Run task" : "Run (simulated)", async () => {
      if (await c.act("run_task", { task_id: tk.id }) && c.be.mode === "host")
        await c.be.ask(`Execute task ${tk.id} (${tk.title}) of plan v${r.plan.version} in project room ${r.room.name} using capability ${tk.capability} and its approved input package ${manifest(r, tk).manifestId}. When finished, call submit_task_output with the output reference.`);
    }, "quiet"));
    if (st.state === "output_review") acts.push(btn("Review output", () => outputDrawer(c, tk), "quiet"));
    if (st.state === "failed") acts.push(btn("Reopen for rework", () => c.act("retry_task", { task_id: tk.id }), "quiet"));
    return h("li", {}, h("span", { class: `dot ${st.state === "done" ? "done" : st.state === "ready" ? "ready" : ["blocked", "failed"].includes(st.state) ? "blocked" : ""}` }),
      h("div", {}, h("b", {}, `${tk.id} · ${tk.title}`), h("p", {}, `${tk.agent} · ${tk.capability} · ${tk.detail}`), h("p", { class: st.state === "blocked" ? "why" : "note" }, st.why),
        tk.deps.length ? h("p", { class: "note" }, `Depends on ${tk.deps.join(", ")}`) : null, acts.length ? h("div", { class: "btns", style: "margin-top:6px" }, acts) : null),
      h("span", { class: `pill ${cls}` }, lbl));
  }));
}

export function packageDrawer(c: Ctx, t: Task) {
  const m = manifest(c.room, t);
  void m;
  c.drawer(`Input package · ${t.id}`, h("div", {}, h("p", {}, `${t.title} — runs through capability ${t.capability}. The manifest is written once when approved; any later change to its inputs is detected and blocks the run.`),
    manifestBlock(c, t), h("p", { class: "note" }, "Only approved items, approved links and approved upstream outputs are included.")),
    h("div", { class: "btns" }, btn("Approve input package", async () => { if (await c.act("approve_input_package", { task_id: t.id })) c.close(); }, "solid"), btn("Cancel", () => c.close(), "quiet")));
}
export function outputDrawer(c: Ctx, t: Task) {
  const taRef = createRef<HTMLTextAreaElement>(); const ta = h("textarea", { ref: taRef, rows: 3, placeholder: "Rationale (required to reject)" });
  c.drawer(`Output review · ${t.id}`, h("div", {}, h("p", {}, `${t.agent} produced ${t.output}.`),
    t.capability === "scd-spec-handoff" ? h("div", {}, c.room.handoff.report ? h("p", { class: c.room.handoff.report.passed ? "note" : "why" }, `Validation ${c.room.handoff.report.passed ? "passed" : "failed"} · ${c.room.handoff.report.specFingerprint}`) : null,
      h("pre", { class: "code", tabindex: 0, role: "region", "aria-label": "spec.json output" }, JSON.stringify(Rules.spec(c.room).spec, null, 2).slice(0, 1600) + "\n…")) : h("p", { class: "note" }, "Validation: schema, ontology and traceability checks passed."),
    h("label", { class: "field" }, h("span", {}, "Rationale"), ta), h("p", { class: "note" }, "Rejected or unreviewed outputs can never feed dependent tasks or the final spec.json.")),
    h("div", { class: "btns" }, btn("Approve output", async () => { if (await c.act("review_output", { task_id: t.id, decision: "approve" })) c.close(); }, "solid"),
      btn("Reject output", async () => { if (await c.act("review_output", { task_id: t.id, decision: "reject", rationale: taRef.current!.value })) c.close(); }, "danger")));
}

/** What each generated file is, for the outcome's artifact cards. */
export function ARTIFACT_INFO(name: string): [string, string] {
  if (/spec\.json$/.test(name)) return ["Cartridge specification", "Approved items and links for the Design Studio generator"];
  if (name === "report.md") return ["Outcome report", "What was reviewed, decided and generated"];
  if (name === "evidence-manifest.json") return ["Evidence and traceability", "Every approved item with its source references"];
  if (name === "validation-report.json") return ["Validation report", "Schema, cross-reference, mandatory and ontology checks"];
  if (name === "plan.json") return ["Approved resolution plan", `The plan with its tasks and outputs`];
  if (name === "audit.jsonl") return ["Execution audit trail", "Capture, review, approval, and execution history"];
  if (name.startsWith("changes-since")) return ["Changes since the last version", "What changed in spec.json"];
  if (name === "workspace-baseline.json") return ["Workspace baseline", "The existing workspace this change builds on"];
  return [name, ""];
}

// The Outcome (the recording; was the Report, wireframe p19, p27): red bar with Regenerate and Report receipt, the cream report with tiles,
// "Completed on your behalf", the page viewer and the cartridge artifacts; then (beyond the wireframe)
// the gates, approval and release, the spec.json preview, validation, versions and rework.
export let receiptOpen = false;
export function screenHandoff(c: Ctx): El {
  const r = c.room; const { spec, excluded } = Rules.spec(r);
  const bGate = Rules.baselineGate(r).filter(w => !w.startsWith("Baseline already")); const rGate = Rules.releaseGate(r).filter(w => !w.startsWith("Bundle already"));
  const approved = r.baseline.status === "approved"; const released = r.handoff.released;
  const liveDocs = r.sources.filter(x => !["superseded", "withdrawn"].includes(x.status)).length;
  const closedF = r.findings.filter(f => CLOSED.includes(f.status)).length; const tasksDone = r.plan.tasks.length > 0 && r.plan.tasks.every(t => t.status === "done");
  const title = tasksDone ? `${plural(liveDocs, "document")} resolved. ${plural(closedF, "finding")} verified.` : "The outcome is a draft until the approved plan has run.";
  const checks: [boolean, string, string][] = [
    [r.sources.length > 0, "Captured source context", `${plural(r.sources.length, "source document")} retained with checksums.`],
    [Rules.interpsConfirmed(r), "Confirmed interpretations", `${r.interpretations.filter(x => x.status === "confirmed").length} of ${r.interpretations.length} confirmed by a reviewer.`],
    [Rules.openFindings(r, "handoff").length === 0, "Closed all findings", `${Rules.openFindings(r, "handoff").length} open.`],
    [r.plan.status === "approved", `Approved plan v${r.plan.version}`, r.plan.approvedBy ? `By ${r.plan.approvedBy}.` : "Not approved."],
    [r.plan.tasks.every(t => t.status === "done"), "Approved every task output", `${r.plan.tasks.filter(t => t.status === "done").length} of ${r.plan.tasks.length}.`],
    [r.handoff.validation === "passed", "Validated spec.json", r.handoff.validation === "passed" ? "Generator schema, cross-references, mandatory content and ontology passed." : r.handoff.validation === "failed" ? "Failed; see Validation." : "Not run."],
    [!Model.checkModel(r, true).some((v: any) => v.severity === "blocking"), "Ontology rules on approved content", `${Model.checkModel(r, true).filter((v: any) => v.severity === "blocking").length} blocking.`],
    [approved, "Approved requirement baseline", approved ? `v${r.baseline.version} by ${r.baseline.approvedBy}.` : "Needs an approver."],
    [released, "Released the bundle", released ? `By ${r.handoff.releasedBy}.` : "Ready for an approver to release."],
  ];
  const confirmed = r.interpretations.filter(x => x.status === "confirmed");
  const files = artifactFiles(r); const base = `${r.room.id}${approved ? "" : "-DRAFT"}`;
  const regen = async () => {
    if (!(await c.act("regenerate_report"))) return;
    if (c.be.mode === "host") await c.be.ask(`The report for project room "${c.room.room.name}" was regenerated (version ${c.room.report?.version}). Summarise what changed since the previous version.`);
  };
  const doneOnBehalf: [boolean, string, string][] = [
    [r.sources.length > 0, "Captured source context", `${plural(r.sources.length, "source document")} retained for cartridge preparation.`],
    [r.plan.status === "approved", "Applied the approved preparation scope", `Plan v${r.plan.version} retains confirmed interpretations and source traceability.`],
    [r.plan.tasks.length > 0 && r.plan.tasks.every(t => t.status === "done"), "Assembled the engineering handoff", "Specification inputs, input review, approved generation plan, preparation history, and report."],
  ];
  const receipt = receiptOpen ? h("div", { class: "rreceipt" }, h("h3", {}, "COM input review receipt"),
    h("div", { class: "cols3" },
      h("div", {}, h("b", {}, "Approved preparation"), h("p", {}, `Plan version: ${r.plan.version}`), h("p", {}, `Approval: ${r.plan.status === "approved" ? "explicit Start action" : "not approved yet"}`), h("p", {}, `Input adjustments: ${confirmed.length}`)),
      h("div", {}, h("b", {}, "Source context"), r.sources.map(x => h("div", {}, h("p", {}, x.title), h("p", { class: "dim" }, "Original source retained for engineering traceability")))),
      h("div", {}, h("b", {}, "Build and deployment boundary"), h("p", {}, "Design Studio generation emits native project entities, schemas, XML/XQuery assets, descriptors, manifests and reports. Cartridge archives are downstream products of the Design Studio build. This prepares the engineering handoff; generation, toolchain builds and deployment are not connected."),
        h("p", { class: "rule" }, `Inputs reviewed · Build not run`))),
    confirmed.length ? h("div", {}, h("h4", {}, "Approved input adjustments"), confirmed.map(i => h("div", { class: "adj" }, h("b", {}, "✓ " + (i.headline || i.id)), h("p", {}, i.fields.map(f => `${f.key}: ${f.value}`).join(". "))))) : null) : null;
  const report = h("div", { class: "report" },
    h("div", { class: `banner ${released || approved ? "ok" : ""}` },
      h("span", {}, `⚙ ${r.plan.run?.mode === "step" ? "Step by step" : "Full Auto"} • ${fmt((r.report?.generatedAt || r.room.updated).slice(0, 10))}`, !approved ? " · Draft · Not approved" : ""),
      h("span", { class: "bactions" }, h("button", { onclick: regen }, r.report ? "↻ Regenerate" : "↻ Generate report"),
        h("button", { "aria-expanded": receiptOpen, onclick: () => { receiptOpen = !receiptOpen; c.go("handoff", c.param); } }, "Outcomes Receipt ", receiptOpen ? "⌄" : "›"))),
    receipt,
    h("div", { class: "in" },
      !approved ? h("div", { class: "draft-mark", style: "margin-bottom:10px" }, "DRAFT — NOT APPROVED") : null,
      h("h2", {}, title),
      h("p", {}, "Source context, confirmed interpretations, and the approved plan are available. spec.json contains only approved items, approved links, accepted decisions and assumptions, and resolved or formally accepted gaps. Native Design Studio generation, toolchain builds, and deployment are not connected."),
      h("div", { class: "tiles" },
        h("div", {}, h("small", {}, "Documents reviewed"), h("strong", {}, String(liveDocs)), h("span", {}, "Captured in this case")),
        h("div", {}, h("small", {}, "Findings resolved"), h("strong", {}, String(closedF)), h("span", {}, r.plan.status === "approved" ? `Approved plan v${r.plan.version}` : "Plan not approved")),
        h("div", {}, h("small", {}, "Remaining errors"), h("strong", {}, String(Rules.openFindings(r).length)), h("span", {}, `${plural(r.findings.length, "original finding")}`)),
        h("div", {}, h("small", {}, "Artifacts generated"), h("strong", {}, String(files.length)), h("span", {}, "Ready to download"))),
      h("h3", { class: "serif" }, "Completed on your behalf"),
      h("div", { class: "done-list" }, doneOnBehalf.map(([ok, b, d]) => h("div", { class: ok ? "ok" : "no" }, h("b", {}, b), d))),
      reportReceipt(c),
      h("div", { class: "sec-label", style: "color:#1b2430;margin-top:22px" }, "Generated artifacts"),
      h("h3", { class: "bold" }, "Your resolution documents are ready"),
      h("p", { class: "dim" }, `The agent verified the approved changes and generated ${plural(files.length, "artifact")} for your review and download.${approved ? "" : " Until the baseline is approved, spec.json is marked as a draft."}`),
      h("div", { class: "agrid" }, files.map(([name, text]) => { const [t, d] = ARTIFACT_INFO(name); const ext = (name.split(".").pop() || "").toUpperCase();
        return h("div", { class: "acard" }, h("span", { class: "pill green" }, "Ready to download"), h("small", {}, `${ext} · ${name}`), h("b", {}, t), h("p", {}, d),
          h("button", { class: "linkish", "aria-label": `Download artifact ${name}`, onclick: () => downloadBlob(name, new Blob([text], { type: "text/plain" })) }, "Download")); })),
      h("p", { class: "dim", style: "margin-top:10px" }, `• ${plural(r.sources.length, "source document")} · ${r.plan.status === "approved" ? `Approved plan v${r.plan.version}` : `Plan v${r.plan.version} not approved`}`)));
  const specText = JSON.stringify(spec, null, 2);
  return h("div", {},
    h("div", { class: "title-row" }, h("h1", {}, "Outcome"), h("button", { class: "iconb", style: "margin-left:auto", onclick: () => c.go("room"), "aria-label": "Back to the project room", title: "Back to the project room" }, "⤡")),
    h("div", { class: "meta" }, "Review the execution result and download generated artifacts."), askBox(c),
    report,
    h("button", { class: "btn dlall", onclick: () => { downloadBlob(`artifacts-${base}.zip`, zip(files)); c.toast(`Downloaded ${files.length} files as one zip.`); } }, "Download all artifacts"),
    h("div", { class: "extras" },
      h("div", { class: "sec-label" }, "Gates"),
      h("div", { class: "done-list" }, checks.map(([ok, b, d]) => h("div", { class: ok ? "ok" : "no" }, h("b", {}, b), d))),
      excluded.length ? h("p", { class: "note", style: "margin-bottom:24px" }, h("b", {}, "Held back from spec.json: "), excluded.map(n => `${n.label} (${(ITEM_STATUS[n.status] || [n.status])[0].toLowerCase()})`).join("; ") + ".") : null,
      h("div", { class: "grid2" },
        sec("Approval", approved ? `Baseline v${r.baseline.version} approved by ${r.baseline.approvedBy}.` : "Approve the complete requirement baseline.", "Completing tasks is not approval. An authorised person confirms requirements, links, gaps, plan, outputs and validation.",
          approved ? null : gated("Approve baseline", bGate, () => c.act("approve_baseline")),
          h("div", { style: "margin-top:14px" }, released ? h("p", {}, `Released by ${r.handoff.releasedBy} on ${fmt(r.handoff.releasedAt)}.`) : gated("Release bundle to cartridge generator", rGate, () => c.act("release_bundle"))),
          h("div", { class: "btns" }, btn(approved ? "Download spec.json" : "Download draft spec.json", () => download(approved ? `spec-${r.room.id}-v${r.baseline.version}.json` : `DRAFT-NOT-APPROVED-spec-${r.room.id}.json`, specText), "quiet"),
            btn("Write email", () => emailEditor(c), "quiet"))),
        sec("spec.json preview", approved ? "Approved content" : "Draft — not approved", `${spec.schema} · the cartridge generator's input format · built deterministically from the approved graph`, h("pre", { class: "code", tabindex: 0, role: "region", "aria-label": "spec.json preview" }, specText))),
      h("div", { class: "grid2", style: "margin-top:28px" }, validationCard(c), versionCard(c)),
      (() => { const rw = reworkCard(c); return rw ? h("div", { style: "margin-top:28px" }, rw) : null; })()));
}

export const PRESETS: { ask: string; spec: any }[] = [
  { ask: "Show conflicts and incomplete items as a table", spec: { type: "table", title: "Conflicts and incomplete items", filter: { statuses: ["conflict", "incomplete"] } } },
  { ask: "Chart items by review status", spec: { type: "chart", title: "Items by review status", groupBy: "status" } },
  { ask: "Matrix of item types by status", spec: { type: "matrix", title: "Item types by status", groupBy: "type", columns: "status" } },
  { ask: "Graph of the service model still under review", spec: { type: "graph", title: "Service and resource model under review", filter: { types: ["cfs", "rfs", "resource_logical", "resource_physical", "network_entity", "system"], statuses: ["proposed", "inferred", "incomplete", "conflict"] } } },
  { ask: "Graph of the OSM orchestration layer", spec: { type: "graph", title: "Orders, orchestration, tasks and runtime", filter: { types: ["order_type", "order_item_spec", "orchestration_process", "orchestration_sequence", "orchestration_stage", "fulfillment_step", "subprocess", "manual_task", "automation_task", "xquery", "role", "decomposition_rule", "ponr_policy", "system"] } } },
  { ask: "Fulfillment patterns as flows", spec: { type: "flow", title: "Fulfillment patterns" } },
  { ask: "What changed since the last approved spec?", spec: { type: "compare", title: "Approved spec vs current draft", compare: { kind: "spec", a: "v1", b: "draft" } } },
  { ask: "(Unsafe) Build me a custom HTML page", spec: { type: "html", title: "Custom page", html: "<script>alert(1)</script>" } },
];
export let exploreDraft = "";
export function screenExplore(c: Ctx): El {
  const r = c.room;
  let spec: any = null; try { spec = c.param ? JSON.parse(c.param) : null; } catch { spec = null; }
  const errs = spec ? Rules.validateView(spec) : [];
  const taRef = createRef<HTMLTextAreaElement>();
  // keyed by the view shown, so drawing a new view resets the text; typing is kept in exploreDraft across repaints
  const ta = h("textarea", { key: c.param || "", ref: taRef, rows: 7, "aria-label": "View spec JSON", value: exploreDraft || (spec ? JSON.stringify(spec, null, 2) : ""), oninput: (e: Event) => (exploreDraft = (e.target as HTMLTextAreaElement).value) });
  const draw = () => { try { const v = JSON.parse(taRef.current!.value); exploreDraft = ""; c.go("explore", JSON.stringify(v)); } catch { c.toast("That is not valid JSON.", true); } };
  return h("div", {}, header(c),
    headline("Ask for a custom view. The AI proposes it; this screen draws it from the room's own data.", "Views are read-only. The AI sends only a small JSON view spec — never HTML or code — and the server checks it against the view schema."),
    h("div", { class: "grid2" },
      sec("Ask", "Example requests", c.be.mode === "host" ? "Type in the Ask box above, or pick an example. The assistant answers with a view spec." : "Demo mode: each example shows the view spec the assistant would propose.",
        h("div", {}, PRESETS.map(p => h("button", { class: "suggest", onclick: () => { exploreDraft = ""; c.be.mode === "host" && !p.ask.startsWith("(") ? c.be.ask(`Propose an exploration view for ${r.room.name} using propose_view: ${p.ask}`).then(() => c.toast("Asked the assistant.")) : c.go("explore", JSON.stringify(p.spec)); } },
          h("b", {}, "› " + p.ask)))),
        r.views.length ? h("div", { style: "margin-top:16px" }, h("div", { class: "sec-label" }, "Saved views"), r.views.map(v => h("button", { class: "chip", style: "margin:0 6px 6px 0", onclick: () => c.go("explore", JSON.stringify({ type: v.type, title: v.title, ...(v.filter ? { filter: v.filter } : {}), ...(v.groupBy ? { groupBy: v.groupBy } : {}), ...(v.columns ? { columns: v.columns } : {}), ...(v.pattern ? { pattern: v.pattern } : {}), ...(v.compare ? { compare: v.compare } : {}) })) }, `${v.title} · ${v.savedBy}`))) : null),
      sec("View spec", spec ? (errs.length ? "Refused by validation" : "Valid view spec") : "No view yet", "Allowed: type (table, chart, graph, matrix, flow, compare), title, filter (types, statuses), groupBy, columns, pattern (flow), compare {kind, a, b}.",
        h("label", { class: "field" }, ta), errs.length ? h("div", { class: "why" }, errs.join(" ")) : null,
        h("div", { class: "btns" }, btn("Validate and draw", draw, "quiet"), spec && !errs.length ? btn("Save view to room", () => c.act("save_view", { spec })) : null))),
    spec && !errs.length ? h("div", { class: "card", style: "margin-top:28px" }, h("div", { class: "sec-label" }, "Exploration view"), h("h3", { style: "font:400 19px var(--serif);margin:0 0 12px" }, spec.title), renderView(c, spec)) : null);
}

export function renderView(c: Ctx, v: ViewSpec): El {
  const r = c.room;
  if (v.type === "flow") return flowView(c, v);
  if (v.type === "compare") return compareView(c, v);
  const ns = r.nodes.filter(n => (!v.filter?.types?.length || v.filter.types.includes(n.type)) && (!v.filter?.statuses?.length || v.filter.statuses.includes(n.status)));
  if (!ns.length) return h("p", { class: "empty" }, "No items match this view.");
  const key = (n: GNode) => (v.groupBy === "type" ? TYPE_LABEL[n.type] : (ITEM_STATUS[n.status] || [n.status])[0]);
  if (v.type === "table") return h("table", { class: "t" }, h("thead", {}, h("tr", {}, ["Item", "Type", "Status", "Evidence"].map(x => h("th", {}, x)))),
    h("tbody", {}, ns.map(n => h("tr", { class: "click", onclick: () => c.go("review", n.id) }, h("td", {}, n.label), h("td", {}, TYPE_LABEL[n.type]), h("td", {}, pill(n.status)), h("td", {}, n.ev.length ? n.ev.map(e => e.split("#")[1]).join("; ") : h("span", { class: "why" }, "none"))))));
  if (v.type === "chart") {
    const counts = new Map<string, { n: number; st?: string }>(); ns.forEach(n => { const k = key(n); counts.set(k, { n: (counts.get(k)?.n || 0) + 1, st: v.groupBy === "status" ? n.status : undefined }); });
    const rows = [...counts.entries()].sort((a, b) => b[1].n - a[1].n); const max = Math.max(...rows.map(x => x[1].n)); const W = 700, bh = 22;
    return s("svg", { class: "diagram", viewBox: `0 0 ${W} ${rows.length * (bh + 10) + 10}`, role: "img", "aria-label": v.title },
      rows.map(([k, o], i) => s("g", {}, s("text", { x: 150, y: 16 + i * (bh + 10), "text-anchor": "end", "font-size": 12, fill: "var(--text)" }, k),
        s("rect", { x: 160, y: 2 + i * (bh + 10), width: (o.n / max) * 480, height: bh, rx: 3, fill: o.st ? color(o.st) : "#2b7f9e" }),
        s("text", { x: 166 + (o.n / max) * 480, y: 17 + i * (bh + 10), "font-size": 12, fill: "var(--text)" }, String(o.n)))));
  }
  if (v.type === "matrix") {
    const rowsK = [...new Set(ns.map(n => TYPE_LABEL[n.type]))]; const colsK = [...new Set(ns.map(n => n.status))];
    return h("table", { class: "t" }, h("thead", {}, h("tr", {}, h("th", {}, "Type"), colsK.map(k => h("th", { class: "num" }, pill(k))))),
      h("tbody", {}, rowsK.map(rk => h("tr", {}, h("td", {}, rk), colsK.map(ck => { const n = ns.filter(x => TYPE_LABEL[x.type] === rk && x.status === ck).length; return h("td", { class: "num", style: n ? "" : "color:var(--text-3)" }, String(n)); })))));
  }
  // graph
  const groups: [string, string[]][] = [["Requirements", REQ_TYPES], ["Product specs", ["product_spec"]], ["Patterns & CFS", ["fulfillment_pattern", "cfs"]], ["RFS", ["rfs"]], ["Fulfillment", ["fulfillment_step"]], ["Resources & systems", ["resource_logical", "resource_physical", "network_entity", "system"]],
    ["Orchestration & runtime", MODEL_TYPES.filter(t => !["domain", "attribute", "product_spec", "cfs", "fulfillment_pattern", "rfs", "fulfillment_step", "resource_logical", "resource_physical", "network_entity", "system"].includes(t))]];
  const cols = groups.map(([t, ts]) => ({ title: t, nodes: ns.filter(n => ts.includes(n.type)).map(n => ({ id: n.id, label: n.label, status: n.status })) })).filter(cl => cl.nodes.length);
  const ids = new Set(ns.map(n => n.id));
  return h("div", {}, layered(cols, r.edges.filter(e => ids.has(e.from) && ids.has(e.to)), undefined, id => c.go("review", id)), statusLegend());
}
