import { Rules } from "./rules";

import { TYPE_LABEL, btn, fmt, openQuestions } from "./ui";
import { h } from "./vdom";
import type { El } from "./vdom";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Ctx } from "./ui";
import { sourceDrawer } from "./screens-room";


// People and roles (approved roles.json), team sharing through git, and room search.

export const ROLE_NAMES: [string, string][] = [["viewer", "Viewer"], ["reviewer", "Reviewer"], ["approver", "Approver"], ["release_authority", "Release authority"], ["technical_lead", "Technical lead"]];

export function rolesBanner(c: Ctx): El | null {
  const p = (c.room as any).rolesProblem;
  return p ? h("div", { class: "why banner-warn", role: "alert" }, `Roles are suspended: ${p} Nobody can approve until an approver restores the last approved roles.json (for example with git) or saves the people list again.`) : null;
}

export function peopleEditor(c: Ctx): El { return h(PeopleEditor, { c }); }

export function teamPanel(c: Ctx): El { return h(TeamPanel, { c }); }
/** Sync with team from the project room header: commit, pull and push. A conflict opens Edit project, where it is resolved. */
export async function syncFromHeader(c: Ctx, onConflict: () => void) {
  const res: any = await c.callRaw("sync_room", {});
  c.toast(res.message, !res.ok); if (res.room) c.setRoom(res.room, undefined, true);
  if (res.conflict) onConflict();
}

export let searchQ = "";
export function searchBox(c: Ctx): El { return h(SearchBox, { c }); }

