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

// New project (wireframe "Create your project"): an inline card with Basic Info, Related Context and Additional settings.
// Save creates the room, records the details, opens its project room and starts Capture documents.
export function createProject(c: Ctx) {
  const R = { name: createRef<HTMLInputElement>(), owner: createRef<HTMLInputElement>(), desc: createRef<HTMLTextAreaElement>(), life: createRef<HTMLSelectElement>(),
    parts: createRef<HTMLInputElement>(), jira: createRef<HTMLInputElement>(), rel: createRef<HTMLInputElement>(), base: createRef<HTMLInputElement>(),
    folder: createRef<HTMLInputElement>(), err: createRef<HTMLDivElement>() };
  const boxes = SCOPES.map(sc => ({ sc, ref: createRef<HTMLInputElement>() }));
  const v = (k: "name" | "owner" | "desc" | "life" | "parts" | "jira" | "rel" | "base" | "folder") => ((R[k].current as any)?.value ?? "").trim() as string;
  const split = (x: string) => x.split(",").map(y => y.trim()).filter(Boolean);
  const fail = (m: string) => { R.err.current!.textContent = m; };
  const save = async () => {
    fail("");
    if (!v("name")) return fail("Give the project a name.");
    const scope = boxes.filter(b => b.ref.current!.checked).map(b => b.sc);
    if (!scope.length) return fail("Choose at least one product in scope under Additional settings.");
    const badJira = split(v("jira")).filter(j => !/^[A-Z][A-Z0-9]+-\d+$/.test(j));
    if (badJira.length) return fail(`Not a Jira key: ${badJira.join(", ")} (expected e.g. SCD-104).`);
    const res: any = await c.callRaw("create_room", { name: v("name"), purpose: v("desc") || "Prepare the OSM cartridge engineering handoff.", scope, ...(v("folder") ? { folder: v("folder") } : {}) })
      .catch((e: any) => ({ ok: false, message: String(e?.message || e) }));
    if (!res.ok) return fail(res.message);
    let room = res.room;
    const details: Record<string, any> = { owner: v("owner"), description: v("desc"), lifecycle: v("life"), release: v("rel"), workspace_baseline: v("base") };
    for (const k of Object.keys(details)) if (!details[k]) delete details[k];
    if (v("parts")) details.participants = split(v("parts"));
    if (v("jira")) details.jira_refs = split(v("jira"));
    if (Object.keys(details).length) { const up: any = await c.callRaw("update_room", details).catch(() => null); if (up?.room) room = up.room; if (up && !up.ok) c.toast(up.message, true); }
    c.close(); c.setRoom(room, "room"); c.toast(`Created ${room.room.name}. Add documents to start.`); uploadDrawer(c);
  };
  const f = (label: string, el: any) => h("label", { class: "field" }, h("span", {}, label), el);
  c.inline("Create your project", "Add the project details. Save to open its workspace and start capturing documents.", h("div", { class: "createp" },
    h("h3", { class: "ulh" }, "Basic Info"),
    h("div", { class: "grid2 tight" }, f("Project name", h("input", { ref: R.name, "aria-label": "Project name" })),
      f("Project owner", h("input", { ref: R.owner, defaultValue: c.room.user.name, "aria-label": "Project owner" }))),
    h("label", { class: "field" }, h("span", {}, "Project description"), h("textarea", { ref: R.desc, rows: 3, maxlength: 2000, "aria-label": "Project description",
      oninput: (e: Event) => { const n = (e.target as HTMLTextAreaElement).value.length; const el = (e.target as HTMLElement).parentElement!.querySelector(".count"); if (el) el.textContent = `${n}/2000`; } }),
      h("small", { class: "count", "aria-hidden": "true" }, "0/2000")),
    h("div", { class: "grid2 tight" }, f("Lifecycle state *", h("select", { ref: R.life, "aria-label": "Lifecycle state" }, ["Draft", "Active", "On hold", "Closed"].map(x => h("option", { value: x }, x)))),
      f("Participants", h("input", { ref: R.parts, placeholder: "Names separated by commas", "aria-label": "Participants" }))),
    h("h3", { class: "ulh" }, "Related Context"),
    h("div", { class: "grid2 tight" }, f("Jira references", h("input", { ref: R.jira, placeholder: "e.g. SCD-104, SCD-108", "aria-label": "Jira references" })),
      f("Release", h("input", { ref: R.rel, "aria-label": "Release" })), f("Workspace baseline", h("input", { ref: R.base, "aria-label": "Workspace baseline" }))),
    h("details", { class: "addl" }, h("summary", {}, "Additional settings"),
      h("div", { class: "field" }, h("span", {}, "Products in scope"), h("div", { class: "chips" }, boxes.map(b => h("label", { class: "chip" }, h("input", { ref: b.ref, type: "checkbox", value: b.sc, defaultChecked: b.sc === "OSM COM" }), " ", b.sc)))),
      c.be.mode === "host" ? f("Store in folder", h("input", { ref: R.folder, placeholder: "Optional: a folder such as a git repository", "aria-label": "Folder" })) : null),
    h("p", { class: "note" }, "Owner and participant names describe this project. Access is managed through Project roles."),
    h("div", { ref: R.err, class: "why", role: "alert" })),
    h("div", { class: "btns", style: "justify-content:flex-end;width:100%" }, btn("Cancel", () => c.close()), btn("Save project", save, "solid")));
  setTimeout(() => R.name.current?.focus(), 0);
}

