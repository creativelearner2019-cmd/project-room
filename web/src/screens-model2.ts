import { h, s } from "./vdom";
import type { El } from "./vdom";
import { createRef } from "preact";
import { Model } from "./model";
import { Rules } from "./rules";
import type { GNode, Task, ViewSpec } from "./rules";
import { TYPE_LABEL, btn, color, fmt, pill, plural, sec } from "./ui";
import type { Ctx } from "./ui";

import { downloadBlob } from "./screens-extra";

// Screens for the model and handoff pieces: ontology checks, validation report, version comparison,
// rework on a baseline copy, existing-vs-proposed (workspace baseline), stored manifests, and the
// flow and compare exploration views.

// ---------- ontology checks (room screen, item detail)
export function ontologyPanel(c: Ctx): El {
  const r = c.room; const all = Model.checkModel(r); const blocking = all.filter((v: any) => v.severity === "blocking");
  const settled = Model.checkModel(r, true).filter((v: any) => v.severity === "blocking");
  const byShape = new Map<string, any[]>(); all.forEach((v: any) => byShape.set(v.shape, [...(byShape.get(v.shape) || []), v]));
  const shapeDesc = (id: string) => Model.ONTOLOGY.shapes.find((s: any) => s.id === id)?.description || (id === "SH-LINK-TYPE" ? "Every link is an ontology relation between the right item types." : id);
  return sec("Model completeness", all.length ? `${plural(blocking.length, "blocking rule")} and ${plural(all.length - blocking.length, "warning")} across the design.` : "The design satisfies every ontology rule.",
    `SCD ontology ${Model.ONTOLOGY.version}, aligned with TM Forum SID. ${settled.length ? `${plural(settled.length, "rule")} fail on approved content, which blocks the baseline.` : "Approved content passes; blocking findings on unreviewed items are fixed during review."}`,
    all.length ? h("div", {}, [...byShape.entries()].map(([shape, vs]) => h("details", { class: "adjust", open: vs[0].severity === "blocking" && byShape.size < 4 },
      h("summary", {}, h("span", { class: `pill ${vs[0].severity === "blocking" ? "red" : "amber"}`, style: "margin-right:8px" }, vs[0].severity === "blocking" ? "Blocking" : "Warning"), `${shapeDesc(shape)} (${vs.length})`),
      h("ul", {}, vs.slice(0, 30).map((v: any) => h("li", {}, v.item ? h("a", { onclick: () => c.go("review", v.item) }, v.label) : null, v.item ? " — " : "", v.message.replace(`${v.label}: `, "")))),
      vs.length > 30 ? h("p", { class: "note" }, `…and ${vs.length - 30} more.`) : null))) : h("p", { class: "empty" }, "No findings."));
}
export function itemOntology(c: Ctx, n: GNode): El | null {
  const vs = Model.checkModel(c.room).filter((v: any) => v.item === n.id);
  const cls = Model.CLASSES[n.type]; const props = Object.entries(n.props || {});
  const links = c.room.edges.filter(e => e.from === n.id || e.to === n.id);
  return h("div", {},
    h("div", { class: "sec-label", style: "margin-top:14px" }, "Ontology"),
    h("p", { class: "note" }, `${cls?.label || n.type}${cls?.sid ? ` · SID ${cls.sid.match}${cls.sid.entity ? ` ${cls.sid.entity}` : ""}` : ""} · generator name ${Model.nameOf(n)}${n.type === "product_spec" || n.type === "cfs" ? ` · domain ${new Model.Graph(c.room).domainOf(n) || "—"}` : ""}`),
    props.length ? h("table", { class: "t" }, h("tbody", {}, props.map(([k, v]) => h("tr", {}, h("td", {}, k), h("td", {}, String(v)))))) : null,
    links.length ? h("p", { class: "note" }, links.slice(0, 12).map(e => { const o = c.room.nodes.find(x => x.id === (e.from === n.id ? e.to : e.from)); const rel = e.rel ? Model.ONTOLOGY.relations.find((x: any) => x.id === e.rel)?.label : null;
      return `${e.from === n.id ? "" : "← "}${rel || `“${e.type}” (not an ontology relation)`}${e.qualifier ? ` (${e.qualifier})` : ""} ${o?.label ?? ""}`; }).join(" · ")) : null,
    vs.map((v: any) => h("p", { class: v.severity === "blocking" ? "why" : "note" }, `${v.severity === "blocking" ? "Blocking" : "Warning"}: ${v.message.replace(`${n.label}: `, "")}`)));
}

