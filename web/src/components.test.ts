// Component tests for Preact screens and pieces, with a stand-in for the app shell (Ctx).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { h } from "./vdom";
import { actionsPanel, clearAwaiting, gated, header, nextStepBanner, pill, roomPill } from "./ui";
import { extractionWork } from "./prompts";
import type { Ctx } from "./ui";
import { searchBox, peopleEditor } from "./screens-team";
import { editProjectDrawer, progressPanel } from "./screens-extra";
import { uploadDrawer } from "./screens-intake";
import { screenRoom } from "./screens-room";
import { taskGraph } from "./screens-delivery";
import { seed } from "./testing/rooms";

const localNow = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19); };
afterEach(() => { cleanup(); clearAwaiting(); });  // each test starts with an empty page

class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as any).ResizeObserver ||= RO;

function ctx(room = seed()) {
  const shown: { title?: string; body?: any; footer?: any } = {};
  const c: Ctx = {
    room, be: { mode: "demo", call: async () => ({ ok: true, message: "", room }), ask: async () => {}, load: async () => room } as any, screen: "room", param: undefined, dashboard: true,
    go: vi.fn(), act: vi.fn(async () => true), toast: vi.fn(), callRaw: vi.fn(async () => ({ ok: true, message: "ok", room })), setRoom: vi.fn(),
    drawer: (title, body, footer) => Object.assign(shown, { title, body, footer }), sheet: (title, _s, body, footer) => Object.assign(shown, { title, body, footer }), close: vi.fn(),
    inline: (title, _s, body, footer) => Object.assign(shown, { title, body, footer }),
  };
  return { c, shown };
}