function PeopleEditor({ c }: { c: Ctx }) {
  const r = c.room; const rv = (r as any).roles; const me = r.user;
  const [rows, setRows] = useState(() => r.people.map(p => ({ ...p, logins: [...((p as any).logins || [])], roles: [...p.roles] })));
  const nm = useRef<HTMLInputElement>(null), lg = useRef<HTMLInputElement>(null), why = useRef<HTMLTextAreaElement>(null);
  return h("div", { class: "team" },
    h("div", { class: "sec-label", style: "margin-top:18px" }, "People and roles"),
    h("p", { class: "note" }, rv ? `Approved roles.json version ${rv.version} · ${rv.approvedBy} · ${fmt(rv.approvedAt)} · ${rv.digest}` : "No approved roles file yet."),
    h("table", { class: "t" }, h("thead", {}, h("tr", {}, ["Person", "Logins", "Roles", ""].map(x => h("th", {}, x)))), h("tbody", {}, rows.map((p, i) => h("tr", { key: p.id },
      h("td", {}, h("input", { defaultValue: p.name, "aria-label": `Name of ${p.name}`, oninput: (e: Event) => (p.name = (e.target as HTMLInputElement).value) }),
        h("div", { class: "note" }, `${p.id}${p.id === me.id ? " · you" : ""}`)),
      h("td", {}, h("input", { defaultValue: p.logins.join(", "), "aria-label": `Logins of ${p.name}`, disabled: p.id === me.id, oninput: (e: Event) => (p.logins = (e.target as HTMLInputElement).value.split(",").map(x => x.trim()).filter(Boolean)) })),
      h("td", {}, h("div", { class: "chips" }, ROLE_NAMES.map(([k, l]) => h("label", { class: "chip" }, h("input", { type: "checkbox", defaultChecked: (p.roles as string[]).includes(k), disabled: p.id === me.id,
        onchange: (e: Event) => { p.roles = ((e.target as HTMLInputElement).checked ? [...p.roles, k] : p.roles.filter(x => x !== k)) as typeof p.roles; } }), ` ${l}`)))),
      h("td", {}, p.id === me.id ? null : h("button", { class: "linkish", onclick: () => setRows(rows.filter((_, j) => j !== i)), "aria-label": `Remove ${p.name}` }, "Remove")))))),
    h("div", { class: "compose", style: "margin-top:8px" }, h("input", { ref: nm, placeholder: "Name" }), h("input", { ref: lg, placeholder: "Login (as the AI host signs in)" }), btn("Add person", () => {
      const n = nm.current!.value.trim(), l = lg.current!.value.trim(); if (!n) return c.toast("Give a name.", true);
      setRows([...rows, { id: "u-" + (l || n.toLowerCase().replace(/[^a-z0-9]+/g, "-")), name: n, logins: l ? [l] : [], roles: ["reviewer"] } as any]); nm.current!.value = lg.current!.value = ""; }, "quiet")),
    h("label", { class: "field" }, h("span", {}, "Rationale"), h("textarea", { ref: why, rows: 2, placeholder: "Why do people or roles change? (required)" })),
    h("p", { class: "note" }, "Only an approver can save; nobody can change their own roles. Every saved version is recorded in the audit log, and a roles.json edited outside the app suspends all roles."),
    h("div", { class: "btns" }, btn("Save people and roles", () => c.act("update_roles", { people: rows, rationale: why.current!.value }), "quiet", !Rules.has(r, "approver"), Rules.has(r, "approver") ? undefined : "Only an approver can change roles.")));
}
function TeamPanel({ c }: { c: Ctx }) {
  const g: any = (c.room as any).git || { repo: false };
  const [out, setOut] = useState<El | null>(null);
  const sync = async (resolve = "") => {
    const res: any = await c.callRaw("sync_room", resolve ? { resolve } : {});
    c.toast(res.message, !res.ok); if (res.room) c.setRoom(res.room, undefined, true);
    if (res.conflict) setOut(h("div", {}, h("div", { class: "why" }, res.message), h("div", { class: "btns" }, btn("Keep my version", () => sync("ours"), "quiet"), btn("Take theirs", () => sync("theirs"), "quiet"))));
  };
  const hist = async () => { const res: any = await c.callRaw("room_history", { limit: 15 });
    setOut(res.history?.length ? h("table", { class: "t" }, h("tbody", {}, res.history.map((x: any) => h("tr", {}, h("td", {}, x.commit), h("td", {}, x.message), h("td", {}, x.author), h("td", { class: "note" }, fmt(x.at)),
      h("td", {}, x.verified ? h("span", { class: "pill green" }, "Signed") : x.signed ? h("span", { class: "pill amber" }, "Signed, not verified here") : h("span", { class: "pill outline" }, "Unsigned")))))) : h("p", { class: "empty" }, res.message)); };
  return h("div", { class: "team" },
    h("div", { class: "sec-label", style: "margin-top:18px" }, "Team sharing"),
    c.be.mode === "demo" ? h("p", { class: "note" }, "Demo mode: in an AI host, a room inside a git repository is shared by committing, pulling and pushing to your team's own git server.")
      : !g.repo ? h("p", { class: "note" }, "This room is not inside a git repository. Create the project in a repository folder (New project → Store in folder) to share it with your team.")
      : h("div", {}, h("p", { class: "note" }, `Branch ${g.branch}${g.remote ? ` · remote ${g.remote}` : " · no remote"}${g.uncommitted ? " · uncommitted changes" : ""}${g.ahead != null ? ` · ${g.ahead} ahead, ${g.behind} behind` : ""}`),
          g.conflicted?.length ? h("div", { class: "why" }, `Unresolved conflict in ${g.conflicted.join(", ")}.`) : null,
          h("div", { class: "btns" }, btn("Sync with team", () => sync(), "quiet"), btn("History", () => hist(), "quiet"),
            g.conflicted?.length ? btn("Keep my version", () => sync("ours"), "quiet") : null, g.conflicted?.length ? btn("Take theirs", () => sync("theirs"), "quiet") : null),
          h("p", { class: "note" }, "The audit log is merged as a union, so nobody's audit entries are lost; a conflict in the room state is resolved by a person.")),
    h("div", {}, out));
}
function SearchBox({ c }: { c: Ctx }) {
  const inp = useRef<HTMLInputElement>(null);
  const [hits, setHits] = useState<any[] | null>(null);
  const run = async () => {
    searchQ = inp.current!.value.trim(); if (!searchQ) { setHits(null); return; }
    if (c.be.mode === "host") { const res: any = await c.callRaw("search_room", { query: searchQ, limit: 15 }); setHits(res.hits || []); return; }
    const words = searchQ.toLowerCase().split(/\s+/); const r = c.room; const hit = (s: string) => words.every(w => s.toLowerCase().includes(w));
    setHits([...r.nodes.filter(n => hit(`${n.label} ${n.type} ${n.rationale || ""}`)).map(n => ({ kind: "item", ref: n.id, title: n.label, snippet: TYPE_LABEL[n.type] })),
      ...r.sources.flatMap(s => s.sections.filter(x => hit(`${s.title} ${x.loc} ${x.text}`)).map(x => ({ kind: "section", ref: `${s.id}#${x.loc}`, title: `${s.title} ${x.loc}`, snippet: x.text.slice(0, 140) }))),
      ...r.findings.filter(f => hit(`${f.title} ${f.explanation}`)).map(f => ({ kind: "finding", ref: f.id, title: f.title, snippet: f.explanation.slice(0, 140) }))].slice(0, 15));
  };
  useEffect(() => { if (searchQ) run(); }, []);
  const open = (x: any) => x.kind === "item" ? c.go("review", x.ref) : x.kind === "finding" ? openQuestions(c, x.ref) : (() => { const s = c.room.sources.find(y => y.id === x.ref.split("#")[0]); if (s) sourceDrawer(c, s); })();
  return h("div", { class: "search" }, h("div", { class: "compose" }, h("input", { ref: inp, placeholder: "Search items, document sections and findings", defaultValue: searchQ, "aria-label": "Search the room", onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter") run(); } }), btn("Search", run, "quiet")),
    h("div", { class: "hits" }, hits === null ? null : hits.length ? hits.map(x => h("div", { class: "item click", onclick: () => open(x) },
      h("div", { class: "meta" }, `${x.kind} · ${x.ref}`), h("b", {}, x.title), h("p", { class: "note" }, x.snippet))) : h("p", { class: "empty" }, "No matches.")));
}