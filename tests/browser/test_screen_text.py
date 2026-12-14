"""Every screen's visible text must match the recorded baseline (tests/browser/baseline/*.txt).

Diagrams (SVG, canvas and anything inside .diagram) are left out: they are checked by the walk-throughs
through their accessible names. Record a new baseline with:  python3 tests/browser/test_screen_text.py --record
Screenshots for a side-by-side layout check go to $SHOTS when it is set.
"""
import difflib
import os
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import Errors, ROOT, HEADLESS, serve  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

BASE = pathlib.Path(__file__).parent / "baseline"
SCREENS = [("home", None), ("home-all", "View all projects"), ("room", None), ("review", None), ("graph", None), ("graph-osm", "OSM orchestration layer"),
           ("sf", None), ("nrm", None), ("osm", None), ("plan", None), ("handoff", None), ("explore", None)]
TABS = {"room": "Project room", "review": "Review", "graph": "Graph", "graph-osm": "Graph", "sf": "Service fulfillment", "nrm": "Network & resources", "osm": "OSM design",
        "plan": "Plan", "handoff": "Outcome", "explore": "Explore"}
TEXT = """() => { const c = document.body.cloneNode(true);
  c.querySelectorAll('svg, canvas, .diagram, script, style, .toast').forEach(e => e.remove());
  document.body.appendChild(c); c.style.cssText = 'position:absolute;left:-99999px;top:0;width:1440px';
  const t = c.innerText; c.remove(); return t.split('\\n').map(x => x.replace(/\\s+/g, ' ').trim()).filter(Boolean).join('\\n'); }"""


def capture() -> dict[str, str]:
    out, errors = {}, Errors()
    shots = os.environ.get("SHOTS")
    with serve() as base, sync_playwright() as p:
        b = p.chromium.launch(headless=HEADLESS)
        ctx = b.new_context(viewport={"width": 1440, "height": 1000}, timezone_id="UTC", locale="en-US")
        page = ctx.new_page(); errors.watch(page)
        page.goto(f"{base}/web/dist/dashboard.html"); page.wait_for_load_state("networkidle")
        for name, button in SCREENS:
            if name.startswith("home"):
                page.get_by_title("Projects", exact=True).click()
            else:
                if name == "room":
                    page.get_by_text("Northstar Systems").first.click()
                page.get_by_role("navigation", name="Screens").get_by_role("button", name=TABS[name], exact=True).click()
            if button:
                page.get_by_role("button", name=button).click()
            page.wait_for_timeout(400)
            out[name] = page.evaluate(TEXT)
            if shots:
                pathlib.Path(shots).mkdir(parents=True, exist_ok=True)
                page.screenshot(path=f"{shots}/{name}.png", full_page=True)
        errors.check()
        b.close()
    return out


def walk():
    got = capture()
    if "--record" in sys.argv:
        BASE.mkdir(exist_ok=True)
        for k, v in got.items():
            (BASE / f"{k}.txt").write_text(v + "\n")
        print(f"recorded {len(got)} screens")
        return
    bad = []
    for k, v in got.items():
        want = (BASE / f"{k}.txt").read_text().rstrip("\n")
        if v != want:
            bad.append(k + ":\n" + "\n".join(list(difflib.unified_diff(want.splitlines(), v.splitlines(), "baseline", "now", lineterm="", n=1))[:40]))
    assert not bad, "screen text differs from the baseline:\n" + "\n\n".join(bad)


if __name__ == "__main__":
    walk()
    print("test_screen_text: PASS")