export interface UploadPick { file: File; problem: string | null; state: "ready" | "uploading" | "done" | "refused"; note?: string }

export function uploadDrawer(c: Ctx, replaces?: Source) {
  if (agentBusy(c.room)) { c.toast("The agent is working on this room. Add documents when it finishes.", true); return; }
  const st: { picks: UploadPick[]; set?: (p: UploadPick[]) => void; cls?: string; busy?: boolean; setBusy?: (b: boolean) => void; autoUpload?: () => void } = { picks: [] };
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
    // every file accepted: the card closes and the room shows the agent's review; a refusal keeps it open with the reason
    const refused = st.picks.some(p => p.state === "refused" || p.problem);
    c.setRoom(room, "room", refused);
    if (!added.length) return;
    if (c.be.mode === "host") {
      await sendAsk(c, EXTRACT_LABEL, promptProposeItems(room, added), `Uploaded ${added.length} document${added.length > 1 ? "s" : ""} and read their sections. Sent the extraction request to the assistant: allow it or press Enter if Claude asks.`);
    } else c.toast(`Uploaded ${added.length} document${added.length > 1 ? "s" : ""}. In an AI host the assistant now extracts them; demo mode stops here.`);
  };
  st.autoUpload = upload;
  c.inline(replaces ? `Upload new version · ${replaces.title}` : "Capture documents", "Document agent · Capture and review", h(UploadBody, { st, replaces }),
    h("div", { class: "btns" }, h(UploadButton, { st, upload }), btn("Close", () => c.close(), "quiet")));
}
const b64 = (f: File) => new Promise<string>((res, rej) => { const rd = new FileReader(); rd.onload = () => res(String(rd.result).split(",")[1] || ""); rd.onerror = () => rej(rd.error); rd.readAsDataURL(f); });
// the Upload button sits in the drawer footer; it follows the picks held by the body
function UploadButton({ st, upload }: { st: any; upload: () => void }) {
  const [, force] = useState(0); st.refreshButton = () => force(x => x + 1);
  // uploads start on their own; the footer only shows that one is under way (or retries files left ready after a failure)
  if (st.busy) return h("span", { class: "waiting", role: "status" }, h("span", { class: "spin on", "aria-hidden": "true" }), "Uploading…");
  return st.picks.some((p: UploadPick) => p.state === "ready" && !p.problem) ? btn("Upload", upload, "solid") : null;
}
function UploadBody({ st, replaces }: { st: any; replaces?: Source }) {
  const [picks, setPicks] = useState<UploadPick[]>([]); const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  st.picks = picks; st.set = (p: UploadPick[]) => { st.picks = p; setPicks(p); };
  st.setBusy = (b: boolean) => { st.busy = b; st.refreshButton?.(); };
  // keep the footer's Upload button in step after each render of the list
  queueMicrotask(() => st.refreshButton?.());
  // picking files starts the upload and the agent review at once, as in the recording; refused files stay listed with the reason
  const addFiles = (fl: FileList | File[] | null) => {
    const next = replaces ? [] : [...st.picks];
    for (const f of Array.from(fl || []).slice(0, replaces ? 1 : undefined)) if (!next.some(p => p.file.name === f.name && p.file.size === f.size)) next.push({ file: f, problem: UPLOAD.check(f.name, f.size), state: "ready" });
    st.set(next);
    if (next.some(p => p.state === "ready" && !p.problem) && !st.busy) setTimeout(() => st.autoUpload?.(), 0);
  };
  const zone = h("div", { class: `dropzone${over ? " over" : ""}`, tabindex: 0, role: "button", "aria-label": "Drop documents here or browse",
    onclick: () => input.current!.click(), onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") input.current!.click(); },
    ondragover: (e: DragEvent) => { e.preventDefault(); setOver(true); }, ondragleave: () => setOver(false),
    ondrop: (e: DragEvent) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer?.files || null); } },
    h("b", {}, "Drag and drop documents here"), h("span", {}, "Or click to browse files"));
  const example = replaces ? null : h("div", { class: "btns", style: "margin-top:10px" }, h("button", { class: "btn", title: "A short business-connectivity requirements document to try the flow with.", onclick: () => addFiles([connectivityExampleFile()]) }, "Use sample pack"));
  const list = h("div", {}, picks.map(p => h("div", { class: "item" },
    h("div", { class: "top" }, h("b", {}, p.file.name), p.state === "done" ? h("span", { class: "pill green" }, "Uploaded") : p.state === "refused" || p.problem ? h("span", { class: "pill red" }, "Not accepted") : p.state === "uploading" ? h("span", { class: "pill teal" }, "Uploading…") : h("span", { class: "pill outline" }, "Ready")),
    h("p", { class: "note" }, `${(p.file.size / 1024).toFixed(0)} KB${p.note ? " · " + p.note : p.problem ? " · " + p.problem : ""}`))));
  return h("div", {},
    replaces ? h("p", {}, `The new file replaces ${replaces.title} ${replaces.version}. The old version stays on record as superseded, and items that used it are flagged for re-review.`)
      : h("p", { class: "meta", style: "margin:0 0 14px" }, "Add the documents you want the agent to review and resolve."),
    h("label", { class: "field" }, h("span", {}, "Classification of the next files"), h("select", { "aria-label": "Classification", onchange: (e: Event) => (st.cls = (e.target as HTMLSelectElement).value) }, ["Internal", "Confidential", "Restricted", "Public"].map(x => h("option", { value: x, selected: (st.cls || "Internal") === x }, x)))),
    h("p", { class: "note", style: "margin:0 0 8px" }, "Requirements, LLD/HLD, design context and referenced contracts · PDF, Word, Excel, CSV, PowerPoint, Visio, draw.io, images, Markdown, JSON/YAML/XML · up to 20 MB each"),
    zone, h("input", { ref: input, type: "file", multiple: !replaces, style: "display:none", accept: UPLOAD.supported.join(","), onchange: () => addFiles(input.current!.files) }),
    example, list,
    h("p", { class: "note" }, "Each file is checked here and again on the server: older Office formats, macro-enabled files and files that are not what their name says are refused."));
}
