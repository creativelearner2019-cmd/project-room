"""Build single-file HTML screens with Vite.

Usage: python3 build.py   (runs `npm run build` in web/; run `npm ci --prefix web` once first)

Vite (with vite-plugin-singlefile) bundles web/src into self-contained pages, one per bundle
(web/build/<bundle>/index.html). Each screen page uses the bundle with only the diagram library it draws
(see web/vite.config.ts). This script copies a bundle per screen and adds what differs per page: the title,
the starting screen and the seed room, plus the ontology, spec schema and sample workspace.

Outputs
  web/dist/<screen>.html      one self-contained MCP App resource per screen
  web/dist/dashboard.html     static dashboard (opens on the portfolio home)
  python/scd_studio/ui/*.html copies served by the MCP server
"""
import json
import os
import subprocess
import sys
import pathlib
import shutil

ROOT = pathlib.Path(__file__).parent
WEB = ROOT / "web"
# screen -> bundle (web/vite.config.ts). The project room is the starting point, so it carries every view.
# core has no diagram library, graph has Cytoscape.js,
# flow has React Flow + dagre, full has both
BUNDLE = {"room": "full", "handoff": "core", "osm": "core", "graph": "graph", "nrm": "graph", "review": "flow", "sf": "flow", "plan": "flow", "explore": "full"}
APP_SCREENS = {
    "room": "Project room — readiness & gaps",
    "review": "Review queue",
    "graph": "Knowledge graph explorer",
    "sf": "Service Fulfillment viewer",
    "nrm": "Network & Resource viewer",
    "osm": "OSM design views",
    "plan": "Plan board",
    "handoff": "Handoff cockpit",
    "explore": "Exploration view",
}


def page(title: str, screen: str, app: str, seed: str) -> str:
    import html
    embeds = f"<script>const __SCREEN__ = {json.dumps(screen)}; const __SEED__ = {seed};</script>\n<script>{EMBED}</script>"
    assert app.count("<!--SCD-EMBEDS-->") == 1 and app.count("%SCD_TITLE%") == 1, "web/index.html must keep its two placeholders"
    return app.replace("%SCD_TITLE%", html.escape(title, quote=False)).replace("<!--SCD-EMBEDS-->", embeds)


def _embed() -> str:
    pkg = ROOT / "plugin" / "server" / "scd_studio"
    parts = {"__ONTOLOGY__": pkg / "ontology" / "scd-ontology.json", "__SPEC_SCHEMA__": pkg / "schemas" / "studio-model-spec.v2.schema.json",
             "__SAMPLE_WS__": ROOT / "data" / "sample-workspace-inventory.json"}
    return " ".join(f"const {k} = {json.dumps(json.loads(v.read_text()))};" for k, v in parts.items()).replace("</", "<\\/")


EMBED = ""


def main() -> None:
    global EMBED
    subprocess.run([sys.executable, str(ROOT / "tools" / "export_ontology.py")], check=True)
    EMBED = _embed()
    if not (WEB / "node_modules").exists():
        sys.exit("web/node_modules is missing: run `npm ci --prefix web` first.")
    shutil.rmtree(WEB / "build", ignore_errors=True)
    env = {**os.environ, "VITE_CONFIG_NATIVE_IGNORE_WARNING": "true"}
    apps = {}
    for b in sorted(set(BUNDLE.values()) | {"full"}):
        subprocess.run(["npx", "--no-install", "vite", "build", "--logLevel", "warn"], cwd=WEB, check=True, env={**env, "SCD_BUNDLE": b})
        apps[b] = (WEB / "build" / b / "index.html").read_text()
    subprocess.run(["npx", "--no-install", "vite", "build", "--logLevel", "warn", "--config", "vite.model.config.ts"], cwd=WEB, check=True, env=env)
    seed = json.dumps(json.loads((ROOT / "data" / "room-northstar.json").read_text())).replace("</", "<\\/")
    dist = WEB / "dist"
    dist.mkdir(exist_ok=True)
    for screen, title in APP_SCREENS.items():
        (dist / f"{screen}.html").write_text(page(title, screen, apps[BUNDLE[screen]], seed))
    (dist / "dashboard.html").write_text(page("SCD Developer Assistant — dashboard", "home", apps["full"], seed))
    pilot = ROOT / "data" / "room-pilot.json"
    if pilot.exists():  # pilot room extracted from a real document
        pseed = json.dumps(json.loads(pilot.read_text())).replace("</", "<\\/")
        (dist / "pilot-dashboard.html").write_text(page("Pilot — Consolidated Fulfillment Orchestration", "room", apps["full"], pseed))
    ui = ROOT / "plugin" / "server" / "scd_studio" / "ui"
    ui.mkdir(parents=True, exist_ok=True)
    for f in [x for x in dist.glob("*.html") if not x.name.startswith("pilot")]:
        shutil.copy(f, ui / f.name)
    seed_dir = ROOT / "plugin" / "server" / "scd_studio" / "seed"
    seed_dir.mkdir(exist_ok=True)
    shutil.copy(ROOT / "data" / "room-northstar.json", seed_dir / "room-northstar.json")
    sizes = ", ".join(f"{s} {(dist / f'{s}.html').stat().st_size // 1024} KB" for s in [*APP_SCREENS, "dashboard"])
    print(f"Built {len(APP_SCREENS) + 1} pages: {sizes}.")


if __name__ == "__main__":
    main()
