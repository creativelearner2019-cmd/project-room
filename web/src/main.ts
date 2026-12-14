import "./styles.css";
import type { Room } from "./rules";
import { DemoBackend, HostBackend, applyTheme } from "./bridge";
import type { Backend } from "./bridge";
import { actionsPanel, awaitingAssistant } from "./ui";
import { h } from "./vdom";
import type { El, Kid } from "./vdom";
import { render } from "preact";
import type { Ctx } from "./ui";
import { screenHome, screenRoom } from "./screens-room";
import { screenReview } from "./screens-review";
import { screenGraph, screenNRM, screenSF } from "./screens-model";
import { screenExplore, screenHandoff, screenPlan } from "./screens-delivery";
import { screenOSM } from "./screens-osm";
import { panelCollapsed, setHostSave, setPanelCollapsed } from "./screens-extra";

// App shell (Preact): routing, rendering, drawers and toasts. One bundle serves every screen;
// each MCP App resource just sets a different starting screen. App holds the state; paint() re-renders.

declare const __SEED__: Room;
declare const __SCREEN__: string;
// The screens this page is built with (vite.config.ts); null means every screen (Explore, the static dashboard).
declare const __PAGE_SCREENS__: string[] | null;
const ON_PAGE = (sc: string) => !__PAGE_SCREENS__ || __PAGE_SCREENS__.includes(sc);
// The host screen and its open tool for each screen, used when a screen is not on this page.
const HOST_SCREEN: Record<string, [string, string]> = {
  review: ["review queue", "open_review_queue"], graph: ["knowledge graph", "open_knowledge_graph"], sf: ["Service Fulfillment view", "open_service_fulfillment"],
  nrm: ["Network & Resource view", "open_network_resources"], plan: ["plan board", "open_plan_board"], explore: ["exploration view", "open_explore"],
};
/** The message that asks the host's assistant to open a screen this page doesn't carry, with what was selected. */
export function openScreenMessage(sc: string, p?: string): string {
  const [name, tool] = HOST_SCREEN[sc];
  if (sc === "explore" && p) return `Show this exploration view with propose_view: ${p}`;
  const item = (p || "").split("|")[0].replace(/^f:/, "");
  return `Open the ${name} (${tool})${item ? ` and select ${item}` : ""}.`;
}

export const SCREENS: [string, string, (c: Ctx) => Kid][] = [
  ["home", "Projects", screenHome], ["room", "Project room", screenRoom], ["review", "Review", screenReview], ["graph", "Graph", screenGraph],
  ["sf", "Service fulfillment", screenSF], ["nrm", "Network & resources", screenNRM], ["osm", "OSM design", screenOSM], ["plan", "Plan", screenPlan], ["handoff", "Outcome", screenHandoff], ["explore", "Explore", screenExplore],
];
/** One entry of the screen switcher or the rail. The current screen carries aria-current="page"; a screen this
 *  page doesn't carry says where it opens, in its accessible name and tooltip, and shows ↗ (hidden from screen readers). */
function navButton(c: Ctx, id: string, label: string, current: string, mode: "host" | "demo", o: { icon?: string; label?: string; noOn?: boolean }): El {
  const here = id === current, away = !ON_PAGE(id);
  const where = away ? (mode === "host" ? "opens through the assistant" : "opens in the dashboard") : "";
  const name = where ? `${label}, ${where}` : label;
  return h("button", { class: here && !o.noOn ? "on" : "", "aria-current": here ? "page" : undefined, "aria-label": o.icon || where ? name : undefined,
    title: o.icon ? name : where ? name : undefined, onclick: () => c.go(id) },
    o.icon ?? label, away && !o.icon ? h("span", { class: "away", "aria-hidden": "true" }, " ↗") : null);
}
/** After a screen switch, put focus on the new screen's main heading so its name is read and keyboard users start there. */
function focusScreen() {
  requestAnimationFrame(() => {
    const t = document.querySelector<HTMLElement>("main h1, main h2") || document.querySelector<HTMLElement>("main");
    if (!t) return;
    if (!t.hasAttribute("tabindex")) t.setAttribute("tabindex", "-1");
    t.focus({ preventScroll: true });
  });
}
export const WIDE = new Set(["graph", "sf", "nrm", "osm", "explore", "handoff"]);

