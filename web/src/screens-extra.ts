import { Model } from "./model";
import { Rules, SETTLED } from "./rules";
import type { Room, Source } from "./rules";
import { ROOM_STATUS, askBox, btn, fmt, gated, h, pill, plural, sec } from "./ui";
import type { Ctx } from "./ui";
import { sourceDrawer } from "./screens-room";


import { uploadDrawer } from "./screens-intake";
import { peopleEditor, teamPanel } from "./screens-team";

// Remaining wireframe pieces: agent progress (p5, p24–p25), plan execution with Full Auto (p14–p18),
// report receipt and page viewer (p27–p28), email editor (p21), edit project (p23), evidence summary (p9),
// document menu, and small helpers shared by them.

// ---------- time helpers ----------
// Room timestamps are local time without a zone (server and demo alike), which Date parses as local.
export function parseT(t: string) { return new Date(t).getTime(); }
export function since(t: string) { return Math.max(0, Math.round((Date.now() - parseT(t)) / 1000)); }
export function dur(sec: number) { return sec < 60 ? `${sec}s` : sec < 3600 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`; }
// Elements with data-since show a live "Working for Ns"; main.ts ticks them every second.
export function liveSince(t: string, prefix = "Working for ") { return h("small", { class: "since", "data-since": t, "data-prefix": prefix }, prefix + dur(since(t))); }
export function tickSince() { document.querySelectorAll<HTMLElement>("[data-since]").forEach(el => (el.textContent = (el.dataset.prefix || "") + dur(since(el.dataset.since!)))); }

export function store<T>(key: string, fallback: T): T { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; } }
export function save(key: string, v: any) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable: keep in memory only */ } }

// ---------- agent progress panel ----------
export const STALE_SECONDS = 180;
export let progressOpen = store<boolean>("scd-progress-open", false);
export function agentBusy(r: Room, kinds?: string[]) { return !!r.progress && r.progress.status === "running" && (!kinds || kinds.includes(r.progress.kind)); }
export function progressPanel(c: Ctx, kinds?: string[]): HTMLElement | null {
  const p = c.room.progress; if (!p || (kinds && !kinds.includes(p.kind))) return null;
  const running = p.status === "running"; const stale = running && since(p.updated) > STALE_SECONDS;
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  const steps = h("ol", { class: "psteps" }, p.steps.map(st => h("li", { class: st.state },
    h("span", { class: "tick", "aria-hidden": "true" }, st.state === "done" ? "✓" : st.state === "failed" ? "!" : ""),
    h("span", {}, st.label), st.state === "active" && running && !stale ? liveSince(p.updated) : null)));
  const resume = async () => {
    if (c.be.mode === "host") { await c.be.ask(`Resume "${p.label}" in project room "${c.room.room.name}" from step ${p.done + 1} of ${p.total}. Keep reporting with report_progress.`); c.toast("Asked the assistant to resume."); }
    else c.toast("Demo mode: the simulated agent resumes on its own.");
  };
  const toggle = () => { progressOpen = !progressOpen; save("scd-progress-open", progressOpen); c.go(c.screen, c.param); };
  return h("div", { class: `progress card ${p.status}`, role: "status", "aria-live": "polite" },
    h("div", { class: "top" }, h("span", { class: `spin ${running && !stale ? "on" : ""}`, "aria-hidden": "true" }),
      h("div", { style: "flex:1" }, h("b", {}, p.label),
        h("div", { class: "meta" }, running ? (stale ? `No update for ${dur(since(p.updated))}` : `${p.done} of ${p.total} steps`) : p.status === "done" ? `Completed · ${p.total} steps` : `${p.status} · ${p.done} of ${p.total} steps`,
          running && !stale ? " · " : "", running && !stale ? liveSince(p.started) : null, p.detail ? ` · ${p.detail}` : "")),
      h("button", { class: "linkish", onclick: toggle, "aria-expanded": progressOpen }, progressOpen ? "Hide progress" : "Show progress")),
    h("div", { class: "bar" }, h("i", { class: p.status === "done" ? "good" : stale ? "warn" : "", style: `width:${pct}%` })),
    progressOpen ? steps : null,
    stale || p.status === "paused" ? h("div", { class: "btns" }, btn("Resume activity", resume, "quiet")) : null);
}

// ---------- plan execution (Start / Full Auto / follow-up) ----------
export function planRunPanel(c: Ctx): HTMLElement {
  const r = c.room; const run = r.plan.run; const why = Rules.planGate(r).filter(w => !w.startsWith("Plan is already"));
  const allDone = r.plan.tasks.length > 0 && r.plan.tasks.every(t => t.status === "done");
  const adjust = btn("Adjust plan details?", () => planChangeDrawer(c), "linkish");
  if (run?.status === "running") return h("div", { class: "card runbox" },
    h("div", { class: "sec-label" }, run.mode === "full_auto" ? "Full Auto run" : "Step-by-step run"),
    h("p", { class: "meta" }, `Started by ${run.startedBy} · `, liveSince(run.startedAt, "running for ")),
    progressPanel(c, ["executing"]) || h("p", { class: "note" }, "Waiting for the assistant to pick up the first task…"),
    approvedAdjustments(r));
  // a completed run with tasks reopened since (a rework or a retry) offers Start again
  if (allDone) return h("div", { class: "card runbox done" },
    h("div", { class: "top" }, h("span", { class: "okmark", "aria-hidden": "true" }, "✓"), h("div", {}, h("b", {}, `Resolution plan v${r.plan.version} completed`),
      h("div", { class: "meta" }, run?.finishedAt ? `Finished ${fmt(run.finishedAt)}${run.startedAt ? ` · took ${dur(Math.max(0, Math.round((parseT(run.finishedAt) - parseT(run.startedAt)) / 1000)))}` : ""}` : "Every task output is approved."))),
    approvedAdjustments(r),
    h("div", { class: "btns" }, btn("Open handoff", () => c.go("handoff"), "solid")),
    h("div", { class: "sec-label", style: "margin-top:16px" }, "Follow-up"), askBox(c, "Ask a follow-up question about this run"));
  const mode = store<string>("scd-run-mode", "full_auto");
  const radios = ([["full_auto", "Full Auto", "Approve every input package now; the assistant runs each task and validated outputs are accepted. A failure stops the run."],
    ["step", "Step by step", "You approve each input package and review each output yourself."]] as [string, string, string][]).map(([v, l, d]) =>
    h("label", { class: `radio ${mode === v ? "on" : ""}` }, h("input", { type: "radio", name: "runmode", value: v, checked: mode === v, onchange: () => { save("scd-run-mode", v); c.go("plan", c.param); } }), h("div", {}, h("b", {}, l), h("small", {}, d))));
  const start = async () => {
    const m = store<string>("scd-run-mode", "full_auto");
    if (!(await c.act("start_plan", { mode: m }))) return;
    if (c.be.mode === "host" && m === "full_auto") await c.be.ask(`Run plan v${r.plan.version} of project room "${r.room.name}" in Full Auto: call next_task, execute it with its capability skill, call submit_task_output, and repeat until next_task reports nothing left. Report each step with report_progress. Stop on the first failure and tell me why.`);
  };
  const blocked = run?.status === "stopped" ? h("p", { class: "why" }, `The last run stopped: ${run.reason || "a task failed"}. Reopen the failed task, then start again.`) : null;
  return h("div", { class: "card runbox" },
    h("div", { class: "sec-label" }, r.plan.status === "approved" ? `Plan v${r.plan.version} approved` : `Start plan v${r.plan.version}`),
    h("p", { class: "meta" }, r.plan.status === "approved" ? "Choose how the remaining tasks run." : "Starting is your approval of this plan version. Nothing runs before you press Start."),
    blocked, h("div", { class: "radios" }, radios),
    h("div", { style: "margin-top:12px" }, gated(r.plan.status === "approved" ? "Start" : `Approve and start plan v${r.plan.version}`, r.plan.status === "approved" ? [] : why, start)),
    h("div", { class: "btns" }, r.plan.status === "approved" ? null : btn("Approve only", () => c.act("approve_plan"), "quiet", why.length > 0, why.join(" ")), adjust),
    changeRequests(r));
}
export function approvedAdjustments(r: Room) {
  const pk = r.plan.run?.packages || []; if (!pk.length) return null;
  return h("details", { class: "adjust" }, h("summary", {}, `Approved input adjustments (${pk.length})`),
    h("ul", {}, pk.map(id => { const t = r.plan.tasks.find(x => x.id === id); return h("li", {}, `${id} · ${t?.title || ""} — input package approved at Start by ${r.plan.run!.startedBy}`); })));
}
export function changeRequests(r: Room) {
  const cr = r.plan.changeRequests || []; if (!cr.length) return null;
  return h("div", { style: "margin-top:12px" }, h("div", { class: "sec-label" }, "Requested changes"),
    cr.map(x => h("div", { class: "item" }, h("div", { class: "meta" }, `${x.actor} · ${fmt(x.t)}`), h("p", {}, x.text))));
}
export function planChangeDrawer(c: Ctx) {
  const r = c.room; const ta = h("textarea", { rows: 4, placeholder: "e.g. Split T3 so router configuration runs separately for provider-managed routers" }) as HTMLTextAreaElement;
  const send = async () => {
    const res = await c.callRaw("request_plan_change", { text: ta.value }); c.toast(res.message, !res.ok); if (!res.ok) return; c.setRoom(res.room); c.close();
    if (c.be.mode === "host") await c.be.ask(`A reviewer asked for a change to plan v${r.plan.version} in project room "${r.room.name}": "${ta.value.trim()}". Propose a revised plan with propose_plan.`);
  };
  c.drawer("Adjust plan details", h("div", {}, h("div", { class: "bubble" }, h("b", {}, r.plan.goal), h("ul", { style: "margin:8px 0 0;padding-left:18px" }, r.plan.tasks.map(t => h("li", {}, `${t.id} · ${t.title}${t.deps.length ? ` (after ${t.deps.join(", ")})` : ""}`)))),
    h("label", { class: "field" }, h("span", {}, "What should change?"), ta),
    h("p", { class: "note" }, "The planning agent proposes a new plan version. The current version stays as it is until you approve the new one.")),
    h("div", { class: "btns" }, btn("Send to planning agent", send, "solid"), btn("Cancel", () => c.close(), "quiet")));
}

// ---------- report pages, receipt and downloads ----------
export interface RPage { title: string; md: string; body: () => HTMLElement }
export function mdTable(head: string[], rows: string[][]) { const esc = (x: string) => String(x ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  return `| ${head.join(" | ")} |\n| ${head.map(() => "---").join(" | ")} |\n` + rows.map(r => `| ${r.map(esc).join(" | ")} |`).join("\n") + "\n"; }
export function domTable(head: string[], rows: string[][]) { return h("table", { class: "t" }, h("thead", {}, h("tr", {}, head.map(x => h("th", {}, x)))), h("tbody", {}, rows.map(r => h("tr", {}, r.map(x => h("td", {}, x)))))); }
export function reportPages(r: Room): RPage[] {
  const { spec, excluded } = Rules.spec(r); const P: RPage[] = [];
  const page = (title: string, intro: string, head: string[], rows: string[][]) => P.push({ title, md: `## ${title}\n\n${intro}\n\n${rows.length ? mdTable(head, rows) : "_None._\n"}`,
    body: () => h("div", {}, h("p", {}, intro), rows.length ? domTable(head, rows) : h("p", { class: "empty" }, "None.")) });
  page("Summary", `${r.room.name} — ${(r.room.purpose || "OSM cartridge preparation").replace(/\.$/, "")}.`, ["Field", "Value"], [
    ["Status", (ROOM_STATUS[r.room.status] || [r.room.status])[0]], ["Owner", r.room.owner], ["Scope", r.room.scope.join(", ")], ["Lifecycle", r.room.lifecycle || "—"], ["Release", r.room.release || "—"],
    ["Plan", `v${r.plan.version} · ${r.plan.status}${r.plan.approvedBy ? ` by ${r.plan.approvedBy}` : ""}`], ["Baseline", r.baseline.status === "approved" ? `v${r.baseline.version} by ${r.baseline.approvedBy}` : "Not approved"],
    ["Handoff", r.handoff.released ? `Released by ${r.handoff.releasedBy}` : "Not released"], ["Items in spec / held back", `${spec["x-scd"].traceability.length} / ${excluded.length}`], ["Workspace mode", spec["x-scd"].initiative.workspaceMode], ["spec.json format", spec.schema]]);
  page("Source documents", "Every document is kept with its checksum; superseded and withdrawn versions stay on record.", ["ID", "Document", "Version", "Checksum", "Status"],
    r.sources.map(s => [s.id, s.title, s.version, s.checksum, s.status]));
  page("Interpretations", "Service-flow interpretations and who confirmed them.", ["ID", "Headline", "Version", "Status", "Steps"],
    r.interpretations.map(i => [i.id, i.headline, `v${i.version}`, i.status.replace(/_/g, " "), i.steps.map(s => s.label + (s.deps.length ? ` (after ${s.deps.join(", ")})` : "")).join("; ")]));
  page("Findings and decisions", "Gaps found in the sources, with the answer or rationale that closed each one.", ["ID", "Finding", "Status", "Answer / rationale"],
    r.findings.map(f => [f.id, f.title, f.status.replace(/_/g, " "), f.answer || f.rationale || "—"]));
  page("Execution", `Plan v${r.plan.version}: ${r.plan.goal}`, ["Task", "Title", "Capability", "Status", "Output"],
    r.plan.tasks.map(t => [t.id, t.title, t.capability, t.status.replace(/_/g, " "), t.output || "—"]));
  page("Traceability", "Each item in spec.json and the source evidence behind it.", ["Item", "Evidence"],
    (spec["x-scd"].traceability as any[]).map(x => [`${x.item} · ${x.entity}`, (x.evidence || []).join(", ") || "human rationale"]));
  return P;
}
export function reportMarkdown(r: Room) {
  const v = r.report?.version; const draft = r.baseline.status !== "approved";
  return `# ${r.room.name} — cartridge preparation report${v ? ` (v${v})` : ""}\n\n${draft ? "**DRAFT — NOT APPROVED**\n\n" : ""}Generated ${r.report?.generatedAt || new Date().toISOString().slice(0, 19)}${r.report?.by ? ` by ${r.report.by}` : ""}.\n\n` + reportPages(r).map(p => p.md).join("\n");
}
export function artifactFiles(r: Room): [string, string][] {
  const { spec } = Rules.spec(r); const draft = r.baseline.status !== "approved";
  const evidence = { room: r.room.id, sources: r.sources.map(s => ({ id: s.id, title: s.title, version: s.version, checksum: s.checksum, status: s.status })),
    items: r.nodes.filter(n => SETTLED.includes(n.status)).map(n => ({ id: n.id, label: n.label, status: n.status, evidence: n.ev })) };
  const validation = { room: r.room.id, validation: r.handoff.validation, bundleId: r.handoff.bundleId, checksum: r.handoff.checksum,
    gates: { baseline: Rules.baselineGate(r), release: Rules.releaseGate(r) } };
  void validation;
  const prev = (r.specHistory || []).slice(-1)[0];
  return [[draft ? "DRAFT-NOT-APPROVED-spec.json" : "spec.json", JSON.stringify(spec, null, 2)], ["report.md", reportMarkdown(r)], ["evidence-manifest.json", JSON.stringify({ ...evidence, manifests: r.manifestLog || [] }, null, 2)],
    ["validation-report.json", JSON.stringify(Model.validateSpec(r, spec), null, 2)], ["plan.json", JSON.stringify(r.plan, null, 2)], ["audit.jsonl", r.audit.map(a => JSON.stringify(a)).join("\n") + "\n"],
    ...(prev ? [[`changes-since-v${prev.version}.json`, JSON.stringify(Model.diffSpec(prev.spec, spec), null, 2)] as [string, string]] : []),
    ...(r.workspace ? [["workspace-baseline.json", JSON.stringify({ path: r.workspace.path, fingerprint: r.workspace.fingerprint, counts: r.workspace.counts, incremental: Model.incremental(r) }, null, 2)] as [string, string]] : [])];
}
// Minimal store-only zip writer (no compression), so the download needs no library.
export const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function zip(files: [string, string][]): Blob {
  const enc = new TextEncoder(); const parts: Uint8Array[] = []; const central: Uint8Array[] = []; let off = 0;
  const d = new Date(); const dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff, dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
  for (const [name, text] of files) {
    const nm = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30)); [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, dt, 2], [12, dd, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, nm.length, 2], [28, 0, 2]]
      .forEach(([o, v, n]) => n === 4 ? lh.setUint32(o, v, true) : lh.setUint16(o, v, true));
    const ch = new DataView(new ArrayBuffer(46)); [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, dt, 2], [14, dd, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, nm.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]]
      .forEach(([o, v, n]) => n === 4 ? ch.setUint32(o, v, true) : ch.setUint16(o, v, true));
    parts.push(new Uint8Array(lh.buffer), nm, data); central.push(new Uint8Array(ch.buffer), nm); off += 30 + nm.length + data.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0); const end = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, files.length, 2], [10, files.length, 2], [12, size, 4], [16, off, 4], [20, 0, 2]].forEach(([o, v, n]) => n === 4 ? end.setUint32(o, v, true) : end.setUint16(o, v, true));
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type: "application/zip" });
}
export function downloadBlob(name: string, blob: Blob) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }

export let reportPage = 0;
export function reportReceipt(c: Ctx): HTMLElement {
  const r = c.room; const pages = reportPages(r); reportPage = Math.min(reportPage, pages.length - 1); const p = pages[reportPage];
  const draft = r.baseline.status !== "approved"; const base = `${r.room.id}${draft ? "-DRAFT" : ""}`;
  const regen = async () => {
    if (!(await c.act("regenerate_report"))) return;
    if (c.be.mode === "host") await c.be.ask(`The report for project room "${c.room.room.name}" was regenerated (version ${c.room.report?.version}). Summarise what changed since the previous version.`);
  };
  const go = (d: number) => { reportPage = (reportPage + d + pages.length) % pages.length; c.go("handoff", c.param); };
  return h("div", { class: "receipt-wrap" },
    h("div", { class: "card receipt" },
      h("div", { class: "top" }, h("span", { class: "okmark", "aria-hidden": "true" }, r.report ? "✓" : "◇"),
        h("div", { style: "flex:1" }, h("b", {}, r.report ? `Report v${r.report.version} generated` : "Report not generated yet"),
          h("div", { class: "meta" }, r.report ? `${fmt(r.report.generatedAt)} · ${r.report.by} · ${pages.length} pages · ${draft ? "draft content" : "approved content"}` : "Pages below are built live from the room; Regenerate records a numbered version.")),
        btn(r.report ? "Regenerate" : "Generate report", regen, "quiet")),
      h("div", { class: "btns" }, btn("Download report", () => downloadBlob(`report-${base}.md`, new Blob([reportMarkdown(r)], { type: "text/markdown" })), "quiet"),
        btn("Download all artifacts", () => { const files = artifactFiles(r); downloadBlob(`artifacts-${base}.zip`, zip(files)); c.toast(`Downloaded ${files.length} files as one zip.`); }, "solid"))),
    h("div", { class: "report pages" },
      h("div", { class: `banner ${draft ? "" : "ok"}` }, h("span", {}, `Page ${reportPage + 1} of ${pages.length} · ${p.title}`),
        h("span", { class: "pager light" }, h("button", { onclick: () => go(-1), "aria-label": "Previous page" }, "‹"), h("button", { onclick: () => go(1), "aria-label": "Next page" }, "›"),
          h("button", { onclick: () => downloadBlob(`report-${base}-p${reportPage + 1}.md`, new Blob([p.md], { type: "text/markdown" })), "aria-label": "Download this page", title: "Download this page" }, "⤓"))),
      h("div", { class: "in" }, draft ? h("div", { class: "draft-mark", style: "margin-bottom:10px" }, "DRAFT — NOT APPROVED") : null, h("h3", { style: "font:400 22px var(--serif);margin:0 0 10px" }, p.title), p.body()),
      h("div", { class: "thumbs" }, pages.map((pg, i) => h("button", { class: i === reportPage ? "on" : "", onclick: () => { reportPage = i; c.go("handoff", c.param); } }, `${i + 1}. ${pg.title}`)))));
}

