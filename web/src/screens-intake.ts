import { UPLOAD } from "./rules";
import type { Room, Source } from "./rules";
import { btn, h } from "./ui";
import type { Ctx } from "./ui";
import { agentBusy, connectivityExampleFile } from "./screens-extra";

// New project form and Capture documents drawer (wireframe p1 "New project", p2–p4 "Capture documents").

export const SCOPES = ["OSM COM", "OSM SOM", "UIM", "Network Inventory", "ASAP"];

export function newProjectDrawer(c: Ctx) {
  const name = h("input", { placeholder: "e.g. Northstar Systems", "aria-label": "Project name" }) as HTMLInputElement;
  const purpose = h("textarea", { rows: 3, placeholder: "What the cartridge must deliver", "aria-label": "Purpose" }) as HTMLTextAreaElement;
  const boxes = SCOPES.map(sc => { const cb = h("input", { type: "checkbox", value: sc, checked: sc === "OSM COM" }) as HTMLInputElement; return { sc, cb }; });
  const folder = h("input", { placeholder: "Optional: a folder such as a git repository", "aria-label": "Folder" }) as HTMLInputElement;
  const err = h("div", { class: "why" });
  const create = async () => {
    const scope = boxes.filter(b => b.cb.checked).map(b => b.sc);
    err.textContent = "";
    const res = await c.callRaw("create_room", { name: name.value, purpose: purpose.value, scope, ...(folder.value.trim() ? { folder: folder.value.trim() } : {}) }).catch(e => ({ ok: false, message: String(e?.message || e) } as any));
    if (!res.ok) { err.textContent = res.message; return; }
    c.setRoom(res.room, "room"); c.toast(res.message); uploadDrawer(c);
  };
  c.drawer("New project", h("div", {},
    h("p", { class: "meta" }, "Provide source context for OSM cartridge creation. You can add documents straight after."),
    h("label", { class: "field" }, h("span", {}, "Project name"), name),
    h("label", { class: "field" }, h("span", {}, "Purpose"), purpose),
    h("div", { class: "field" }, h("span", {}, "In scope"), h("div", { class: "chips" }, boxes.map(b => h("label", { class: "chip" }, b.cb, " ", b.sc)))),
    c.be.mode === "host" ? h("label", { class: "field" }, h("span", {}, "Store in folder"), folder) : null,
    h("p", { class: "note" }, "You become the project's reviewer and approver. Add a release authority before the first release."), err),
    h("div", { class: "btns" }, btn("Create project", create, "solid"), btn("Cancel", () => c.close(), "quiet")));
  name.focus();
}

export interface UploadPick { file: File; problem: string | null; state: "ready" | "uploading" | "done" | "refused"; note?: string }