// ---------- validation report (handoff)
export function validationCard(c: Ctx): El {
  const r = c.room; const spec = Rules.spec(r).spec; const live = Model.validateSpec(r, spec);
  const stored = r.handoff.report; const same = stored && stored.specFingerprint === live.specFingerprint;
  const names: Record<string, string> = { schema: "Generator schema", crossReferences: "Cross-references", mandatory: "Mandatory content", ontology: "Ontology rules", incremental: "Incremental update" };
  return sec("Validation", live.passed ? "spec.json passes every check." : `spec.json fails ${plural(Object.values(live.checks).filter((x: any) => !x.passed).length, "check")}.`,
    `${Model.SPEC_FORMAT} · fingerprint ${live.specFingerprint}${stored ? ` · last handoff run ${same ? "matches this content" : `was on ${stored.specFingerprint} (content changed since)`}` : " · the handoff task has not run yet"}`,
    h("table", { class: "t" }, h("tbody", {}, Object.entries(live.checks).filter(([k, v]: any) => k !== "incremental" || v.applies).map(([k, v]: any) => h("tr", {},
      h("td", { style: "width:36%" }, h("b", {}, names[k] || k)),
      h("td", {}, v.passed ? h("span", { class: "pill green" }, "Passed") : h("span", { class: "pill red" }, `${v.errors.length} problem${v.errors.length === 1 ? "" : "s"}`),
        v.errors.length ? h("ul", { class: "errs" }, v.errors.slice(0, 6).map((e: string) => h("li", {}, e)), v.errors.length > 6 ? h("li", { class: "note" }, `…${v.errors.length - 6} more`) : null) : null,
        v.warnings?.length ? h("details", { class: "adjust" }, h("summary", {}, `${plural(v.warnings.length, "warning")}`), h("ul", {}, v.warnings.slice(0, 20).map((w: string) => h("li", {}, w)))) : null))))),
    h("p", { class: "note" }, `Counts: ${Object.entries(live.counts).map(([k, v]) => `${k} ${v}`).join(", ")}.`),
    h("div", { class: "btns" }, btn("Download validation report", () => downloadBlob(`validation-report-${r.room.id}.json`, new Blob([JSON.stringify(live, null, 2)], { type: "application/json" })), "quiet")));
}

