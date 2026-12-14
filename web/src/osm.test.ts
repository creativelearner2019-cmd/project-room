// OSM design views: every view renders for both sample rooms, the routes match the server's open_osm_design
// list, and the computed tables say what the design holds (gaps counted once, plan order, characteristic mapping).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/preact";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { OSM_SECTIONS, osmRoute, screenOSM } from "./screens-osm";
import { Rules } from "./rules";
import type { Room } from "./rules";
import type { Ctx } from "./ui";
import { pilot, seed } from "./testing/rooms";

afterEach(() => cleanup());
class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as any).ResizeObserver ||= RO;

function ctx(room: Room, param?: string): Ctx {
  return { room, be: { mode: "demo", call: async () => ({ ok: true, message: "", room }), ask: async () => {}, load: async () => room } as any, screen: "osm", param, dashboard: true,
    go: vi.fn(), act: vi.fn(async () => true), toast: vi.fn(), callRaw: vi.fn(async () => ({ ok: true, message: "ok", room })), setRoom: vi.fn(),
    drawer: vi.fn(), sheet: vi.fn(), close: vi.fn(), inline: vi.fn() };
}
const ROUTES = OSM_SECTIONS.flatMap(s => s.tabs.map(t => `${s.id}.${t.id}`));
const show = (room: Room, param: string) => { const c = ctx(room, param); render(screenOSM(c) as any); return c; };
const foot = () => document.querySelector(".osm-foot")!.textContent || "";
const gaps = () => { const m = foot().match(/(\d+) gaps? in this view/); return m ? Number(m[1]) : 0; };

/** A small room: one product with a CFS, two characteristics (one mapped), a pattern of three functions, and an order. */
function small(): Room {
  const n = (id: string, type: string, label: string, props: any = {}, extra: any = {}) => ({ id, type, label, status: "approved", ev: [], props, ...extra });
  const e = (from: string, to: string, type: string, extra: any = {}) => ({ from, to, type, status: "approved", ...extra });
  const r: any = seed();
  r.room.scope = ["OSM COM"];
  r.nodes = [n("D", "domain", "Mobile"), n("P", "product_spec", "Mobile Plan"), n("C", "cfs", "Mobile Service"),
    n("A1", "attribute", "Data allowance", { dataType: "Number" }), n("A2", "attribute", "Roaming", { dataType: "Boolean" }), n("B1", "attribute", "Quota", { dataType: "Number" }),
    n("FP", "fulfillment_pattern", "Mobile pattern"), n("F1", "fulfillment_step", "Intake", {}, { stage: "intake" }), n("F2", "fulfillment_step", "Validate", {}, { stage: "validation" }),
    n("F3", "fulfillment_step", "Provision", {}, { stage: "orchestration" }), n("SYS", "system", "Network"), n("O", "order_type", "Mobile order", { scope: "COM" }), n("I", "order_item_spec", "Mobile item")];
  r.edges = [e("D", "P", "contains"), e("P", "C", "realizes"), e("P", "A1", "has characteristic"), e("P", "A2", "has characteristic"), e("C", "B1", "has characteristic"),
    e("A1", "B1", "maps to"), e("P", "FP", "selects pattern"), e("FP", "F1", "has function 1"), e("FP", "F3", "has function 2"),
    e("F1", "F2", "then"), e("F2", "F3", "then"), e("F3", "SYS", "executes on"), e("O", "I", "has order item"), e("I", "P", "represents")];
  r.findings = []; r.plan.tasks = [];
  return Rules.normalize(r);
}