export function uploadDrawer(c: Ctx, replaces?: Source) {
  if (agentBusy(c.room)) { c.toast("The agent is working on this room. Add documents when it finishes.", true); return; }
  const picks: UploadPick[] = [];
  const cls = h("select", { "aria-label": "Classification" }, ["Internal", "Confidential", "Restricted", "Public"].map(x => h("option", { value: x }, x))) as HTMLSelectElement;
  const input = h("input", { type: "file", multiple: true, style: "display:none", accept: UPLOAD.supported.join(",") }) as HTMLInputElement;
  const list = h("div", {});
  const go = btn("Upload", () => upload(), "solid", true);
  const draw = () => {
    list.replaceChildren(...picks.map(p => h("div", { class: "item" },
      h("div", { class: "top" }, h("b", {}, p.file.name), p.state === "done" ? h("span", { class: "pill green" }, "Uploaded") : p.state === "refused" || p.problem ? h("span", { class: "pill red" }, "Not accepted") : p.state === "uploading" ? h("span", { class: "pill teal" }, "Uploading…") : h("span", { class: "pill outline" }, "Ready")),
      h("p", { class: "note" }, `${(p.file.size / 1024).toFixed(0)} KB${p.note ? " · " + p.note : p.problem ? " · " + p.problem : ""}`))));
    (go as HTMLButtonElement).disabled = !picks.some(p => p.state === "ready" && !p.problem);
  };
  const addFiles = (fl: FileList | File[] | null) => { if (replaces) picks.splice(0, picks.length); for (const f of Array.from(fl || []).slice(0, replaces ? 1 : undefined)) if (!picks.some(p => p.file.name === f.name && p.file.size === f.size)) picks.push({ file: f, problem: UPLOAD.check(f.name, f.size), state: "ready" }); draw(); };
  if (replaces) input.multiple = false;
  input.addEventListener("change", () => addFiles(input.files));
  const zone = h("div", { class: "dropzone", tabindex: 0, role: "button", "aria-label": "Drop documents here or browse",
    onclick: () => input.click(), onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") input.click(); },
    ondragover: (e: DragEvent) => { e.preventDefault(); zone.classList.add("over"); }, ondragleave: () => zone.classList.remove("over"),
    ondrop: (e: DragEvent) => { e.preventDefault(); zone.classList.remove("over"); addFiles(e.dataTransfer?.files || null); } },
    h("b", {}, "Drag and drop documents here"), h("span", {}, "Or click to browse files"),
    h("small", {}, "PDF, Word, Excel, CSV, PowerPoint, Visio, draw.io, images, Markdown, JSON/YAML/XML · up to 20 MB each"));
  const b64 = (f: File) => new Promise<string>((res, rej) => { const rd = new FileReader(); rd.onload = () => res(String(rd.result).split(",")[1] || ""); rd.onerror = () => rej(rd.error); rd.readAsDataURL(f); });
  async function upload() {
    (go as HTMLButtonElement).disabled = true;
    let room: Room | null = null; const added: string[] = [];
    for (const p of picks.filter(x => x.state === "ready" && !x.problem)) {
      p.state = "uploading"; draw();
      try {
        const res: any = await c.callRaw("upload_source", { filename: p.file.name, content_base64: await b64(p.file), classification: cls.value, ...(replaces ? { replaces: replaces.id } : {}) });
        room = res.room; p.state = res.ok ? "done" : "refused"; p.note = res.message; if (res.ok && res.sourceId) added.push(res.sourceId);
      } catch (e: any) { p.state = "refused"; p.note = String(e?.message || e); }
      draw();
    }
    if (!room) return;
    c.setRoom(room, "room", true);
    if (!added.length) return;
    if (c.be.mode === "host") {
      await c.be.ask(`New sources ${added.join(", ")} were uploaded to project room "${room.room.name}". Read each file at its path from get_room, add its sections with add_source_sections, then run scd-source-extraction and scd-gap-analysis.`);
      c.toast(`Uploaded ${added.length} document${added.length > 1 ? "s" : ""}. The assistant is extracting them.`);
    } else c.toast(`Uploaded ${added.length} document${added.length > 1 ? "s" : ""}. In an AI host the assistant now extracts them; demo mode stops here.`);
  }
  const example = replaces ? null : h("button", { class: "suggest", onclick: () => addFiles([connectivityExampleFile()]) },
    h("b", {}, "› Use connectivity example"), h("span", {}, "A short business-connectivity requirements document to try the flow with."));
  c.drawer(replaces ? `Upload new version · ${replaces.title}` : "Capture documents", h("div", {},
    h("p", { class: "meta" }, "Source intake agent · Capture and review"),
    replaces ? h("p", {}, `The new file replaces ${replaces.title} ${replaces.version}. The old version stays on record as superseded, and items that used it are flagged for re-review.`)
      : h("p", {}, "Requirements, design context, generation configuration and referenced contracts inform the COM specification."),
    zone, input, example, h("label", { class: "field" }, h("span", {}, "Classification"), cls), list,
    h("p", { class: "note" }, "Each file is checked here and again on the server: older Office formats, macro-enabled files and files that are not what their name says are refused.")),
    h("div", { class: "btns" }, go, btn("Close", () => c.close(), "quiet")));
  draw();
}
