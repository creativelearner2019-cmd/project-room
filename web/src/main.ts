import "./styles.css";
import type { Room } from "./rules";
import { DemoBackend, HostBackend, applyTheme } from "./bridge";
import type { Backend } from "./bridge";
import { actionsPanel, h } from "./ui";
import type { Ctx } from "./ui";
import { screenHome, screenRoom } from "./screens-room";
import { screenReview } from "./screens-review";
import { screenGraph, screenNRM, screenSF } from "./screens-model";
import { screenExplore, screenHandoff, screenPlan } from "./screens-delivery";
import { panelCollapsed, progressPanel, tickSince } from "./screens-extra";

// App shell: routing, rendering, drawers and toasts. One bundle serves every screen;
// each MCP App resource just sets a different starting screen.

declare const __SEED__: Room;
declare const __SCREEN__: string;

export const SCREENS: [string, string, (c: Ctx) => HTMLElement][] = [
  ["home", "Projects", screenHome], ["room", "Project room", screenRoom], ["review", "Review", screenReview], ["graph", "Graph", screenGraph],
  ["sf", "Service fulfillment", screenSF], ["nrm", "Network & resources", screenNRM], ["plan", "Plan", screenPlan], ["handoff", "Handoff", screenHandoff], ["explore", "Explore", screenExplore],
];
export const WIDE = new Set(["graph", "sf", "nrm", "explore"]);