// ---------- version comparison (handoff, explore)
export function diffTable(c: Ctx, d: any, kind: string): El {
  const n = d.added.length + d.removed.length + d.changed.length;
  if (!n) return h("p", { class: "empty" }, "No differences.");
  if (kind === "source") return h("table", { class: "t" }, h("thead", {}, h("tr", {}, ["Change", "Location", "Text"].map(x => h("th", {}, x)))),
    h("tbody", {}, [...d.added.map((x: any) => h("tr", {}, h("td", {}, h("span", { class: "pill green" }, "Added")), h("td", {}, x.loc), h("td", {}, x.text))),
      ...d.removed.map((x: any) => h("tr", {}, h("td", {}, h("span", { class: "pill red" }, "Removed")), h("td", {}, x.loc), h("td", {}, x.text))),
      ...d.changed.map((x: any) => h("tr", {}, h("td", {}, h("span", { class: "pill amber" }, "Changed")), h("td", {}, x.loc), h("td", {}, h("div", { class: "before" }, x.before), h("div", {}, x.after))))]));
  return h("div", {}, h("p", { class: "note" }, Object.entries(d.sections).map(([s, v]: any) => `${s}: +${v.added} −${v.removed} ~${v.changed}`).join(" · ")),
    h("table", { class: "t" }, h("thead", {}, h("tr", {}, ["Change", "Section", "Entity", "Fields"].map(x => h("th", {}, x)))),
      h("tbody", {}, [...d.added.map((x: any) => ["Added", "green", x]), ...d.removed.map((x: any) => ["Removed", "red", x]), ...d.changed.map((x: any) => ["Changed", "amber", x])].slice(0, 200).map(([l, cl, x]: any) =>
        h("tr", {}, h("td", {}, h("span", { class: `pill ${cl}` }, l)), h("td", {}, x.section), h("td", {}, x.key), h("td", {}, (x.fields || []).join(", ")))))));
}
export let cmpA = "", cmpB = "draft";
export function versionCard(c: Ctx): El {
  const r = c.room; const hist = r.specHistory || [];
  const opts = [...hist.map(x => `v${x.version}`), "draft"];
  if (!opts.includes(cmpA)) cmpA = hist.length ? `v${hist[hist.length - 1].version}` : "draft";
  if (!opts.includes(cmpB)) cmpB = "draft";
  if (cmpA === cmpB && hist.length) cmpA = `v${hist[hist.length - 1].version}`;
  const get = (v: string) => v === "draft" ? Rules.spec(r).spec : hist.find(x => `v${x.version}` === v)!.spec;
  const pick = (val: string, set: (v: string) => void, label: string) => h("select", { "aria-label": label, onchange: (e: Event) => { set((e.target as HTMLSelectElement).value); c.go("handoff", c.param); } },
    opts.map(o => h("option", { value: o, selected: o === val }, o === "draft" ? "Current draft" : `${o} · ${fmt(hist.find(x => `v${x.version}` === o)!.approvedAt)}`)));
  const d = Model.diffSpec(get(cmpA), get(cmpB));
  return sec("Versions", hist.length ? `${plural(hist.length, "approved spec version")} on record.` : "No approved version yet.", "Every baseline approval keeps an exact copy of spec.json; compare any two, or a version with the current draft.",
    hist.length ? h("div", {}, h("div", { class: "cmp" }, pick(cmpA, v => (cmpA = v), "From version"), h("span", {}, "→"), pick(cmpB, v => (cmpB = v), "To version")), diffTable(c, d, "spec"))
      : h("p", { class: "empty" }, "Approve the baseline to record v1; later approvals can then be compared."));
}

// ---------- rework on a copy of the baseline
export function reworkCard(c: Ctx): El | null {
  const r = c.room; const open = (r.reworks || []).find(w => w.status === "open"); const past = (r.reworks || []).filter(w => w.status !== "open");
  if (!open && r.baseline.status !== "approved" && !past.length) return null;
  if (open) {
    const taRef = createRef<HTMLTextAreaElement>(); const ta = { get value() { return taRef.current!.value; } };
    const left = r.plan.tasks.filter(t => open.tasks.includes(t.id) && t.status !== "done").map(t => t.id);
    return sec("Rework", `${open.id} is open: ${open.reason}`, `Opened by ${open.openedBy} on ${fmt(open.openedAt)} on a copy of baseline v${open.baselineVersion} (${open.copySha}). Tasks redone: ${open.tasks.join(", ")}.`,
      h("p", {}, left.length ? `Still to finish: ${left.join(", ")}. Run them from the plan board.` : "Every reworked task is done. Accept the rework to approve a new baseline version, or discard it to return to the copy."),
      h("label", { class: "field" }, h("span", {}, "Rationale"), h("textarea", { ref: taRef, rows: 2, placeholder: "Rationale (required)" })),
      h("div", { class: "btns" }, btn("Accept rework", () => c.act("close_rework", { decision: "accept", rationale: ta.value }), "solid", left.length > 0, left.length ? `Finish ${left.join(", ")} first.` : undefined),
        btn("Discard and restore baseline", () => c.act("close_rework", { decision: "discard", rationale: ta.value }), "danger"), btn("Open plan board", () => c.go("plan"), "quiet")));
  }
  const reasonRef = createRef<HTMLTextAreaElement>(); const reason = h("textarea", { ref: reasonRef, rows: 2, placeholder: "What must the rework fix?" });
  const boxes = r.plan.tasks.map(t => { const ref = createRef<HTMLInputElement>(); return { t, ref, cb: h("input", { ref, type: "checkbox", value: t.id }) }; });
  return sec("Rework", r.baseline.status === "approved" ? "Fix something after approval without touching the approved baseline." : "Past reworks",
    "A rework runs on a copy of the approved baseline. The tasks you pick and everything downstream of them are redone; discarding restores the copy exactly.",
    r.baseline.status === "approved" ? h("div", {}, h("label", { class: "field" }, h("span", {}, "Reason"), reason),
      h("div", { class: "field" }, h("span", {}, "Tasks to redo"), h("div", { class: "chips" }, boxes.map(b => h("label", { class: "chip" }, b.cb, ` ${b.t.id} · ${b.t.title}`)))),
      h("div", { class: "btns" }, btn("Open rework", () => c.act("open_rework", { reason: reasonRef.current!.value, task_ids: boxes.filter(b => b.ref.current!.checked).map(b => b.t.id) }), "quiet", !Rules.has(r, "approver"), Rules.has(r, "approver") ? undefined : "Only an approver can open a rework."))) : null,
    past.length ? h("div", { style: "margin-top:10px" }, past.map(w => h("p", { class: "note" }, `${w.id} ${w.status} by ${w.closedBy} on ${fmt(w.closedAt)}: ${w.reason} — “${w.rationale}”`))) : null);
}