describe("next actions: automatic where possible, a button where a person or the assistant is needed", () => {
  const withDocs = () => {
    const r: any = seed();
    r.sources.push({ id: "S8", title: "scan.pdf", type: "PDF", status: "registered", sections: [], classification: "Internal" },
                   { id: "S9", title: "notes.md", type: "Markdown", status: "extracted", sections: [{ loc: "§A", text: "x" }], classification: "Internal" });
    return r;
  };
  it("counts documents by what they still need", () => {
    const w = extractionWork(withDocs());
    expect(w.unread.map(s => s.id)).toEqual(["S8"]);
    expect(w.unproposed.map(s => s.id)).toEqual(["S9"]);  // S1 and S2 are cited by items already
  });
  it("in a host, the cards ask the assistant, at High priority", async () => {
    const { c } = ctx(withDocs()); (c as any).screen = "review"; (c.be as any).mode = "host"; (c.be as any).ask = vi.fn(async () => {});
    render(actionsPanel(c));
    expect(screen.getByText("1 document awaiting extraction")).toBeTruthy();
    expect(screen.getByText("1 document to read with vision")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask the assistant to extract and analyse" }));
    await waitFor(() => expect((c.be as any).ask).toHaveBeenCalled());
    expect((c.be as any).ask.mock.calls[0][0]).toContain("documents S9");
    expect((c.be as any).ask.mock.calls[0][0]).toContain("call start_processing");
    expect((c.be as any).ask.mock.calls[0][0].length).toBeLessThan(300);  // short: it may land in the message box
  });
  it("on the project room screen the assistant's step is a banner at the top, not only in the side panel", () => {
    const { c } = ctx(withDocs()); (c.be as any).mode = "host";
    render(h("div", {}, nextStepBanner(c), actionsPanel(c)));
    expect(screen.getAllByRole("button", { name: "Ask the assistant to extract and analyse" })).toHaveLength(1);
    expect(screen.getByRole("region", { name: "Next step" })).toBeTruthy();
  });
  it("after the click it shows a spinner until the assistant starts, with a way to send again", async () => {
    const { c } = ctx(withDocs()); (c.be as any).mode = "host"; (c.be as any).ask = vi.fn(async () => {});
    render(nextStepBanner(c)!);
    fireEvent.click(screen.getByRole("button", { name: "Ask the assistant to extract and analyse" }));
    await waitFor(() => expect((c.be as any).ask).toHaveBeenCalled());
    cleanup(); render(nextStepBanner(c)!);
    expect(screen.getByText("Waiting for the assistant to start…")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send again" })).toBeTruthy();
    // once the assistant reports progress, the progress panel (with its spinner) takes the banner's place
    (c.room as any).progress = { kind: "extracting", label: "Processing S9", done: 1, total: 4, status: "running", steps: [], started: localNow(), updated: localNow() };
    expect(nextStepBanner(c)).toBeNull();
    cleanup(); render(progressPanel(c)!);
    expect(screen.getByText("Processing S9")).toBeTruthy();
    expect(screen.getByText(/^Working for/)).toBeTruthy();
  });
  it("the activity card follows the wireframe: summary line, step tree with sub-lines, queued count, Resume", () => {
    const { c } = ctx(withDocs());
    (c.room as any).progress = { kind: "validating", label: "Validating documents", done: 1, total: 3, status: "running", detail: "1 of 3 documents reviewed. Checking fields, formats, and discrepancies.",
      steps: [{ label: "a.md", state: "done", detail: "Reviewed" }, { label: "b.md", state: "active" }, { label: "c.md", state: "pending" }], started: localNow(), updated: localNow() };
    render(progressPanel(c)!);
    expect(screen.getByText("Source review agent · Document checks")).toBeTruthy();
    expect(screen.getByText("1 of 3 documents reviewed. Checking fields, formats, and discrepancies.")).toBeTruthy();
    expect(screen.getByText("Reviewed")).toBeTruthy(); expect(screen.getByText("In progress")).toBeTruthy();
    expect(screen.queryByText("c.md")).toBeNull(); expect(screen.getByText("1 step queued")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Resume activity" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("in the static dashboard the assistant's buttons are disabled and say why", () => {
    const { c } = ctx(withDocs()); render(nextStepBanner(c)!);
    const b = screen.getByRole("button", { name: "Ask the assistant to extract and analyse" }) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.title).toContain("inside Claude");
  });
});

describe("team sharing from the project room", () => {
  it("Sync with team shows in a host for a room in a git repository, and calls sync_room", async () => {
    const room: any = { ...seed(), git: { repo: true, branch: "main", remote: "origin", ahead: 1, behind: 0 } };
    const { c } = ctx(room); (c.be as any).mode = "host";
    render(header(c));
    const b = screen.getByRole("button", { name: "⟳ Sync with team" });
    expect(b.getAttribute("title")).toBe("Branch main · remote origin · 1 ahead, 0 behind");
    fireEvent.click(b);
    await waitFor(() => expect(c.callRaw).toHaveBeenCalledWith("sync_room", {}));
  });
  it("is absent outside a git repository and in demo mode", () => {
    const { c } = ctx({ ...seed(), git: { repo: false } } as any); (c.be as any).mode = "host";
    render(header(c)); expect(screen.queryByRole("button", { name: "⟳ Sync with team" })).toBeNull();
  });
  it("names in People and roles can be edited", () => {
    const { c } = ctx(); render(peopleEditor(c));
    const first = c.room.people[0].name;
    const input = screen.getByRole("textbox", { name: `Name of ${first}` }) as HTMLInputElement;
    fireEvent.input(input, { target: { value: "Bhavana Batchu" } });
    fireEvent.click(screen.getByRole("button", { name: "Save people and roles" }));
    expect((c.act as any).mock.calls.at(-1)[1].people[0].name).toBe("Bhavana Batchu");
  });
});

describe("components", () => {
  it("pills show the status wording and colour", () => {
    render(h("div", {}, pill("approved"), roomPill("needs_review")));
    expect(screen.getByText("Approved").className).toBe("pill green");
    expect(screen.getByText("Needs review").className).toBe("pill orange");
  });
  it("a gated action is disabled and says why", () => {
    const on = vi.fn();
    render(gated("Approve baseline", ["You need the approver role."], on));
    expect((screen.getByRole("button", { name: "Approve baseline" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Not available yet: You need the approver role.")).toBeTruthy();
  });
  it("the project room shows its headline, findings and documents", () => {
    const { c } = ctx(); render(screenRoom(c));
    expect(screen.getByText("4 validation errors. Answer the questions to continue.")).toBeTruthy();
    expect(screen.getAllByText("connectivity-architecture.md").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: /^Answer FD-\d$/ })).toHaveLength(4);
    expect(screen.getByText("Validation findings")).toBeTruthy();  // the wireframe's section names
    expect(screen.getByRole("button", { name: "Remove connectivity-architecture.md" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Expand Validation findings" })).toBeTruthy();
  });
  it("search finds items, sections and findings and opens an item", async () => {
    const { c } = ctx(); render(searchBox(c));
    const box = screen.getByLabelText("Search the room") as HTMLInputElement;
    fireEvent.input(box, { target: { value: "router" } }); fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(document.querySelectorAll(".hits .item").length).toBeGreaterThan(0));
    const item = [...document.querySelectorAll(".hits .item")].find(x => x.textContent!.startsWith("item · "))!;
    fireEvent.click(item);
    expect(c.go).toHaveBeenCalledWith("review", expect.any(String));
  });
  it("people and roles: add a person and save with a rationale", async () => {
    const { c } = ctx(); render(peopleEditor(c));
    fireEvent.input(screen.getByPlaceholderText("Name"), { target: { value: "Priya Nair" } });
    fireEvent.input(screen.getByPlaceholderText("Login (as the AI host signs in)"), { target: { value: "priya" } });
    fireEvent.click(screen.getByRole("button", { name: "Add person" }));
    await waitFor(() => expect(screen.getByText("u-priya")).toBeTruthy());
    fireEvent.input(screen.getByPlaceholderText("Why do people or roles change? (required)"), { target: { value: "Priya joins" } });
    fireEvent.click(screen.getByRole("button", { name: "Save people and roles" }));
    expect(c.act).toHaveBeenCalledWith("update_roles", expect.objectContaining({ rationale: "Priya joins", people: expect.arrayContaining([expect.objectContaining({ id: "u-priya", roles: ["reviewer"] })]) }));
  });
  it("deleting a project acts at once", async () => {
    const { c, shown } = ctx(); editProjectDrawer(c);
    expect(shown.title).toBe("Edit Project");
    render(h("div", {}, shown.body, shown.footer));
    fireEvent.click(screen.getByRole("button", { name: "🗑 Delete project" }));
    await waitFor(() => expect(c.callRaw).toHaveBeenCalledWith("delete_room", { confirm_name: "Northstar Systems" }));
  });
  it("capture documents: choosing the sample pack uploads it at once", async () => {
    const { c, shown } = ctx(); const calls: string[] = [];
    (c as any).callRaw = async (tool: string) => { calls.push(tool); return { ok: true, message: "Uploaded.", room: c.room, sourceId: "S9" }; };
    uploadDrawer(c);
    expect(shown.title).toBe("Capture documents");
    render(h("div", {}, shown.body, shown.footer));
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull();  // no separate Upload step
    fireEvent.click(screen.getByRole("button", { name: "Use sample pack" }));
    await waitFor(() => expect(calls).toContain("upload_source"));
  });
  it("the plan task graph is drawn with an accessible name", () => {
    const { c } = ctx(); render(taskGraph(c));
    expect(screen.getByRole("group", { name: "Task graph" })).toBeTruthy();
  });
});
