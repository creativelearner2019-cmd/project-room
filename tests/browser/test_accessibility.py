"""Accessibility: axe-core (WCAG 2.2 A/AA rules) on every screen in both themes, and a keyboard-only walk-through.

- The screen switcher, the rail and the message live regions must have no violations at all.
- Whole screens are compared with tests/browser/baseline/a11y.json, the issues known when this test was
  added: a new kind of issue, or more of a known one on a screen, fails. Fixing one is fine; run with
  --update afterwards to lower the baseline.
- Keyboard: reach the switcher with Tab, open a screen with Enter, land on its heading, hear messages.
"""
import json
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import ROOT, browser_page, expect, run  # noqa: E402

AXE = (ROOT / "web" / "node_modules" / "axe-core" / "axe.min.js").read_text()
BASELINE = pathlib.Path(__file__).parent / "baseline" / "a11y.json"
TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]
SCREENS = ["Projects", "Project room", "Review", "Graph", "Service fulfillment", "Network & resources", "Plan", "Handoff", "Explore"]
STRICT = ["nav.tabs", "nav.rail", ".live"]


def axe(page, include=None) -> list[dict]:
    if not page.evaluate("typeof axe !== 'undefined'"):
        page.add_script_tag(content=AXE)
    if include:
        include = [s for s in include if page.locator(s).count()]
    ctx = ", ".join(include) if include else "document"
    return page.evaluate("async ([ctx, tags]) => (await axe.run(ctx === 'document' ? document : ctx, { runOnly: { type: 'tag', values: tags } })).violations"
                         ".map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target.join(' ') + ' — ' + (n.failureSummary || '').split('\\n')[1]) }))",
                         [ctx, TAGS])


def screen(page, name):
    page.get_by_role("navigation", name="Screens").get_by_role("button", name=name, exact=True).click()
    expect(page.get_by_role("navigation", name="Screens").get_by_role("button", name=name, exact=True)).to_have_attribute("aria-current", "page")
    page.wait_for_timeout(400)


def scan() -> dict:
    found: dict = {}
    with browser_page() as page:
        page.get_by_text("Northstar Systems").first.click()
        for theme in ["dark", "light"]:
            page.evaluate(f"document.documentElement.dataset.theme = '{theme}'")
            for name in SCREENS:
                screen(page, name)
                strict = axe(page, STRICT)
                assert not strict, f"{theme} · {name}: the switcher, rail or live regions have accessibility issues: {json.dumps(strict, indent=1)}"
                for v in axe(page):
                    found[f"{theme} · {name} · {v['id']}"] = {"count": len(v["nodes"]), "example": v["nodes"][0]}
    return dict(sorted(found.items()))


def keyboard():
    with browser_page() as page:
        page.get_by_text("Northstar Systems").first.click()
        nav = page.get_by_role("navigation", name="Screens")
        # the live regions are in the page before any message appears, so screen readers announce what arrives
        assert page.locator(".live[role=status][aria-live=polite]").count() == 1 and page.locator(".live[role=alert]").count() == 1
        # Tab reaches the switcher; Enter opens a screen; focus lands on the new screen's heading
        page.locator("body").focus()
        target = nav.get_by_role("button", name="Review", exact=True)
        for _ in range(120):
            page.keyboard.press("Tab")
            if target.evaluate("b => b === document.activeElement"):
                break
        else:
            raise AssertionError("Tab never reached the Review entry in the screen switcher")
        page.keyboard.press("Enter")
        expect(target).to_have_attribute("aria-current", "page")
        focused = page.evaluate("(() => { const a = document.activeElement; return [a.tagName, a.textContent.trim().slice(0, 60), !!a.closest('main')]; })()")
        assert focused[0] in ("H1", "H2") and focused[2], f"after Enter, focus is on {focused}, not the new screen's heading"
        # the next Tab continues inside the new screen
        page.keyboard.press("Tab")
        assert page.evaluate("!!document.activeElement.closest('main')"), "Tab after a screen switch left the screen"
        # an error is announced through the alert region
        nav.get_by_role("button", name="Project room", exact=True).click()
        page.get_by_role("button", name="Other decision…").first.click()
        page.get_by_role("dialog").get_by_role("button", name="Record decision").click()
        expect(page.locator(".live[role=alert] .toast")).to_have_text("A rationale is required for this decision.")
        assert page.locator(".live[role=status] .toast").count() == 0

    # a screen that isn't on a split page says where it opens, without the ↗ in its name
    with browser_page("web/dist/room.html") as page:
        nav = page.get_by_role("navigation", name="Screens")
        expect(nav.get_by_role("button", name="Graph, opens in the dashboard", exact=True)).to_be_visible()
        expect(nav.get_by_role("button", name="Handoff", exact=True)).to_be_visible()
        expect(page.get_by_role("navigation", name="Shortcuts").get_by_role("button", name="Explore, opens in the dashboard", exact=True)).to_be_visible()


def walk():
    found = scan()
    if "--update" in sys.argv:
        BASELINE.write_text(json.dumps(found, indent=1, ensure_ascii=False) + "\n")
        print(f"baseline: {len(found)} known issues written to {BASELINE.relative_to(ROOT)}")
    else:
        known = json.loads(BASELINE.read_text())
        worse = {k: v for k, v in found.items() if k not in known or v["count"] > known[k]["count"]}
        assert not worse, "new accessibility issues (fix them, or run with --update if intended):\n" + json.dumps(worse, indent=1, ensure_ascii=False)
    keyboard()


if __name__ == "__main__":
    run(walk)
