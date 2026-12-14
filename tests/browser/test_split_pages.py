"""Each screen page carries only the diagram library it draws (web/vite.config.ts). Outside an AI host, a
screen that is not on the page opens in the static dashboard with the same selection; screens the page
carries still switch in place. (Inside a host the tab asks the assistant instead: test_host_bridge.py.)"""
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import ROOT, browser_page, expect, run, tab  # noqa: E402

UI = ROOT / "plugin" / "server" / "scd_studio" / "ui"


def libraries():
    """Which diagram library each page carries."""
    want = {"room": (True, True), "handoff": (False, False), "osm": (False, False), "graph": (True, False), "nrm": (True, False),
            "review": (False, True), "sf": (False, True), "plan": (False, True), "explore": (True, True), "dashboard": (True, True)}
    for name, (cy, rf) in want.items():
        text = (UI / f"{name}.html").read_text()
        got = ("cytoscape" in text, "graphlib" in text)  # Cytoscape.js; dagre (always with React Flow)
        assert got == (cy, rf), f"{name}.html carries Cytoscape={got[0]}, React Flow+dagre={got[1]}; expected {(cy, rf)}"
    sizes = {p.stem: p.stat().st_size for p in UI.glob("*.html")}
    assert sizes["handoff"] < sizes["review"] < sizes["dashboard"] and sizes["handoff"] < sizes["graph"] < sizes["dashboard"], sizes


def walk():
    libraries()
    with browser_page("web/dist/graph.html") as page:
        expect(page.get_by_role("navigation", name="Screens").get_by_role("button", name="Graph", exact=True)).to_have_attribute("aria-current", "page")
        # a screen this page carries switches in place
        tab(page, "Network & resources")
        expect(page.get_by_role("navigation", name="Screens").get_by_role("button", name="Network & resources", exact=True)).to_have_attribute("aria-current", "page")
        assert page.url.endswith("/graph.html"), page.url
        tab(page, "Graph")
        # a screen it doesn't carry opens in the dashboard, keeping the selected item
        nodes = page.get_by_role("group", name="Relationship diagram").get_by_role("button")
        review = page.get_by_role("button", name="Open in review queue")
        for i in range(nodes.count()):  # the first column holds source documents; pick the first item
            nodes.nth(i).click()
            if review.count():
                label = nodes.nth(i).get_attribute("aria-label").split(",")[0]
                break
        review.click()
        page.wait_for_url(re.compile(r"/dashboard\.html\?screen=review&param="))
        expect(page.get_by_role("navigation", name="Screens").get_by_role("button", name="Review", exact=True)).to_have_attribute("aria-current", "page")
        expect(page.locator("main")).to_contain_text(label)


if __name__ == "__main__":
    run(walk)