// ---------- email editor (p21) ----------
export function emailEditor(c: Ctx) {
  const r = c.room; const files = artifactFiles(r).map(f => f[0]);
  const st = { attach: new Set(files.filter(f => !f.endsWith(".jsonl") && f !== "plan.json")), preview: false };
  const inp = (v: string, label: string) => h("input", { value: v, "aria-label": label, placeholder: label === "To" ? "name@company.example" : "" }) as HTMLInputElement;
  const to = inp((r.room.participants || []).length ? "project-team@company.example" : "", "To"), cc = inp("", "Cc"), bcc = inp("", "Bcc");
  const subj = inp(`${r.room.name} — COM generation inputs ready`, "Subject");
  const showCc = { v: false };
  const ed = h("div", { class: "editor", contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-label": "Message" },
    h("p", {}, "Project team,"), h("p", {}, r.baseline.status === "approved" ? `${r.room.name} has completed input review under plan v${r.plan.version} and baseline v${r.baseline.version}.` : `${r.room.name} has completed plan v${r.plan.version}. The requirement baseline is still awaiting approval, so the attached spec is a draft.`),
    h("p", {}, "The attached bundle contains spec.json, the evidence manifest, the validation report and the generation report. COM workspace generation, cartridge builds and deployment remain separate stages."),
    h("p", {}, r.user.name));
  const cmd = (k: string, v?: string) => { ed.focus(); try { document.execCommand(k, false, v); } catch { /* unsupported in this browser */ } };
  const tool = (label: string, title: string, on: () => void) => h("button", { type: "button", title, "aria-label": title, onmousedown: (e: Event) => e.preventDefault(), onclick: on }, label);
  const toolbar = h("div", { class: "toolbar" }, tool("B", "Bold", () => cmd("bold")), tool("I", "Italic", () => cmd("italic")), tool("U", "Underline", () => cmd("underline")),
    tool("•", "Bulleted list", () => cmd("insertUnorderedList")), tool("1.", "Numbered list", () => cmd("insertOrderedList")),
    tool("🔗", "Link selected address", () => { const sel = (window.getSelection()?.toString() || "").trim(); if (/^https?:\/\/\S+$/.test(sel)) cmd("createLink", sel); else c.toast("Select a web address (https://…) in the message first."); }), tool("⌫", "Clear formatting", () => cmd("removeFormat")));
  const chips = h("div", { class: "attach" });
  const body = h("div", {});
  const row = (l: string, el: HTMLElement, extra?: HTMLElement) => h("div", { class: "erow" }, h("span", {}, l), el, extra || null);
  const draw = () => {
    chips.replaceChildren(...files.filter(f => st.attach.has(f)).map(f => h("span", { class: "chip" }, "📎 ", f, h("button", { "aria-label": `Remove ${f}`, onclick: () => { st.attach.delete(f); draw(); } }, "×"))),
      ...(files.some(f => !st.attach.has(f)) ? [h("select", { "aria-label": "Add attachment", onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; if (v) { st.attach.add(v); draw(); } } },
        h("option", { value: "" }, "+ Attach"), files.filter(f => !st.attach.has(f)).map(f => h("option", { value: f }, f)))] : []));
    if (st.preview) body.replaceChildren(h("div", { class: "card", style: "padding:10px 14px;margin-bottom:12px" },
      ([["To", to.value || "—"], ...(cc.value ? [["Cc", cc.value]] : []), ...(bcc.value ? [["Bcc", bcc.value]] : []), ["Subject", subj.value]] as string[][]).map(([k, v]) => h("div", {}, h("span", { class: "meta" }, k + " "), v))),
      (() => { const pv = ed.cloneNode(true) as HTMLElement; pv.removeAttribute("contenteditable"); pv.removeAttribute("role"); pv.className = "report in"; pv.setAttribute("style", "padding:16px;border-radius:8px"); return pv; })(), h("div", { class: "attach" }, [...st.attach].map(f => h("span", { class: "chip" }, "📎 ", f))));
    else body.replaceChildren(row("To", to, showCc.v ? undefined : h("button", { class: "linkish", onclick: () => { showCc.v = true; draw(); } }, "Cc Bcc")),
      ...(showCc.v ? [row("Cc", cc), row("Bcc", bcc)] : []), row("Subject", subj), toolbar, ed, chips);
  };
  const valid = () => { const all = [to.value, cc.value, bcc.value].join(",").split(/[,;]/).map(x => x.trim()).filter(Boolean);
    const bad = all.filter(x => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)); return !to.value.trim() ? "Add at least one recipient." : bad.length ? `Not an email address: ${bad.join(", ")}` : ""; };
  const send = async () => {
    const err = valid(); if (err) { c.toast(err, true); return; }
    const text = ed.innerText.trim();
    c.close();
    if (c.be.mode === "host") { await c.be.ask(`Send this email with my mail connector, after showing me the final draft.\nTo: ${to.value}${cc.value ? `\nCc: ${cc.value}` : ""}${bcc.value ? `\nBcc: ${bcc.value}` : ""}\nSubject: ${subj.value}\nAttachments from project room "${r.room.name}": ${[...st.attach].join(", ")}\n\n${text}`); c.toast("Draft handed to the assistant — it asks before sending."); }
    else c.toast("Demo mode: no email is sent.");
  };
  const previewBtn = btn("Preview", () => { st.preview = !st.preview; (previewBtn as HTMLButtonElement).textContent = st.preview ? "Edit" : "Preview"; draw(); }, "quiet");
  draw();
  c.sheet("New message", "COM generation inputs ready", body, h("div", { class: "btns", style: "justify-content:flex-end" }, btn("Discard", () => c.close(), "quiet"), previewBtn, btn("Send", send, "solid")));
}

