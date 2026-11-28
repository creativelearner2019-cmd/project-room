"""Build single-file HTML screens from the compiled TypeScript.

Usage: python3 build.py   (run `tsc -p web` first)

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
ORDER = ["model", "rules", "bridge", "ui", "screens-room", "screens-review", "screens-model", "screens-delivery", "screens-intake", "screens-extra", "screens-model2", "screens-team", "main"]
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


def page(title: str, screen: str, js: str, css: str, seed: str) -> str:
    return f"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<style>{css}</style>
</head>
<body>
<script>const __SCREEN__ = {json.dumps(screen)}; const __SEED__ = {seed};</script>
<script>{EMBED}</script>
<script>{js}</script>
</body>
</html>
"""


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
    js = "\n".join((WEB / "build" / f"{name}.js").read_text() for name in ORDER).replace("</", "<\\/")
    css = (WEB / "src" / "styles.css").read_text()
    seed = json.dumps(json.loads((ROOT / "data" / "room-northstar.json").read_text())).replace("</", "<\\/")
    dist = WEB / "dist"
    dist.mkdir(exist_ok=True)
    for screen, title in APP_SCREENS.items():
        (dist / f"{screen}.html").write_text(page(title, screen, js, css, seed))
    (dist / "dashboard.html").write_text(page("Telecom Design Studio — dashboard", "home", js, css, seed))
    pilot = ROOT / "data" / "room-pilot.json"
    if pilot.exists():  # pilot room extracted from a real document
        pseed = json.dumps(json.loads(pilot.read_text())).replace("</", "<\\/")
        (dist / "pilot-dashboard.html").write_text(page("Pilot — Consolidated Fulfillment Orchestration", "room", js, css, pseed))
    ui = ROOT / "plugin" / "server" / "scd_studio" / "ui"
    ui.mkdir(parents=True, exist_ok=True)
    for f in [x for x in dist.glob("*.html") if not x.name.startswith("pilot")]:
        shutil.copy(f, ui / f.name)
    seed_dir = ROOT / "plugin" / "server" / "scd_studio" / "seed"
    seed_dir.mkdir(exist_ok=True)
    shutil.copy(ROOT / "data" / "room-northstar.json", seed_dir / "room-northstar.json")
    print(f"Built {len(APP_SCREENS) + 1} pages, {len(js) // 1024} KB of script each.")


if __name__ == "__main__":
    main()
