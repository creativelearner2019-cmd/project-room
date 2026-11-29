// Component tests for Preact screens and pieces, with a stand-in for the app shell (Ctx).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { h } from "./vdom";
import { gated, header, pill, roomPill } from "./ui";
import type { Ctx } from "./ui";
import { searchBox, peopleEditor } from "./screens-team";
import { editProjectDrawer } from "./screens-extra";
import { uploadDrawer } from "./screens-intake";
import { screenRoom } from "./screens-room";
import { taskGraph } from "./screens-delivery";
import { seed } from "./testing/rooms";

afterEach(() => cleanup());  // each test starts with an empty page

class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as any).ResizeObserver ||= RO;

function ctx(room = seed()) {
  const shown: { title?: string; body?: any; footer?: any } = {};
  const c: Ctx = {
    room, be: { mode: "demo", call: async () => ({ ok: true, message: "", room }), ask: async () => {}, load: async () => room } as any, screen: "room", param: undefined, dashboard: true,
    go: vi.fn(), act: vi.fn(async () => true), toast: vi.fn(), callRaw: vi.fn(async () => ({ ok: true, message: "ok", room })), setRoom: vi.fn(),
    drawer: (title, body, footer) => Object.assign(shown, { title, body, footer }), sheet: (title, _s, body, footer) => Object.assign(shown, { title, body, footer }), close: vi.fn(),
  };
  return { c, shown };
}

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
    expect(screen.getByText("4 open questions must be answered before the cartridge plan.")).toBeTruthy();
    expect(screen.getByText("connectivity-architecture.md")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Answer" })).toHaveLength(4);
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
  it("deleting a project needs its exact name", async () => {
    const { c, shown } = ctx(); editProjectDrawer(c);
    expect(shown.title).toBe("Edit project");
    render(h("div", {}, shown.body, shown.footer));
    const del = screen.getByRole("button", { name: "Delete project" }) as HTMLButtonElement;
    expect(del.disabled).toBe(true);
    fireEvent.input(screen.getByLabelText("Type the project name to confirm"), { target: { value: "Northstar Systems" } });
    await waitFor(() => expect(del.disabled).toBe(false));
    fireEvent.click(del);
    expect(c.callRaw).toHaveBeenCalledWith("delete_room", { confirm_name: "Northstar Systems" });
  });
  it("capture documents: the connectivity example is ready to upload", async () => {
    const { c, shown } = ctx(); uploadDrawer(c);
    expect(shown.title).toBe("Capture documents");
    render(h("div", {}, shown.body, shown.footer));
    const up = screen.getByRole("button", { name: "Upload" }) as HTMLButtonElement;
    expect(up.disabled).toBe(true);
    fireEvent.click(screen.getByText("› Use connectivity example"));
    await waitFor(() => expect(screen.getByText("business-connectivity-example.md")).toBeTruthy());
    expect(screen.getByText("Ready")).toBeTruthy();
    await waitFor(() => expect(up.disabled).toBe(false));
  });
  it("the plan task graph is drawn with an accessible name", () => {
    const { c } = ctx(); render(taskGraph(c));
    expect(screen.getByRole("group", { name: "Task graph" })).toBeTruthy();
  });
});