// ---------- existing workspace vs proposed design (service fulfillment)
export function workspaceCompare(c: Ctx): El {
  const r = c.room;
  if (!r.workspace) {
    const pathRef = createRef<HTMLInputElement>(); const path = h("input", { ref: pathRef, placeholder: "/path/to/output-root or workspace folder", "aria-label": "Workspace folder" });
    const imp = async (p: string) => {
      if (c.be.mode === "host" && p !== "sample") { await c.be.ask(`Import the Design Studio workspace at ${p} into project room "${r.room.name}" with import_workspace, then summarise new, changed and untouched entities.`); c.toast("Asked the assistant to import it."); return; }
      await c.act("import_workspace", { path: p });
    };
    return sec("Existing vs proposed", "Net-new workspace: there is no baseline to compare with.", "Import an existing Design Studio workspace to treat this design as an incremental update; spec.json then records new, changed and untouched entities.",
      c.be.mode === "host" ? h("div", { class: "compose" }, path, btn("Import workspace", () => imp(pathRef.current!.value.trim()), "solid")) : null,
      c.be.mode === "demo" ? h("div", { class: "btns" }, btn("Use the sample OSM COM workspace", () => imp("sample"), "quiet")) : null);
  }
  const inc = Model.incremental(r); const ws = r.workspace;
  const label: Record<string, [string, string]> = { new: ["New", "teal"], changed: ["Changed", "amber"], unchanged: ["Unchanged", "outline"] };
  const rows = [...inc.rows].sort((a: any, b: any) => ["changed", "new", "unchanged"].indexOf(a.change) - ["changed", "new", "unchanged"].indexOf(b.change));
  return sec("Existing vs proposed", `${inc.counts.new} new, ${inc.counts.changed} changed, ${inc.counts.unchanged} unchanged; ${inc.counts.untouched} existing entities untouched.`,
    `Baseline: ${ws.path} · ${ws.counts.projects} projects, ${ws.counts.entities} entities · ${ws.fingerprint} · imported ${fmt(ws.importedAt)} by ${ws.importedBy}`,
    inc.collisions.length ? h("div", { class: "why" }, inc.collisions.map((x: any) => `${x.name} is new as a ${Model.CLASSES[x.class].label} but exists as a ${Model.CLASSES[x.existing].label} (${x.path}).`).join(" ")) : null,
    ws.problems.length ? h("details", { class: "adjust" }, h("summary", {}, `${plural(ws.problems.length, "structural problem")} in the workspace`), h("ul", {}, ws.problems.map(p => h("li", {}, p)))) : null,
    h("table", { class: "t" }, h("thead", {}, h("tr", {}, ["Change", "Type", "Name", "In workspace"].map(x => h("th", {}, x)))),
      h("tbody", {}, rows.map((x: any) => h("tr", { class: "click", onclick: () => c.go("review", x.item) }, h("td", {}, h("span", { class: `pill ${label[x.change][1]}` }, label[x.change][0])),
        h("td", {}, TYPE_LABEL[x.class] || x.class), h("td", {}, x.name, x.fields?.length ? h("div", { class: "note" }, `differs: ${x.fields.join(", ")}`) : null), h("td", { class: "note" }, x.path || "—"))))),
    inc.untouched.length ? h("details", { class: "adjust" }, h("summary", {}, `${inc.untouched.length} existing entities this design does not touch`),
      h("p", { class: "note" }, inc.untouched.slice(0, 120).map((u: any) => `${u.name} (${TYPE_LABEL[u.class] || u.class})`).join(", ") + (inc.untouched.length > 120 ? "…" : ""))) : null,
    h("p", { class: "note" }, "Untouched entities stay as they are; removing one needs an explicit decision in the review queue."),
    h("div", { class: "btns" }, c.be.mode === "demo" ? btn("Re-import sample", () => c.act("import_workspace", { path: "sample" }), "quiet") : btn("Re-import", () => c.be.ask(`Re-import the Design Studio workspace at ${ws.path} into project room "${r.room.name}" with import_workspace.`).then(() => c.toast("Asked the assistant.")), "quiet")));
}

