"""Service fulfillment shows each product specification's CFS with its Primary / Auxiliary relationship, and a
reviewer can set it; spec.json carries it as productSpecCfsMappings.relationship."""
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import browser_page, expect, run, toast  # noqa: E402


def walk():
    with browser_page() as page:
        page.get_by_role("navigation", name="Screens").get_by_role("button", name="Service fulfillment").click()
        box = page.locator("section.sec", has=page.get_by_role("heading", name="Product specification → customer-facing service relationships"))
        expect(box).to_be_visible()
        expect(box.get_by_text(re.compile(r"\d+ product specifications? · \d+ mappings?: \d+ primary, \d+ auxiliary"))).to_be_visible()
        sel = box.get_by_role("combobox").first
        name = sel.get_attribute("aria-label")
        sel.select_option("Auxiliary")
        toast(page, re.compile(r" is now Auxiliary\.$"))
        expect(page.get_by_role("combobox", name=name)).to_have_value("Auxiliary")
        box.scroll_into_view_if_needed()
        page.screenshot(path="/tmp/product_cfs.png", full_page=False)


if __name__ == "__main__":
    run(walk)
