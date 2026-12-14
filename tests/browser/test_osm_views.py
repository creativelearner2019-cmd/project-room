"""OSM design screen (demo mode): the ten sections and their tabs, the product picker on the views that walk one
product, an item opening in the review queue, and no accessibility issues on any view in either theme."""
import json
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import browser_page, expect, run, tab  # noqa: E402
from test_accessibility import axe  # noqa: E402

SECTIONS = {"Product catalog": 2, "Product mapping": 3, "Fulfillment patterns": 3, "Order model": 5, "Orchestration": 6,
            "Change & status control": 3, "Process & tasks": 4, "Integration": 4, "Service order (SOM)": 3, "Readiness & packaging": 5}


def walk():
    with browser_page() as page:
        page.get_by_text("Northstar Systems").first.click()
        tab(page, "OSM design")
        nav = page.get_by_role("navigation", name="OSM design views")
        expect(nav.get_by_role("button")).to_have_count(10)
        expect(nav.get_by_role("button", name=re.compile("^Product catalog"))).to_have_attribute("aria-current", "page")
        expect(page.get_by_role("heading", level=2, name="Every product specification in the design, with what realizes it.")).to_be_visible()

        found = {}
        for theme in ["dark", "light"]:
            page.evaluate(f"document.documentElement.dataset.theme = '{theme}'")
            for section, n in SECTIONS.items():
                nav.get_by_role("button", name=re.compile("^" + re.escape(section))).click()
                tabs = page.get_by_role("group", name=f"{section} views").get_by_role("button")
                expect(tabs).to_have_count(n)
                for i in range(n):
                    tabs.nth(i).click()
                    expect(tabs.nth(i)).to_have_attribute("aria-pressed", "true")
                    expect(page.locator(".osm-foot")).to_contain_text(re.compile(r"gaps? in this view|No gaps in this view"))
                    for v in axe(page):
                        found[f"{theme} · {section} · {tabs.nth(i).inner_text()} · {v['id']}"] = v["nodes"][0]
        assert not found, "accessibility issues:\n" + json.dumps(found, indent=1)

        # the plan preview follows the product's pattern, in order, with what each component waits for
        nav.get_by_role("button", name=re.compile("^Orchestration")).click()
        page.get_by_role("group", name="Orchestration views").get_by_role("button", name="Plan preview").click()
        rows = page.locator(".osm-main tbody tr")
        expect(rows.first).to_contain_text("Order intake")
        expect(page.locator(".osm-main")).to_contain_text("Business Connectivity · 6 components")
        expect(rows.nth(3)).to_contain_text("Configure router")
        expect(rows.nth(3).locator("td").nth(5)).to_have_text("Provision access")

        # the sample order flags the missing recognition rule
        nav.get_by_role("button", name=re.compile("^Readiness")).click()
        page.get_by_role("group", name="Readiness & packaging views").get_by_role("button", name="Sample order").click()
        expect(page.locator("li.walk.bad").filter(has_text="Order recognised")).to_contain_text("No recognition rule selects the order")

        # a characteristic opens in the review queue
        nav.get_by_role("button", name=re.compile("^Product mapping")).click()
        page.get_by_role("group", name="Product mapping views").get_by_role("button", name="Characteristic mapping").click()
        page.locator(".osm-main tbody").get_by_role("button", name="Access bandwidth").click()
        expect(page.get_by_role("navigation", name="Screens").get_by_role("button", name="Review", exact=True)).to_have_attribute("aria-current", "page")

    # the pilot room: 51 products, picked from a list
    with browser_page("web/dist/pilot-dashboard.html") as page:
        tab(page, "OSM design")
        page.get_by_role("navigation", name="OSM design views").get_by_role("button", name=re.compile("^Orchestration")).click()
        pick = page.get_by_label("Product specification")
        expect(pick.locator("option")).to_have_count(51)
        pick.select_option(label="Broadband PS")
        expect(page.locator(".osm-main")).to_contain_text(re.compile(r"Broadband PS · \d+ components?"))


if __name__ == "__main__":
    run(walk)
