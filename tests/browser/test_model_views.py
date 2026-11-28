"""Service Fulfillment existing-vs-proposed with the sample workspace, the Graph "OSM orchestration layer" view,
Network & resources, and the Explore flow and compare views (demo mode).

Diagram nodes are reached through their accessible names ("<label>, <status>"), which every diagram keeps
whatever library draws it."""
import json
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import browser_page, expect, run, tab, toast  # noqa: E402


def section(page, label):
    return page.locator("section.sec", has=page.locator(".sec-label", has_text=re.compile(f"^{label}$")))


def walk():
    with browser_page() as page:
        page.get_by_text("Northstar Systems").first.click()

        # ---- Service Fulfillment
        tab(page, "Service fulfillment")
        expect(page.get_by_role("group", name="End-to-end fulfillment flow")).to_be_visible()
        expect(page.get_by_text("Net-new workspace · no existing baseline to compare")).to_be_visible()
        cat = section(page, "Catalog mapping")
        expect(cat.locator("thead")).to_contain_text("Product Spec")
        page.get_by_role("button", name="Implementation view").click()
        expect(page.get_by_role("button", name="Implementation view")).to_have_class(re.compile(r"\bon\b"))
        page.get_by_role("button", name="Business view").click()
        # select a step in the flow
        flow = page.get_by_role("group", name="End-to-end fulfillment flow")
        step = flow.get_by_role("button").first
        step_label = step.get_attribute("aria-label")
        step.click()
        expect(page.locator(".card", has=page.get_by_role("button", name="Review this step"))).to_contain_text(step_label.split(",")[0])
        # existing vs proposed
        evp = section(page, "Existing vs proposed")
        expect(evp.locator("h3")).to_have_text("Net-new workspace: there is no baseline to compare with.")
        evp.get_by_role("button", name="Use the sample OSM COM workspace").click()
        toast(page, re.compile(r"Workspace imported: \d+ projects, \d+ entities\."))
        evp = section(page, "Existing vs proposed")
        expect(evp.locator("h3")).to_contain_text(re.compile(r"^\d+ new, \d+ changed, \d+ unchanged; \d+ existing entities untouched\.$"))
        expect(evp).to_contain_text("Baseline: ")
        expect(evp.locator("tbody tr").first).to_be_visible()
        expect(page.get_by_text(re.compile(r"Incremental update of \d+ existing projects"))).to_be_visible()
        evp.get_by_role("button", name="Re-import sample").click()
        toast(page, re.compile(r"Workspace imported"))

        # ---- Graph: default and OSM orchestration layer
        tab(page, "Graph")
        g = page.get_by_role("group", name="Relationship diagram")
        expect(g).to_be_visible()
        expect(page.locator(".legend").first).to_contain_text("Dashed line = not yet approved")
        page.get_by_role("button", name="OSM orchestration layer").click()
        expect(page.get_by_role("button", name="OSM orchestration layer")).to_have_class(re.compile(r"\bon\b"))
        g = page.get_by_role("group", name="Relationship diagram")
        for col in ["Catalog", "Orders & PSR", "Orchestration", "Tasks & runtime"]:
            expect(g.get_by_text(col, exact=True).first).to_be_attached()
        node = g.get_by_role("button", name=re.compile(r", (Approved|Proposed|Inferred|Incomplete|Conflict)$")).first
        name = node.get_attribute("aria-label").rsplit(",", 1)[0]
        node.click()
        expect(page.get_by_role("button", name="Clear selection")).to_be_visible()
        expect(section(page, "Connected items")).to_be_visible()
        expect(page.locator("section.sec h3", has_text=name).first).to_be_visible()
        page.get_by_role("button", name="Clear selection").click()
        expect(page.get_by_role("button", name="Clear selection")).to_have_count(0)
        page.get_by_role("button", name="Include fulfillment steps").click()
        expect(page.get_by_role("group", name="Relationship diagram").get_by_text("Fulfillment steps", exact=True)).to_be_attached()

        # ---- Network & resources: reverse trace
        tab(page, "Network & resources")
        miss = section(page, "Missing network & resource information")
        expect(miss.locator("h3")).to_contain_text(re.compile(r"^\d+ gaps?$"))
        miss.locator("tbody tr").first.click()
        expect(section(page, "Reverse trace").locator("tbody tr").first).to_be_visible()

        # ---- Explore: presets, flow, compare, refused spec, own spec, save
        tab(page, "Explore")
        page.get_by_role("button", name="› Fulfillment patterns as flows").click()
        view = page.locator(".card", has=page.locator(".sec-label", has_text="Exploration view"))
        expect(view.locator("h3")).to_have_text("Fulfillment patterns")
        expect(view.locator(".flowrow").first).to_be_visible()
        expect(view.locator("ol.flow li").first).to_be_visible()
        page.get_by_role("button", name="› What changed since the last approved spec?").click()
        expect(view.locator("h3")).to_have_text("Approved spec vs current draft")
        expect(view).to_contain_text("Nothing to compare: v1 or draft does not exist in this room.")
        page.get_by_role("button", name="› (Unsafe) Build me a custom HTML page").click()
        expect(page.get_by_text("Refused by validation")).to_be_visible()
        expect(page.locator(".why").first).to_contain_text('Field "html" is not allowed in a view spec.')
        page.get_by_role("button", name="› Graph of the OSM orchestration layer").click()
        expect(view.locator("h3")).to_have_text("Orders, orchestration, tasks and runtime")
        expect(view.get_by_role("group", name="Relationship diagram")).to_be_visible()
        page.get_by_role("button", name="› Chart items by review status").click()
        expect(view.get_by_role("img", name="Items by review status")).to_be_visible()
        page.get_by_role("button", name="› Matrix of item types by status").click()
        expect(view.locator("table.t")).to_be_visible()
        # compare two source versions: a hand-written spec
        ta = page.get_by_label("View spec JSON")
        ta.fill(json.dumps({"type": "compare", "title": "S1 vs S2", "compare": {"kind": "source", "a": "S1", "b": "S2"}}))
        page.get_by_role("button", name="Validate and draw").click()
        expect(view.locator("h3")).to_have_text("S1 vs S2")
        expect(view.locator("table.t thead")).to_contain_text("Location")
        ta = page.get_by_label("View spec JSON")
        ta.fill("{not json")
        page.get_by_role("button", name="Validate and draw").click()
        toast(page, "That is not valid JSON.")
        ta.fill(json.dumps({"type": "table", "title": "Conflicts", "filter": {"statuses": ["conflict"]}}))
        page.get_by_role("button", name="Validate and draw").click()
        page.get_by_role("button", name="Save view to room").click()
        toast(page, "View saved to the project room.")
        expect(page.get_by_role("button", name="Conflicts · Maya Devlin")).to_be_visible()
        view.locator("tbody tr").first.click()
        expect(page.locator("section.sec", has_text="Item under review")).to_be_visible()


if __name__ == "__main__":
    run(walk)
