import { h, s } from "./vdom";
import type { El } from "./vdom";
import { cloneElement, createRef } from "preact";
import { CLOSED, Rules } from "./rules";
import type { GNode, IStep, Interp } from "./rules";
import { TYPE_LABEL, btn, evidenceBlock, fmt, gated, header, headline, pill, plural, sec } from "./ui";
import type { Ctx } from "./ui";
import { wrap } from "./screens-model";
import { evidenceSummary, progressPanel } from "./screens-extra";
import { itemOntology } from "./screens-model2";
import { searchBox } from "./screens-team";

// Review queue (wireframe p7–p12): interpretation card with flow, correction drawer, item queue with evidence and decisions.

// Branching flow: steps placed in columns by dependency depth; parallel steps stack in one column.
export function interpFlow(steps: IStep[]) {
  const depth = new Map<string, number>();
  const d = (st: IStep): number => { if (depth.has(st.id)) return depth.get(st.id)!; depth.set(st.id, 0); const v = st.deps.length ? 1 + Math.max(...st.deps.map(x => d(steps.find(y => y.id === x) || st))) : 0; depth.set(st.id, v); return v; };
  steps.forEach(d);
  const cols: IStep[][] = []; steps.forEach(st => (cols[depth.get(st.id)!] ||= []).push(st));
  const bw = 176, bh = 40, gy = 14, maxRows = Math.max(1, ...cols.map(c => c.length)), H = maxRows * (bh + gy) + 10;
  const W = Math.max(840, cols.length * (bw + 40)), gap = cols.length > 1 ? (W - 40 - bw * cols.length) / (cols.length - 1) : 0;
  const pos = new Map<string, { x: number; y: number }>();
  cols.forEach((col, ci) => col.forEach((st, ri) => pos.set(st.id, { x: 20 + ci * (bw + gap), y: 5 + ri * (bh + gy) + ((maxRows - col.length) * (bh + gy)) / 2 })));
  const fill: Record<string, string> = { ok: "#2b6f86", warn: "#5f6f80", accent: "#c4690f" };
  return s("svg", { class: "diagram", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Interpreted service flow" },
    s("defs", {}, s("marker", { id: "ia", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto" }, s("path", { d: "M0 0L10 5L0 10z", fill: "#8aa0b8" }))),
    steps.flatMap(st => st.deps.filter(x => pos.has(x)).map(dp => { const a = pos.get(dp)!, b = pos.get(st.id)!; const x1 = a.x + bw, y1 = a.y + bh / 2, x2 = b.x - 2, y2 = b.y + bh / 2;
      return s("path", { d: `M${x1} ${y1}C${x1 + gap / 2} ${y1} ${x2 - gap / 2} ${y2} ${x2} ${y2}`, fill: "none", stroke: "#8aa0b8", "stroke-dasharray": st.state === "accent" || st.state === "warn" ? "3 3" : null, "marker-end": "url(#ia)" }); })),
    steps.map(st => { const p = pos.get(st.id)!;
      return s("g", {}, s("rect", { x: p.x, y: p.y, width: bw, height: bh, rx: 4, fill: fill[st.state] || fill.ok, stroke: st.state === "warn" ? "#e1a03a" : "none" }),
        s("rect", { x: p.x + 6, y: p.y + 9, width: 22, height: 22, rx: 3, fill: "rgba(255,255,255,.18)" }),
        s("text", { x: p.x + 34, y: p.y + 17, "font-size": 10.5, "font-weight": 600, fill: "#fff" }, wrap(st.label, 22)[0]),
        s("text", { x: p.x + 34, y: p.y + 31, "font-size": 9.5, fill: "rgba(255,255,255,.75)" }, wrap(st.sub, 26)[0]), s("title", {}, `${st.label} — ${st.sub}`)); }));
}

export let interpIdx = 0;
export function interpretationCard(c: Ctx) {
  const r = c.room; const its = r.interpretations;
  if (!its.length) return h("div", { class: "doccard" }, h("div", { class: "in" }, h("p", { class: "empty" }, "No interpretation yet. The interpretation agent proposes one after the documents are extracted.")));
  interpIdx = Math.min(interpIdx, its.length - 1);
  const it = its[interpIdx]; const src = r.sources.find(x => x.id === it.source);
  const why = Rules.interpretationGate(r); if (it.status === "revision_requested") why.push("A correction is waiting for the revised interpretation.");
  const confirmed = it.status === "confirmed"; const revising = it.status === "revision_requested";
  const page = (d: number) => { interpIdx = (interpIdx + d + its.length) % its.length; c.go("review", c.param); };
  return h("div", { class: "doccard" },
    h("header", {}, h("span", {}, "▤ ", src?.title || it.source),
      h("span", { class: "pager" }, its.length > 1 ? h("button", { onclick: () => page(-1), "aria-label": "Previous interpretation" }, "‹") : null, `${interpIdx + 1} of ${its.length}`,
        its.length > 1 ? h("button", { onclick: () => page(1), "aria-label": "Next interpretation" }, "›") : null, confirmed ? pill("approved") : null)),
    h("div", { class: "in" },
      h("div", { class: "meta" }, `${it.agent} · ${confirmed ? "Confirmed" : revising ? "Revising after your correction" : "Awaiting confirmation"}${it.version > 1 ? ` · version ${it.version}` : ""}`),
      h("h3", { style: "font:400 18px var(--serif);margin:10px 0 2px" }, it.headline),
      h("div", { class: "meta" }, it.subline),
      h("div", { style: "margin:22px 0 6px" }, interpFlow(it.steps)),
      h("div", { class: "kv" }, it.fields.map(f => h("div", { class: f.state === "warn" ? "warn" : "" }, h("b", {}, f.key), h("span", {}, f.value)))),
      h("div", { class: "meta", style: "margin-top:6px" }, h("b", {}, "Source context"), h("div", {}, it.context), src ? h("div", {}, `${src.title} · ${src.sections.map(x => x.loc).join(", ")}`) : null),
      it.revisionNote ? h("p", { class: "note" }, it.revisionNote) : null),
    h("footer", {},
      it.corrections.length || it.history.length ? btn(`Correction history (${it.corrections.length})`, () => correctionDrawer(c, it, true), "quiet") : null,
      confirmed ? h("span", { class: "meta" }, "Changes now go through the review queue.") : btn("Correct interpretation", () => correctionDrawer(c, it)),
      confirmed ? null : btn("Confirm interpretation →", () => c.act("confirm_interpretation", { interp_id: it.id }), "quiet", why.length > 0, why.join(" "))),
    !confirmed && why.length ? h("div", { class: "why", style: "padding:0 18px 12px;text-align:right" }, why.join(" ")) : null);
}

// Correction drawer (wireframe p11–p12): the interpretation, the conversation so far, and a composer.
export function correctionDrawer(c: Ctx, it: Interp, readOnly = false) {
  const src = c.room.sources.find(x => x.id === it.source);
  const thread: El[] = [h("div", { class: "bubble" }, h("b", {}, src?.title || it.source), h("ul", { style: "margin:8px 0;padding-left:18px" }, (it.history[0]?.fields || it.fields).map(f => h("li", {}, `${f.key}: ${f.value}`))),
    h("p", { style: "margin:0" }, "What should change about the sequence, dependencies, or router ownership?"))];
  it.corrections.forEach((cr, i) => {
    thread.push(h("div", { class: "bubble me" }, cr.text, h("div", { class: "note" }, `${cr.actor}${cr.t ? " · " + fmt(cr.t) : ""}`)));
    const rev = it.history[i + 1] || (i === it.corrections.length - 1 && it.status !== "revision_requested" ? it : null);
    if (rev) thread.push(h("div", { class: "bubble" }, h("b", {}, `Revised to version ${(rev as any).version ?? it.version}`), h("p", { style: "margin:6px 0 0" }, rev.headline),
      h("ul", { style: "margin:6px 0 0;padding-left:18px" }, rev.fields.map(f => h("li", {}, `${f.key}: ${f.value}`)))));
    else if (i === it.corrections.length - 1) thread.push(h("div", { class: "bubble" }, h("i", {}, "The interpretation agent is revising it…")));
  });
  const ref = createRef<HTMLTextAreaElement>(); const ta = { get value() { return ref.current!.value; }, set value(v: string) { ref.current!.value = v; } };
  const send = async () => { const text = ta.value; const res = await c.callRaw("correct_interpretation", { text, interp_id: it.id }); c.toast(res.message, !res.ok); if (!res.ok) return; c.setRoom(res.room);
    if (c.be.mode === "host") await c.be.ask(`A reviewer corrected interpretation ${it.id} in project room "${res.room.room.name}": "${text.trim()}". Revise it with propose_interpretation (interp_id ${it.id}), keeping source references.`); };
  c.drawer("Correct Interpretation", h("div", {}, thread,
    readOnly || it.status === "confirmed" ? null : h("button", { class: "suggest", onclick: () => (ta.value = "Run access provisioning and router configuration in parallel; skip configuration for customer-managed routers.") },
      h("b", {}, "› Run parallel work; skip customer-managed routers"), h("span", {}, "Clarify dependencies and the router ownership exception."))),
    readOnly || it.status === "confirmed" ? undefined : h("div", {}, h("div", { class: "compose" }, h("textarea", { ref, rows: 3, placeholder: "Describe the sequence, prerequisites, or exceptions" }), btn("Send", send, "solid")),
      h("div", { class: "note" }, "Your correction is saved as human rationale. The interpretation agent then proposes a revised version for confirmation.")));
}

export const QUEUE_ST = ["proposed", "inferred", "conflict", "incomplete", "rework", "impacted"];

export function screenReview(c: Ctx): El {
  const r = c.room;
  const filter = c.param && c.param.startsWith("f:") ? c.param.slice(2) : "pending";
  const list = r.nodes.filter(n => filter === "all" || (filter === "pending" ? QUEUE_ST.includes(n.status) : n.status === filter));
  const selId = c.param && !c.param.startsWith("f:") ? c.param : list[0]?.id;
  const sel = r.nodes.find(n => n.id === selId);
  const pending = r.nodes.filter(n => QUEUE_ST.includes(n.status));
  const queue = h("div", { class: "card" },
    h("div", { class: "chips", style: "margin-bottom:10px" }, (["pending", "conflict", "incomplete", "inferred", "approved", "all"]).map(f =>
      h("button", { class: `chip ${f === filter ? "on" : ""}`, onclick: () => c.go("review", "f:" + f) }, f === "pending" ? `To review (${pending.length})` : f[0].toUpperCase() + f.slice(1)))),
    list.length ? h("table", { class: "t" }, h("thead", {}, h("tr", {}, h("th", {}, "Item"), h("th", {}, "Type"), h("th", { class: "num" }, "Confidence"), h("th", { class: "num" }, "Status"))),
      h("tbody", {}, list.map(n => h("tr", { class: `click ${n.id === selId ? "sel" : ""}`, onclick: () => c.go("review", n.id) },
        h("td", {}, h("b", {}, n.label), h("div", { class: "note" }, n.id)), h("td", {}, TYPE_LABEL[n.type]), h("td", { class: "num" }, n.confidence !== undefined ? `${Math.round(n.confidence * 100)}%` : "—"), h("td", { class: "num" }, pill(n.status))))))
      : h("p", { class: "empty" }, "Nothing in this filter."));
  return h("div", {}, header(c), searchBox(c), progressPanel(c, ["validating", "extracting", "interpreting"]),
    interpretationCard(c),
    headline(pending.length ? `${plural(pending.length, "item")} wait${pending.length === 1 ? "s" : ""} for review before they can enter spec.json.` : "Every item has been reviewed.",
      "AI-extracted content stays Proposed until an authorised person decides. Rejections, conditions and exceptions need a rationale."),
    h("div", { class: "grid2" }, sec("Review queue", "Items from the knowledge graph", "Select an item to see its evidence, rationale and downstream impact.", queue),
      sel ? itemDetail(c, sel) : h("div", {})),
    r.sources.length ? h("div", { style: "margin-top:24px" }, evidenceSummary(c)) : null);
}

export function itemDetail(c: Ctx, n: GNode) {
  const r = c.room;
  const down = Rules.downstream(r, n.id).map(id => r.nodes.find(x => x.id === id)!).filter(Boolean);
  const blocking = r.findings.filter(f => f.affects.includes(n.id) && !CLOSED.includes(f.status));
  const hist = r.audit.filter(a => a.target === n.id);
  const selRef = createRef<HTMLSelectElement>(), taRef = createRef<HTMLTextAreaElement>();
  const sel = h("select", { ref: selRef }, ([["approve", "Approve"], ["approve_conditions", "Approve with conditions"], ["reject", "Reject"], ["rework", "Return for rework"], ["not_applicable", "Not applicable"], ["annotate", "Add note only"]] as [string, string][]).map(([v, l]) => h("option", { value: v }, l)));
  const ta = h("textarea", { ref: taRef, rows: 3, placeholder: "Rationale, conditions or note (required except for a plain approval)" });
  const canDecide = Rules.has(r, "reviewer") || Rules.has(r, "approver");
  // keyed by item: picking another item starts a fresh decision form
  return cloneElement(sec("Item under review", n.label, `${TYPE_LABEL[n.type]} · ${n.id}`,
    h("div", { class: "card" },
      h("div", { style: "display:flex;gap:8px;align-items:center;margin-bottom:8px" }, pill(n.status), n.confidence !== undefined ? h("span", { class: "meta" }, `AI confidence ${Math.round(n.confidence * 100)}%`) : null),
      n.rationale ? h("p", { style: "margin:0 0 10px" }, h("b", {}, "Agent rationale: "), n.rationale) : null,
      n.conditions ? h("p", {}, h("b", {}, "Conditions: "), n.conditions) : null,
      h("div", { class: "sec-label" }, "Source evidence"), evidenceBlock(r, n.ev),
      itemOntology(c, n),
      blocking.length ? h("div", { class: "why" }, `Open findings: ${blocking.map(f => `${f.id} ${f.title}`).join("; ")}. Resolve them before approving.`) : null,
      h("div", { class: "sec-label", style: "margin-top:14px" }, "Downstream impact"),
      down.length ? h("div", { class: "chips" }, down.map(d => h("button", { class: "chip", onclick: () => c.go("review", d.id) }, `${d.label}`))) : h("p", { class: "empty" }, "No downstream items."),
      h("div", { class: "sec-label", style: "margin-top:14px" }, "Decision"),
      h("label", { class: "field" }, sel), h("label", { class: "field" }, h("span", {}, "Rationale"), ta),
      gated("Record decision", canDecide ? [] : ["You need the reviewer or approver role."], async () => { await c.act("review_item", { item_id: n.id, decision: selRef.current!.value, rationale: taRef.current!.value }); }),
      hist.length ? h("div", { style: "margin-top:14px" }, h("div", { class: "sec-label" }, "Review history"), hist.map(a => h("p", { class: "note" }, `${fmt(a.t)} · ${a.actor}: ${a.action} (${a.from} → ${a.to})${a.rationale ? ` — “${a.rationale}”` : ""}`))) : null,
      h("div", { class: "btns" }, btn("Show in graph", () => c.go("graph", n.id), "quiet")))), { key: n.id });
}