// ---------- edit project and delete (p23) ----------
export function editProjectDrawer(c: Ctx) {
  const r = c.room.room;
  const f = (label: string, el: HTMLElement) => h("label", { class: "field" }, h("span", {}, label), el);
  const name = h("input", { value: r.name }) as HTMLInputElement, owner = h("input", { value: r.owner }) as HTMLInputElement;
  const desc = h("textarea", { rows: 3 }, r.description || r.purpose || "") as HTMLTextAreaElement;
  const life = h("select", {}, ["Draft", "Active", "On hold", "Closed"].map(x => h("option", { value: x, selected: (r.lifecycle || "Active") === x }, x))) as HTMLSelectElement;
  const rel = h("input", { value: r.release || "", placeholder: "e.g. 2026.4" }) as HTMLInputElement;
  const base = h("input", { value: r.workspaceBaseline || "", placeholder: "e.g. COM workspace 7.4.1" }) as HTMLInputElement;
  const parts = h("input", { value: (r.participants || []).join(", "), placeholder: "Names, comma separated" }) as HTMLInputElement;
  const jira = h("input", { value: (r.jiraRefs || []).join(", "), placeholder: "e.g. SCD-104, SCD-221" }) as HTMLInputElement;
  const split = (s: string) => s.split(",").map(x => x.trim()).filter(Boolean);
  const confirm = h("input", { placeholder: r.name, "aria-label": "Type the project name to confirm" }) as HTMLInputElement;
  const del = btn("Delete project", async () => {
    const res = await c.callRaw("delete_room", { confirm_name: confirm.value }); c.toast(res.message, !res.ok); if (res.ok) c.setRoom(res.room, "home");
  }, "danger", true);
  confirm.addEventListener("input", () => ((del as HTMLButtonElement).disabled = confirm.value.trim() !== r.name));
  const saveIt = async () => { if (await c.act("update_room", { name: name.value, owner: owner.value, description: desc.value, lifecycle: life.value, release: rel.value, workspace_baseline: base.value, participants: split(parts.value), jira_refs: split(jira.value) })) c.close(); };
  c.drawer("Edit project", h("div", {},
    f("Project name", name), f("Owner", owner), f("Description", desc), h("div", { class: "grid2 tight" }, f("Lifecycle stage", life), f("Target release", rel)),
    f("Workspace baseline", base), f("Participants", parts), f("Jira references", jira),
    peopleEditor(c), teamPanel(c),
    h("div", { class: "danger-zone" }, h("b", {}, "Delete project"), h("p", { class: "note" }, "The project folder moves to the trash folder and can be restored from there. Only an approver can delete. Type the project name to confirm."), confirm, del)),
    h("div", { class: "btns" }, btn("Save changes", saveIt, "solid"), btn("Cancel", () => c.close(), "quiet")));
}

