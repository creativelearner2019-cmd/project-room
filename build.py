"""Build single-file HTML screens with Vite.

Usage: python3 build.py   (runs `npm run build` in web/; run `npm ci --prefix web` once first)

Vite (with vite-plugin-singlefile) bundles web/src into one self-contained page, web/build/app/index.html.
This script copies it once per screen and adds what differs per page: the title, the starting screen and
the seed room, plus the ontology, spec schema and sample workspace that the screens read at start.

Outputs
  web/dist/<screen>.html      one self-contained MCP App resource per screen
  web/dist/dashboard.html     static dashboard (opens on the portfolio home)
  python/scd_studio/ui/*.html copies served by the MCP server
"""
import json
import subprocess
import sys
import pathlib
import shutil

ROOT = pathlib.Path(__file__).parent
WEB = ROOT / "web"
APP_SCREENS = {
    "room": "Project room — readiness & gaps",
    "review": "Review queue",
    "graph": "Knowledge graph explorer",
    "sf": "Service Fulfillment viewer",
    "nrm": "Network & Resource viewer",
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
    subprocess.run(["npm", "run", "--silent", "build"], cwd=WEB, check=True, env={**__import__("os").environ, "VITE_CONFIG_NATIVE_IGNORE_WARNING": "true"})
    app = (WEB / "build" / "app" / "index.html").read_text()
    seed = json.dumps(json.loads((ROOT / "data" / "room-northstar.json").read_text())).replace("</", "<\\/")
    dist = WEB / "dist"
    dist.mkdir(exist_ok=True)
    for screen, title in APP_SCREENS.items():
        (dist / f"{screen}.html").write_text(page(title, screen, app, seed))
    (dist / "dashboard.html").write_text(page("Telecom Design Studio — dashboard", "home", app, seed))
    pilot = ROOT / "data" / "room-pilot.json"
    if pilot.exists():  # pilot room extracted from a real document
        pseed = json.dumps(json.loads(pilot.read_text())).replace("</", "<\\/")
        (dist / "pilot-dashboard.html").write_text(page("Pilot — Consolidated Fulfillment Orchestration", "room", app, pseed))
    ui = ROOT / "plugin" / "server" / "scd_studio" / "ui"
    ui.mkdir(parents=True, exist_ok=True)
    for f in [x for x in dist.glob("*.html") if not x.name.startswith("pilot")]:
        shutil.copy(f, ui / f.name)
    seed_dir = ROOT / "plugin" / "server" / "scd_studio" / "seed"
    seed_dir.mkdir(exist_ok=True)
    shutil.copy(ROOT / "data" / "room-northstar.json", seed_dir / "room-northstar.json")
    print(f"Built {len(APP_SCREENS) + 1} pages, {len(app) // 1024} KB of bundled script and styles each.")


if __name__ == "__main__":
    main()