interface Overlay { kind: "drawer" | "sheet" | "inline"; title: string; sub?: string; body: Kid; footer?: Kid }
interface Toast { m: string; err: boolean; id: number }

export const App = {
  be: null as any as Backend, room: null as any as Room, screen: "room", param: undefined as string | undefined,
  overlay: null as Overlay | null, toastNow: null as Toast | null, root: null as HTMLElement | null,
  async start() {
    const embedded = window.parent !== window;
    this.be = embedded ? new HostBackend() : new DemoBackend(__SEED__);
    // inside a host the sandboxed frame blocks downloads: the host downloads the file, or the server saves it
    const be = this.be;
    if (be.save) setHostSave(async (name, blob) => {
      try { const r = await be.save!(name, blob); this.toast(r.message, !r.ok); } catch (e: any) { this.toast(`Could not download ${name}: ${e?.message || e}`, true); }
    });
    applyTheme(localStorage.getItem("scd-theme") || "dark");
    const q = new URLSearchParams(location.search);
    this.screen = q.get("screen") || __SCREEN__ || "room"; this.param = q.get("param") || undefined;
    this.root = document.createElement("div"); this.root.id = "root"; this.root.style.display = "contents"; document.body.appendChild(this.root);
    try { this.room = await this.be.load(); } catch (e: any) {
      render(h("div", { style: "padding:40px" }, h("h2", {}, "Could not load the project room"), h("p", {}, String(e?.message || e))), this.root); return;
    }
    if (this.be.theme) applyTheme(this.be.theme);
    if (this.be.initialView) { this.screen = "explore"; this.param = JSON.stringify(this.be.initialView); }
    else if (this.be.initialParam) this.param = this.be.initialParam;  // e.g. open_osm_design(view="orchestration.plan")
    if (!ON_PAGE(this.screen)) {  // asked for a screen this page doesn't carry: show the page's own screen and hand that one on
      const [sc, p] = [this.screen, this.param]; this.screen = __SCREEN__; this.param = undefined; this.render(); this.ctx().go(sc, p);
    } else this.render();
    // Live updates: the demo backend pushes changes from its simulated agent; in a host we poll while an agent works.
    this.be.onChange = (room: Room) => this.refresh(room);
    if (this.be.mode === "host") setInterval(() => this.poll(), 2500);
  },
  ctx(): Ctx {
    return {
      // room is read live: a drawer opened from this context after an action sees the room the action returned
      get room() { return App.room; }, be: this.be, screen: this.screen, param: this.param, dashboard: this.be.mode === "demo",
      go: (sc, p) => {
        if (!ON_PAGE(sc)) {
          // This page is built without that screen's diagram library: in a host, ask the assistant to open the
          // screen; outside one, open it in the static dashboard, which carries every screen.
          if (this.be.mode === "host") { const m = openScreenMessage(sc, p); this.be.ask(m).then(() => this.toast(`Asked the assistant to open the ${HOST_SCREEN[sc][0]}.`), e => this.toast(String(e?.message || e), true)); }
          else location.href = `dashboard.html?screen=${encodeURIComponent(sc)}${p ? `&param=${encodeURIComponent(p)}` : ""}`;
          return;
        }
        const moved = sc !== this.screen;
        this.screen = sc; this.param = p; this.overlay = null; this.render(); window.scrollTo(0, 0);
        if (moved) focusScreen();
      },
      act: async (tool, args) => {
        try { const res = await this.be.call(tool, args); if (res.ok) { this.room = res.room; this.render(); } this.toast(res.message, !res.ok); return res.ok; }  // a refusal keeps the open form and its text
        catch (e: any) { this.toast(String(e?.message || e), true); return false; }
      },
      toast: (m, err) => this.toast(m, err),
      callRaw: (tool, args) => this.be.call(tool, args),
      setRoom: (room, screen, keepOverlay) => { this.room = room; if (screen) { this.screen = screen; this.param = undefined; } if (keepOverlay) { this.stale = false; this.paint(); } else this.render(); },
      drawer: (title, body, footer) => this.showOverlay({ kind: "drawer", title, body, footer }),
      sheet: (title, sub, body, footer) => this.showOverlay({ kind: "sheet", title, sub, body, footer }),
      inline: (title, sub, body, footer) => this.showOverlay({ kind: "inline", title, sub, body, footer }),
      get inlineCard() { const o = App.overlay; return o && o.kind === "inline" ? App.inlineView(o) : null; },
      close: () => this.closeOverlay(),
    };
  },
  polling: false, stale: false, stamp: "",
  // Keeps every open screen current, whoever changes the room (the assistant in the chat, another screen, a sync).
  // While something runs it reloads the room each tick; otherwise it asks the server only when the room file last
  // changed (room_stamp, a few bytes) and reloads when that moves.
  async poll() {
    const r = this.room; const busy = r.progress?.status === "running" || r.plan.run?.status === "running" || awaitingAssistant(r);
    if (this.polling || document.hidden) return;
    this.polling = true;
    try {
      let reload = busy;
      // the first tick also reloads: a screen reopened from an older message starts from that message's copy
      if (!busy) { const st: any = await this.be.call("room_stamp", {}); if (st?.stamp && st.stamp !== this.stamp) { reload = true; this.stamp = st.stamp; } }
      if (reload) { const res = await this.be.call("get_room", {}); if (res?.room) this.refresh(res.room); }
    } catch { /* keep the last state; try again next tick */ } finally { this.polling = false; }
  },
  // Re-render with new room state without losing an open drawer, the scroll position or text being typed.
  // An open drawer is its own subtree, so the screen behind it updates; text being typed on the screen defers the update.
  refresh(room: Room) {
    const a = document.activeElement as HTMLElement | null;
    const typing = !!a && (["INPUT", "TEXTAREA"].includes(a.tagName) || a.isContentEditable) && !a.closest(".drawer, .sheet, .inline-card");
    this.room = room;
    if (typing) { this.stale = true; return; }
    const y = window.scrollY; this.paint(); window.scrollTo(0, y);
  },
  showOverlay(o: Overlay) {
    this.closeOverlay(); this.overlay = o; this.paint();
    (this.root!.querySelector(".drawer textarea, .drawer select, .drawer button, .sheet textarea, .sheet select, .sheet button, .inline-card input, .inline-card textarea, .inline-card button") as HTMLElement | null)?.focus();
    if (o.kind === "inline") this.root!.querySelector(".inline-card")?.scrollIntoView({ block: "nearest" });
  },
  closeOverlay() {
    const had = !!this.overlay; this.overlay = null;
    if (had) { const y = window.scrollY; this.stale = false; this.paint(); window.scrollTo(0, y); }
  },
  toastTimer: 0 as any,
  toast(m: string, err = false) {
    clearTimeout(this.toastTimer); this.toastNow = { m, err, id: Date.now() }; this.paint();
    this.toastTimer = setTimeout(() => { this.toastNow = null; this.paint(); }, err ? 6000 : 3500);
  },
  render() { this.stale = false; this.overlay = null; this.paint(); },
  // Cards that open in the page between the Ask box and the headline (wireframe p3, p5, p9, p23): capture documents,
  // edit project. Not modal: the page stays usable around them.
  inlineView(o: Overlay): El {
    const close = () => this.closeOverlay();
    // a sub-line with "·" names the agent (above the title); any other sub-line describes the card (below a larger title)
    const lead = !!o.sub && !o.sub.includes("·");
    return h("section", { class: `inline-card${lead ? " lead" : ""}`, "aria-label": o.title },
      h("header", {}, h("div", { style: "flex:1;min-width:0" }, o.sub && !lead ? h("div", { class: "meta" }, o.sub) : null, h("b", {}, o.title), lead ? h("p", { class: "meta lead-sub" }, o.sub) : null),
        h("button", { class: "x", onclick: close, "aria-label": `Close ${o.title}` }, "×")),
      h("div", { class: "body" }, o.body), o.footer ? h("footer", {}, o.footer) : null);
  },
  overlayView(o: Overlay): El | null {
    const close = () => this.closeOverlay();
    if (o.kind === "inline") return null;
    // The left drawer (wireframe p7, p10–p12) sits beside the page and pushes it aside; it doesn't dim it.
    if (o.kind === "drawer") return h("div", {},
      h("div", { class: "drawer", role: "dialog", "aria-label": o.title }, h("header", {}, o.title, h("button", { onclick: close, "aria-label": "Close" }, "×")), h("div", { class: "body" }, o.body), o.footer ? h("footer", {}, o.footer) : null));
    return h("div", {}, h("div", { class: "scrim", onclick: close }),
      h("div", { class: "sheet", role: "dialog", "aria-label": o.title }, h("header", { style: "padding:16px" }, h("h2", { style: "margin:0;font-size:18px" }, o.title), h("div", { class: "meta" }, o.sub)),
        h("div", { class: "body", style: "flex:1;overflow:auto;padding:0 16px" }, o.body), o.footer ? h("footer", { style: "padding:12px 16px" }, o.footer) : null));
  },
  paint() {
    const c = this.ctx(); const fn = (SCREENS.find(x => x[0] === this.screen) || SCREENS[1])[2];
    const r = this.room;
    // The left rail is the navigation (wireframe: no tab bar). Panel toggle, Projects, Project room, then the
    // screens added beyond the wireframe, each with its name as tooltip and accessible name.
    const nb = (id: string, label: string, icon: string) => navButton(c, id, label, this.screen, this.be.mode, { icon });
    const rail = h("nav", { class: "rail", "aria-label": "Screens" },
      h("button", { class: "railtop", title: panelCollapsed() ? "Show actions and communications" : "Hide actions and communications", "aria-label": panelCollapsed() ? "Show actions panel" : "Hide actions panel",
        "aria-pressed": !panelCollapsed(), onclick: () => { setPanelCollapsed(!panelCollapsed()); this.paint(); } }, "◫"),
      nb("home", "Projects", "‹"), nb("room", "Project room", "‹›"), nb("review", "Review", "☑"),
      h("div", { class: "railsep", "aria-hidden": "true" }),
      nb("graph", "Graph", "⌘"), nb("sf", "Service fulfillment", "⇢"), nb("nrm", "Network & resources", "⧉"), nb("osm", "OSM design", "▦"), nb("plan", "Plan", "☰"), nb("handoff", "Outcome", "▤"), nb("explore", "Explore", "◎"),
      h("div", { class: "grow" }),
      h("button", { title: "Theme", "aria-label": "Switch between light and dark theme", onclick: () => { const nt = document.documentElement.dataset.theme === "light" ? "dark" : "light"; localStorage.setItem("scd-theme", nt); applyTheme(nt); } }, "☾"),
      h("div", { class: "avatar", title: r.user.name }, r.user.initials || r.user.name.split(" ").map(x => x[0]).join("")));
    const demo = this.be.mode === "demo" ? h("div", { class: "mode" }, "Demo mode — opened outside an AI host. Actions run against a local copy of the room with the same rules; nothing is saved. Acting as ",
      h("select", { onchange: (e: Event) => c.act("set_actor", { user_id: (e.target as HTMLSelectElement).value }), "aria-label": "Acting as", value: r.people.find(p => p.name === r.user.name)?.id },
        r.people.map(p => h("option", { value: p.id, selected: p.name === r.user.name }, `${p.name} (${p.roles.join(", ").replace(/_/g, " ")})`)))) : null;
    const main = h("main", { class: "main" }, demo, fn(c));
    const pushed = this.overlay?.kind === "drawer";
    const shell = h("div", { class: `shell ${WIDE.has(this.screen) ? "wide" : ""} ${!WIDE.has(this.screen) && panelCollapsed() ? "collapsed" : ""} ${pushed ? "pushed" : ""}` }, main, WIDE.has(this.screen) || pushed ? null : actionsPanel(c));  // the discussion beside the page takes the panel's place, as in the recording
    const t = this.toastNow;
    render(h("div", { style: "display:contents" }, h("div", { class: "strip" }), rail, shell, this.overlay ? this.overlayView(this.overlay) : null,
      // Two live regions that stay in the page, so screen readers announce each message as it appears:
      // confirmations politely, errors at once.
      h("div", { class: "live", role: "status", "aria-live": "polite" }, t && !t.err ? h("div", { key: t.id, class: "toast" }, t.m) : null),
      h("div", { class: "live", role: "alert", "aria-live": "assertive" }, t && t.err ? h("div", { key: t.id, class: "toast err" }, t.m) : null)), this.root!);
  },
};
document.addEventListener("keydown", e => { if (e.key === "Escape") App.closeOverlay(); });
App.start();