// ---------- evidence summary (p9) ----------
export function evidenceSummary(c: Ctx): HTMLElement {
  const r = c.room; const nodes = r.nodes.filter(n => !["rejected", "not_applicable"].includes(n.status));
  const rows = r.sources.map(sr => { const used = nodes.filter(n => n.ev.some(e => e.split("#")[0] === sr.id)); const ok = used.filter(n => SETTLED.includes(n.status)).length;
    return h("tr", { class: "click", onclick: () => sourceDrawer(c, sr) }, h("td", {}, h("b", {}, sr.title), h("div", { class: "note" }, `${sr.id} · ${sr.version}`)), h("td", { class: "num" }, String(sr.sections.length)),
      h("td", { class: "num" }, String(used.length)), h("td", { class: "num" }, String(ok)), h("td", { class: "num" }, String(used.length - ok)),
      h("td", { class: "num" }, sr.status === "extracted" ? pill("approved") : h("span", { class: `pill ${sr.status === "withdrawn" ? "red" : "outline"}` }, sr.status))); });
  const none = nodes.filter(n => !n.ev.length); const multi = nodes.filter(n => new Set(n.ev.map(e => e.split("#")[0])).size > 1).length;
  return sec("Evidence summary", `${plural(nodes.length, "item")} trace to ${plural(r.sources.length, "source document")}.`, `${multi} item(s) are corroborated by more than one document; ${none.length} rely on human rationale only.`,
    h("table", { class: "t" }, h("thead", {}, h("tr", {}, h("th", {}, "Document"), h("th", { class: "num" }, "Sections"), h("th", { class: "num" }, "Items cited"), h("th", { class: "num" }, "Reviewed"), h("th", { class: "num" }, "Pending"), h("th", { class: "num" }, "Status"))),
      h("tbody", {}, rows, none.length ? h("tr", {}, h("td", {}, h("b", {}, "No source evidence"), h("div", { class: "note" }, none.slice(0, 4).map(n => n.label).join(", ") + (none.length > 4 ? "…" : ""))), h("td", { class: "num" }, "—"),
        h("td", { class: "num" }, String(none.length)), h("td", { class: "num" }, String(none.filter(n => SETTLED.includes(n.status)).length)), h("td", { class: "num" }, String(none.filter(n => !SETTLED.includes(n.status)).length)), h("td", {})) : null)));
}

