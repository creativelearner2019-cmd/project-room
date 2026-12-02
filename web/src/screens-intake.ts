import { promptProposeItems } from "./prompts";
import { UPLOAD } from "./rules";
import type { Room, Source } from "./rules";
import { btn, EXTRACT_LABEL, sendAsk } from "./ui";
import { h } from "./vdom";
import { createRef } from "preact";
import { useRef, useState } from "preact/hooks";
import type { Ctx } from "./ui";
import { agentBusy, connectivityExampleFile } from "./screens-extra";

// New project form and Capture documents drawer (wireframe p1 "New project", p2–p4 "Capture documents").

export const SCOPES = ["OSM COM", "OSM SOM", "UIM", "Network Inventory", "ASAP"];

// New project (wireframe p1 → p2, p22): one click creates "Untitled project" in Capturing documents, owned by you,
// and opens its project room; the name and details are set later with Edit Project.
export async function createUntitled(c: Ctx) {
  const taken = new Set(c.room.portfolio.map(p => p.name.toLowerCase()));
  let name = "Untitled project"; for (let i = 2; taken.has(name.toLowerCase()); i++) name = `Untitled project ${i}`;
  const res = await c.callRaw("create_room", { name, purpose: "Prepare the OSM cartridge engineering handoff.", scope: ["OSM COM"] }).catch((e: any) => ({ ok: false, message: String(e?.message || e) } as any));
  if (!res.ok) return c.toast(res.message, true);
  c.setRoom(res.room, "room"); c.toast(`Created ${name}. Add documents, or rename it with Edit project.`);
}

/** The older form (name, purpose, scope, folder) — kept for tests and for a folder outside the rooms folder. */
export function newProjectDrawer(c: Ctx) {
  const name = createRef<HTMLInputElement>(), purpose = createRef<HTMLTextAreaElement>(), folder = createRef<HTMLInputElement>(), err = createRef<HTMLDivElement>();
  const boxes = SCOPES.map(sc => ({ sc, ref: createRef<HTMLInputElement>() }));
  const create = async () => {
    const scope = boxes.filter(b => b.ref.current!.checked).map(b => b.sc);
    err.current!.textContent = "";
    const f = folder.current?.value.trim() || "";
    const res = await c.callRaw("create_room", { name: name.current!.value, purpose: purpose.current!.value, scope, ...(f ? { folder: f } : {}) }).catch(e => ({ ok: false, message: String(e?.message || e) } as any));
    if (!res.ok) { err.current!.textContent = res.message; return; }
    c.setRoom(res.room, "room"); c.toast(res.message); uploadDrawer(c);
  };
  c.drawer("New project", h("div", {},
    h("p", { class: "meta" }, "Provide source context for OSM cartridge creation. You can add documents straight after."),
    h("label", { class: "field" }, h("span", {}, "Project name"), h("input", { ref: name, placeholder: "e.g. Northstar Systems", "aria-label": "Project name" })),
    h("label", { class: "field" }, h("span", {}, "Purpose"), h("textarea", { ref: purpose, rows: 3, placeholder: "What the cartridge must deliver", "aria-label": "Purpose" })),
    h("div", { class: "field" }, h("span", {}, "In scope"), h("div", { class: "chips" }, boxes.map(b => h("label", { class: "chip" }, h("input", { ref: b.ref, type: "checkbox", value: b.sc, defaultChecked: b.sc === "OSM COM" }), " ", b.sc)))),
    c.be.mode === "host" ? h("label", { class: "field" }, h("span", {}, "Store in folder"), h("input", { ref: folder, placeholder: "Optional: a folder such as a git repository", "aria-label": "Folder" })) : null,
    h("p", { class: "note" }, "You become the project's reviewer and approver. Add a release authority before the first release."), h("div", { ref: err, class: "why" })),
    h("div", { class: "btns" }, btn("Create project", create, "solid"), btn("Cancel", () => c.close(), "quiet")));
  name.current?.focus();
}

export interface UploadPick { file: File; problem: string | null; state: "ready" | "uploading" | "done" | "refused"; note?: string }