export const App = {
  be: null as any as Backend, room: null as any as Room, screen: "room", param: undefined as string | undefined, overlay: null as HTMLElement | null,
  async start() {
    const embedded = window.parent !== window;
    this.be = embedded ? new HostBackend() : new DemoBackend(__SEED__);
    applyTheme(localStorage.getItem("scd-theme") || "dark");
    this.screen = new URLSearchParams(location.search).get("screen") || __SCREEN__ || "room";
    try { this.room = await this.be.load(); } catch (e: any) {
      document.body.textContent = ""; document.body.appendChild(h("div", { style: "padding:40px" }, h("h2", {}, "Could not load the project room"), h("p", {}, String(e?.message || e)))); return;
    }
    if (this.be.theme) applyTheme(this.be.theme);
    if (this.be.initialView) { this.screen = "explore"; this.param = JSON.stringify(this.be.initialView); }
    this.render();
    // Live updates: the demo backend pushes changes from its simulated agent; in a host we poll while an agent works.
    this.be.onChange = (room: Room) => this.refresh(room);
    if (this.be.mode === "host") setInterval(() => this.poll(), 2500);
    setInterval(tickSince, 1000);
    if (this.be.resize) new ResizeObserver(() => this.be.resize!(document.documentElement.scrollHeight)).observe(document.body);
  },
  ctx(): Ctx {
    return {
      // room is read live: a drawer opened from this context after an action sees the room the action returned
      get room() { return App.room; }, be: this.be, screen: this.screen, param: this.param, dashboard: this.be.mode === "demo",
      go: (sc, p) => { this.screen = sc; this.param = p; this.overlay = null; this.render(); window.scrollTo(0, 0); },
      act: async (tool, args) => {
        try { const res = await this.be.call(tool, args); if (res.ok) { this.room = res.room; this.render(); } this.toast(res.message, !res.ok); return res.ok; }  // a refusal keeps the open form and its text
        catch (e: any) { this.toast(String(e?.message || e), true); return false; }
      },
      toast: (m, err) => this.toast(m, err),
      callRaw: (tool, args) => this.be.call(tool, args),
      setRoom: (room, screen, keepOverlay) => { this.room = room; if (screen) { this.screen = screen; this.param = undefined; } const ov = keepOverlay ? this.overlay : null; this.overlay = null; this.render(); if (ov) { this.overlay = ov; document.body.appendChild(ov); } },
      drawer: (title, body, footer) => this.showOverlay(h("div", {}, h("div", { class: "scrim", onclick: () => this.closeOverlay() }),
        h("div", { class: "drawer", role: "dialog", "aria-label": title }, h("header", {}, title, h("button", { onclick: () => this.closeOverlay(), "aria-label": "Close" }, "×")), h("div", { class: "body" }, body), footer ? h("footer", {}, footer) : null))),
      sheet: (title, sub, body, footer) => this.showOverlay(h("div", {}, h("div", { class: "scrim", onclick: () => this.closeOverlay() }),
        h("div", { class: "sheet", role: "dialog", "aria-label": title }, h("header", { style: "padding:16px" }, h("h2", { style: "margin:0;font-size:18px" }, title), h("div", { class: "meta" }, sub)),
          h("div", { class: "body", style: "flex:1;overflow:auto;padding:0 16px" }, body), footer ? h("footer", { style: "padding:12px 16px" }, footer) : null))),
      close: () => this.closeOverlay(),
    };
  },
  polling: false, stale: false,
  async poll() {
    const r = this.room; const busy = r.progress?.status === "running" || r.plan.run?.status === "running";
    if (!busy || this.polling || document.hidden) return;
    this.polling = true;
    try { const res = await this.be.call("get_room", {}); if (res?.room) this.refresh(res.room); } catch { /* keep the last state; try again next tick */ } finally { this.polling = false; }
  },
  // Re-render with new room state without losing an open drawer, the scroll position or text being typed.
  refresh(room: Room) {
    const typing = document.activeElement && ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName) || (document.activeElement as HTMLElement | null)?.isContentEditable;
    this.room = room;
    if (this.overlay || typing) { this.stale = true; const p = document.querySelector(".progress"); if (p) { const c = this.ctx(); const np = progressPanel(c, (p as HTMLElement).closest(".runbox") ? ["executing"] : undefined); if (np) p.replaceWith(np); } return; }
    const y = window.scrollY; this.render(); window.scrollTo(0, y);
  },
  showOverlay(el: HTMLElement) { this.closeOverlay(); this.overlay = el; document.body.appendChild(el); (el.querySelector("textarea, select, button") as HTMLElement | null)?.focus(); },
  closeOverlay() { const had = !!this.overlay; this.overlay?.remove(); this.overlay = null; if (had && this.stale) { this.stale = false; const y = window.scrollY; this.render(); window.scrollTo(0, y); } },
  toast(m: string, err = false) {
    document.querySelectorAll(".toast").forEach(t => t.remove());
    const t = h("div", { class: `toast ${err ? "err" : ""}`, role: "status" }, m); document.body.appendChild(t); setTimeout(() => t.remove(), err ? 6000 : 3500);
  },
  render() {
    this.stale = false; this.closeOverlay();
    const c = this.ctx(); const fn = (SCREENS.find(x => x[0] === this.screen) || SCREENS[1])[2];
    const r = this.room;
    const rail = h("nav", { class: "rail", "aria-label": "Screens" },
      h("button", { title: "Projects", onclick: () => c.go("home") }, "▦"), h("button", { title: "Project room", class: this.screen === "room" ? "on" : "", onclick: () => c.go("room") }, "‹›"),
      h("button", { title: "Explore", class: this.screen === "explore" ? "on" : "", onclick: () => c.go("explore") }, "◎"), h("div", { class: "grow" }),
      h("button", { title: "Theme", onclick: () => { const nt = document.documentElement.dataset.theme === "light" ? "dark" : "light"; localStorage.setItem("scd-theme", nt); applyTheme(nt); } }, "☾"),
      h("div", { class: "avatar", title: r.user.name }, r.user.initials || r.user.name.split(" ").map(x => x[0]).join("")));
    const tabs = h("div", { class: "tabs", role: "tablist" }, SCREENS.map(([id, label]) => h("button", { class: id === this.screen ? "on" : "", role: "tab", "aria-selected": id === this.screen, onclick: () => c.go(id) }, label)));
    const demo = this.be.mode === "demo" ? h("div", { class: "mode" }, "Demo mode — opened outside an AI host. Actions run against a local copy of the room with the same rules; nothing is saved. Acting as ",
      h("select", { onchange: (e: Event) => c.act("set_actor", { user_id: (e.target as HTMLSelectElement).value }), "aria-label": "Acting as" },
        r.people.map(p => h("option", { value: p.id, selected: p.name === r.user.name }, `${p.name} (${p.roles.join(", ").replace(/_/g, " ")})`)))) : null;
    const main = h("main", { class: "main" }, demo, tabs, fn(c));
    const shell = h("div", { class: `shell ${WIDE.has(this.screen) ? "wide" : ""} ${!WIDE.has(this.screen) && panelCollapsed() ? "collapsed" : ""}` }, main, WIDE.has(this.screen) ? null : actionsPanel(c));
    const toasts = [...document.querySelectorAll(".toast")];
    document.body.replaceChildren(h("div", { class: "strip" }), rail, shell, ...toasts);
  },
};
document.addEventListener("keydown", e => { if (e.key === "Escape") App.closeOverlay(); });
App.start();