describe("OSM design: routes", () => {
  it("has the ten sections the views were grouped into", () => {
    expect(OSM_SECTIONS.map(s => s.label)).toEqual(["Product catalog", "Product mapping", "Fulfillment patterns", "Order model", "Orchestration",
      "Change & status control", "Process & tasks", "Integration", "Service order (SOM)", "Readiness & packaging"]);
    expect(ROUTES).toHaveLength(38);
  });
  it("matches the views open_osm_design accepts", () => {
    const py = readFileSync(resolve(process.cwd(), "../plugin/server/scd_studio/server.py"), "utf8");
    const list = py.slice(py.indexOf("OSM_VIEWS = ["), py.indexOf("]", py.indexOf("OSM_VIEWS = [")));
    expect([...list.matchAll(/"([a-z-]+\.[a-z-]+)"/g)].map(m => m[1])).toEqual(ROUTES);
  });
  it("falls back to the first section and tab, and keeps the product pick", () => {
    expect(osmRoute(undefined).t.id).toBe("products");
    expect(osmRoute("orchestration").t.id).toBe("plan");
    expect(osmRoute("nope.nope|P9")).toMatchObject({ s: { id: "catalog" }, pick: "P9" });
  });
});

describe("OSM design: every view renders", () => {
  for (const [name, room] of [["Northstar", seed], ["pilot", pilot]] as const)
    it(`for the ${name} room`, () => {
      for (const p of ROUTES) {
        show(room(), p);
        const t = osmRoute(p).t;
        expect(screen.getByRole("heading", { level: 2, name: t.title })).toBeTruthy();
        expect(within(screen.getByRole("navigation", { name: "OSM design views" })).getAllByRole("button")).toHaveLength(10);
        expect(screen.getByRole("button", { name: t.label, pressed: true })).toBeTruthy();
        cleanup();
      }
    });
});

describe("OSM design: what the tables compute", () => {
  it("shows a product characteristic with no mapping as one gap", () => {
    show(small(), "mapping.char-mapping");
    const rows = [...document.querySelectorAll("tbody tr")].map(tr => tr.textContent);
    expect(rows.find(t => t!.includes("Data allowance"))).toContain("Quota");
    expect(rows.find(t => t!.includes("Roaming"))).toContain("Missing: Not mapped");
    expect(gaps()).toBe(1);
  });
  it("orders the plan by the function sequence and waits across functions outside the pattern", () => {
    show(small(), "orchestration.plan");
    const rows = [...document.querySelectorAll("tbody tr")].map(tr => [...tr.querySelectorAll("td")].map(td => td.textContent));
    expect(rows.map(r => r[1])).toEqual(["Intake", "Provision"]);
    expect(rows[1][5]).toBe("Intake");  // Provision waits for Validate, which waits for Intake
    expect(rows[1][2]).toBe("Network");
  });
  it("walks a sample order and flags the steps the design can't carry out", () => {
    show(small(), "readiness.walkthrough");
    const steps = [...document.querySelectorAll("li.walk")];
    expect(steps.map(s => s.querySelector("b")!.textContent)).toEqual(["Order received", "Order recognised", "Order decomposed", "1. Intake", "2. Provision", "Order completed"]);
    expect(steps.map(s => s.classList.contains("ok"))).toEqual([true, false, true, false, true, false]);
  });
  it("counts a CFS with no SOM order item once, and not at all when SOM is out of scope", () => {
    const r = small(); r.room.scope = ["OSM COM", "OSM SOM"];
    show(r, "integration.com-som"); expect(gaps()).toBe(1); cleanup();
    show(small(), "integration.com-som"); expect(gaps()).toBe(0);
    expect(screen.getByText("SOM not in scope")).toBeTruthy();
  });
  it("lists failing configuration checks first", () => {
    show(small(), "readiness.checklist");
    const first = document.querySelector("tbody tr")!;
    expect(first.textContent).toContain("Missing");
    expect(screen.getByText(/checks pass/).textContent).toMatch(/^\d+ of \d+ checks pass$/);
  });
  it("opens a clicked item in the review queue", () => {
    const c = show(small(), "catalog.products");
    (screen.getAllByRole("button", { name: "Mobile Plan" })[0] as HTMLElement).click();
    expect(c.go).toHaveBeenCalledWith("review", "P");
  });
});