export function uploadDrawer(c: Ctx, replaces?: Source) {
  if (agentBusy(c.room)) { c.toast("The agent is working on this room. Add documents when it finishes.", true); return; }
  const st: { picks: UploadPick[]; set?: (p: UploadPick[]) => void; cls?: string; busy?: boolean; setBusy?: (b: boolean) => void } = { picks: [] };
  const upload = async () => {
    st.setBusy!(true);
    let room: Room | null = null; const added: string[] = [];
    const picks = st.picks;
    for (const p of picks.filter(x => x.state === "ready" && !x.problem)) {
      p.state = "uploading"; st.set!([...picks]);
      try {
        const res: any = await c.callRaw("upload_source", { filename: p.file.name, content_base64: await b64(p.file), classification: st.cls || "Internal", ...(replaces ? { replaces: replaces.id } : {}) });
        room = res.room; p.state = res.ok ? "done" : "refused"; p.note = res.message; if (res.ok && res.sourceId) added.push(res.sourceId);
      } catch (e: any) { p.state = "refused"; p.note = String(e?.message || e); }
      st.set!([...picks]);
    }
    st.setBusy!(false);
    if (!room) return;
    c.setRoom(room, "room", true);
    if (!added.length) return;
    if (c.be.mode === "host") {
      await sendAsk(c, EXTRACT_LABEL, promptProposeItems(room, added), `Uploaded ${added.length} document${added.length > 1 ? "s" : ""} and read their sections. Sent the extraction request to the assistant: allow it or press Enter if Claude asks.`);
    } else c.toast(`Uploaded ${added.length} document${added.length > 1 ? "s" : ""}. In an AI host the assistant now extracts them; demo mode stops here.`);
  };
  c.inline(replaces ? `Upload new version · ${replaces.title}` : "Capture documents", "Source intake agent · Capture and review", h(UploadBody, { st, replaces }),
    h("div", { class: "btns" }, h(UploadButton, { st, upload }), btn("Close", () => c.close(), "quiet")));
}
const b64 = (f: File) => new Promise<string>((res, rej) => { const rd = new FileReader(); rd.onload = () => res(String(rd.result).split(",")[1] || ""); rd.onerror = () => rej(rd.error); rd.readAsDataURL(f); });
// the Upload button sits in the drawer footer; it follows the picks held by the body
function UploadButton({ st, upload }: { st: any; upload: () => void }) {
  const [, force] = useState(0); st.refreshButton = () => force(x => x + 1);
  return btn("Upload", upload, "solid", st.busy || !st.picks.some((p: UploadPick) => p.state === "ready" && !p.problem));
}
function UploadBody({ st, replaces }: { st: any; replaces?: Source }) {
  const [picks, setPicks] = useState<UploadPick[]>([]); const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  st.picks = picks; st.set = (p: UploadPick[]) => { st.picks = p; setPicks(p); };
  st.setBusy = (b: boolean) => { st.busy = b; st.refreshButton?.(); };
  // keep the footer's Upload button in step after each render of the list
  queueMicrotask(() => st.refreshButton?.());
  const addFiles = (fl: FileList | File[] | null) => {
    const next = replaces ? [] : [...st.picks];
    for (const f of Array.from(fl || []).slice(0, replaces ? 1 : undefined)) if (!next.some(p => p.file.name === f.name && p.file.size === f.size)) next.push({ file: f, problem: UPLOAD.check(f.name, f.size), state: "ready" });
    st.set(next);
  };
  const zone = h("div", { class: `dropzone${over ? " over" : ""}`, tabindex: 0, role: "button", "aria-label": "Drop documents here or browse",
    onclick: () => input.current!.click(), onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") input.current!.click(); },
    ondragover: (e: DragEvent) => { e.preventDefault(); setOver(true); }, ondragleave: () => setOver(false),
    ondrop: (e: DragEvent) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer?.files || null); } },
    h("b", {}, "Drag and drop documents here"), h("span", {}, "Or click to browse files"),
    h("small", {}, "PDF, Word, Excel, CSV, PowerPoint, Visio, draw.io, images, Markdown, JSON/YAML/XML · up to 20 MB each"));
  const example = replaces ? null : h("div", { class: "btns", style: "margin-top:10px" }, h("button", { class: "btn", title: "A short business-connectivity requirements document to try the flow with.", onclick: () => addFiles([connectivityExampleFile()]) }, "Use connectivity example"));
  const list = h("div", {}, picks.map(p => h("div", { class: "item" },
    h("div", { class: "top" }, h("b", {}, p.file.name), p.state === "done" ? h("span", { class: "pill green" }, "Uploaded") : p.state === "refused" || p.problem ? h("span", { class: "pill red" }, "Not accepted") : p.state === "uploading" ? h("span", { class: "pill teal" }, "Uploading…") : h("span", { class: "pill outline" }, "Ready")),
    h("p", { class: "note" }, `${(p.file.size / 1024).toFixed(0)} KB${p.note ? " · " + p.note : p.problem ? " · " + p.problem : ""}`))));
  return h("div", {},
    replaces ? h("p", {}, `The new file replaces ${replaces.title} ${replaces.version}. The old version stays on record as superseded, and items that used it are flagged for re-review.`)
      : h("p", {}, "Requirements, design context, generation configuration and referenced contracts inform the COM specification."),
    zone, h("input", { ref: input, type: "file", multiple: !replaces, style: "display:none", accept: UPLOAD.supported.join(","), onchange: () => addFiles(input.current!.files) }),
    example, h("label", { class: "field", style: "margin-top:12px" }, h("span", {}, "Classification"), h("select", { "aria-label": "Classification", onchange: (e: Event) => (st.cls = (e.target as HTMLSelectElement).value) }, ["Internal", "Confidential", "Restricted", "Public"].map(x => h("option", { value: x }, x)))), list,
    h("p", { class: "note" }, "Each file is checked here and again on the server: older Office formats, macro-enabled files and files that are not what their name says are refused."));
}