// ---------- stored manifest (package drawer)
export function manifestBlock(c: Ctx, t: Task): El {
  const r = c.room; const m = t.manifest; const drift = Model.manifestDrift(r, t);
  const inputs = m ? m.inputs : Model.manifestInputs(r, t);
  return h("div", {},
    m ? h("table", { class: "t" }, h("tbody", {}, ([["Manifest", m.id], ["Digest", m.digest], ["Approved by", `${m.approvedBy} · ${fmt(m.approvedAt)}`], ["Plan", `v${m.planVersion}`], ["Capability", m.capability]] as [string, string][])
      .map(([k, v]) => h("tr", {}, h("td", {}, k), h("td", {}, v))))) : h("p", { class: "note" }, `Preview — digest ${Model.manifestDigest(inputs)}. Approving writes this manifest once; it cannot change afterwards.`),
    drift.length ? h("div", { class: "why" }, `Inputs changed since approval: ${drift.join("; ")}. The task cannot run until a new package is approved.`) : null,
    h("p", { class: "note" }, `${inputs.items.length} approved items · ${inputs.links.length} approved links · ${inputs.sourceRefs.length} sources · upstream ${inputs.upstreamOutputs.map((u: any) => `${u.task}: ${u.output ?? "pending"}`).join(", ") || "none"}`),
    h("details", { class: "adjust" }, h("summary", {}, "Manifest contents"), h("pre", { class: "code", tabindex: 0, role: "region", "aria-label": "Manifest contents" }, JSON.stringify(inputs, null, 2).slice(0, 4000))));
}

// ---------- flow and compare exploration views
export function flowView(c: Ctx, v: ViewSpec): El {
  const r = c.room; const g = new Model.Graph(r);
  const pats = g.of("fulfillment_pattern").filter((p: any) => !v.pattern || p.id === v.pattern);
  if (!pats.length) return h("p", { class: "empty" }, v.pattern ? `No fulfillment pattern ${v.pattern}.` : "No fulfillment patterns yet.");
  return h("div", {}, pats.map((p: any) => {
    const steps = g.stepsOf(p.id).filter((n: any) => !v.filter?.statuses?.length || v.filter.statuses.includes(n.status));
    const sysOf = (n: any) => g.targets(n.id, "executes_on|publishes_to").map((x: string) => g.nodes[x].label);
    return h("div", { class: "flowrow" }, h("div", { class: "meta" }, h("b", {}, p.label), ` · ${Model.nameOf(p)} · `, pill(p.status)),
      steps.length ? h("ol", { class: "flow" }, steps.map((n: any) => h("li", { onclick: () => c.go("review", n.id), style: `border-color:${color(n.status)}` }, h("b", {}, n.label), h("small", {}, sysOf(n).join(", ") || "no system yet"))))
        : h("p", { class: "why" }, "No functions in this pattern."));
  }));
}
export function compareView(c: Ctx, v: ViewSpec): El {
  const res = (() => {
    const r = c.room; const k = v.compare!;
    if (k.kind === "spec") { const get = (x: string) => x === "draft" ? Rules.spec(r).spec : r.specHistory?.find(s => `v${s.version}` === x)?.spec; const A = get(k.a), B = get(k.b);
      return A && B ? Model.diffSpec(A, B) : null; }
    const A = r.sources.find(s => s.id === k.a), B = r.sources.find(s => s.id === k.b); return A && B ? Model.diffSections(A.sections, B.sections) : null;
  })();
  return res ? diffTable(c, res, v.compare!.kind) : h("p", { class: "why" }, `Nothing to compare: ${v.compare!.a} or ${v.compare!.b} does not exist in this room.`);
}