// ---------- document ⋯ menu ----------
export function closeMenus() { document.querySelectorAll(".menu").forEach(m => m.remove()); }
document.addEventListener("click", e => { if (!(e.target as HTMLElement).closest?.(".menu, .dots")) closeMenus(); });
export function docMenu(c: Ctx, sr: Source, anchor: HTMLElement) {
  closeMenus(); const live = !["superseded", "withdrawn"].includes(sr.status); const busy = agentBusy(c.room);
  const item = (label: string, on: () => void, disabled = false, title?: string) => h("button", { role: "menuitem", disabled, title, onclick: () => { closeMenus(); on(); } }, label);
  const m = h("div", { class: "menu", role: "menu" }, item("View details", () => sourceDrawer(c, sr)),
    item("Upload new version", () => uploadDrawer(c, sr), !live || busy, busy ? "Wait until the agent finishes." : !live ? "Only the current version can be replaced." : undefined),
    item("Withdraw document", () => withdrawDrawer(c, sr), !live));
  const b = anchor.getBoundingClientRect(); m.style.top = `${b.bottom + window.scrollY + 4}px`; m.style.left = `${Math.max(8, b.right + window.scrollX - 190)}px`;
  document.body.appendChild(m); (m.querySelector("button:not([disabled])") as HTMLElement | null)?.focus();
}
export function withdrawDrawer(c: Ctx, sr: Source) {
  const r = c.room; const only = r.nodes.filter(n => n.ev.length && n.ev.every(e => e.split("#")[0] === sr.id) && !["rejected", "not_applicable"].includes(n.status));
  const ta = h("textarea", { rows: 3, placeholder: "Why is this document withdrawn? (required)" }) as HTMLTextAreaElement;
  c.drawer(`Withdraw ${sr.title}`, h("div", {}, h("p", {}, "The document stays on record with its checksum, but stops counting as evidence."),
    only.length ? h("div", { class: "bubble" }, h("b", {}, `${plural(only.length, "item")} rely only on this document and will need re-review:`), h("ul", { style: "margin:6px 0 0;padding-left:18px" }, only.slice(0, 8).map(n => h("li", {}, n.label)))) : h("p", { class: "note" }, "No item relies only on this document."),
    h("label", { class: "field" }, h("span", {}, "Rationale"), ta)),
    h("div", { class: "btns" }, btn("Withdraw", async () => { if (await c.act("withdraw_source", { source_id: sr.id, rationale: ta.value })) c.close(); }, "danger"), btn("Cancel", () => c.close(), "quiet")));
}

// ---------- connectivity example (capture drawer) ----------
export const CONNECTIVITY_EXAMPLE = `# Business connectivity — example requirements

## 1 Scope
Business Internet orders for single-site customers. Each order carries one access line and one managed or customer router.

## 2 Service fulfillment flow
Orders go through access provisioning, router configuration and service activation.
Access provisioning and router configuration may run in parallel. Activation starts only when access is ready and the router is reachable.

## 3 Router ownership
Routers are either provider-managed or customer-managed. Configuration is skipped for customer-managed routers; activation then only checks reachability.

## 4 Exceptions
If access provisioning fails, the order is held and the customer contact is notified. Router configuration retries twice before raising a fallout task.

## 5 Inventory
Each access line is recorded as a logical resource in inventory, linked to the physical port it uses.
`;
export function connectivityExampleFile() { return new File([CONNECTIVITY_EXAMPLE], "business-connectivity-example.md", { type: "text/markdown" }); }

// ---------- dismissed priority actions and side panel ----------
export function dismissedKey(r: Room) { return `scd-dismissed-${r.room.id}`; }
export function isDismissed(r: Room, title: string) { return store<string[]>(dismissedKey(r), []).includes(title); }
export function dismiss(r: Room, title: string) { save(dismissedKey(r), [...new Set([...store<string[]>(dismissedKey(r), []), title])]); }
export function undismissAll(r: Room) { save(dismissedKey(r), []); }
export function panelCollapsed() { return store<boolean>("scd-panel-collapsed", false); }
export function setPanelCollapsed(v: boolean) { save("scd-panel-collapsed", v); }

// ---------- voice input for the ask box ----------
export function micButton(inp: HTMLInputElement, c: Ctx) {
  const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const b = h("button", { class: "mic", "aria-label": SR ? "Dictate" : "Voice input is not available in this browser", title: SR ? "Dictate" : "Voice input is not available in this browser", disabled: !SR }, "🎙") as HTMLButtonElement;
  if (!SR) return b;
  let rec: any = null;
  b.onclick = () => {
    if (rec) { rec.stop(); return; }
    try { rec = new SR(); } catch { c.toast("Voice input could not start.", true); return; }
    rec.lang = navigator.language || "en-US"; rec.interimResults = true;
    const start = inp.value;
    rec.onresult = (e: any) => { inp.value = (start ? start + " " : "") + Array.from(e.results).map((x: any) => x[0].transcript).join(""); };
    rec.onerror = (e: any) => c.toast(e.error === "not-allowed" ? "Microphone access was refused." : "Voice input stopped.", true);
    rec.onend = () => { rec = null; b.classList.remove("on"); inp.focus(); };
    b.classList.add("on"); rec.start();
  };
  return b;
}
