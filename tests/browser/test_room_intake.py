"""Project room, New project and Add documents with the connectivity example (demo mode)."""
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import card, browser_page, drawer, expect, run, tab, toast  # noqa: E402


def walk():
    with browser_page() as page:
        # portfolio home
        expect(page.get_by_role("heading", name="Developer Assist")).to_be_visible()
        expect(page.get_by_text("Welcome, Maya Devlin")).to_be_visible()
        expect(page.get_by_role("img", name="Projects by status")).to_be_visible()
        page.get_by_role("button", name="View all projects").click()
        expect(page.get_by_role("heading", name="Projects", exact=True)).to_be_visible()
        expect(page.get_by_text("12 projects", exact=True)).to_be_visible()
        page.get_by_role("button", name="Back to the overview").click()

        # open the project room
        page.get_by_role("link", name="Northstar Systems").click() if page.get_by_role("link", name="Northstar Systems").count() else page.get_by_text("Northstar Systems").first.click()
        expect(page.get_by_role("heading", name="Northstar Systems")).to_be_visible()
        expect(page.get_by_text("4 open questions must be answered before the cartridge plan.")).to_be_visible()
        for s in ["Validation findings", "Captured documents", "Agent activity", "Readiness", "Formal approvals", "Model completeness"]:
            expect(page.get_by_role("heading", name=re.compile(s)).or_(page.locator(".sec-label", has_text=s)).first).to_be_visible()
        page.get_by_role("button", name="View audit log").click()
        d = drawer(page, "Audit log")
        expect(d.get_by_text("Append-only. Each entry is hash-chained to the previous one.")).to_be_visible()
        d.get_by_role("button", name="Close").click()

        # a document's ⋯ menu and its details
        page.get_by_role("button", name="Actions for connectivity-architecture.md").click()
        page.get_by_role("menuitem", name="View details").click()
        d = drawer(page, "connectivity-architecture.md")
        expect(d.get_by_text("Sections used as evidence")).to_be_visible()
        d.get_by_role("button", name="Close").click()

        # a disposition that needs a rationale is refused without one
        page.get_by_role("button", name="Other decision…").first.click()
        d = drawer(page, re.compile(r"Decide FD-\d"))
        d.get_by_role("button", name="Record decision").click()
        toast(page, "A rationale is required for this decision.")
        expect(d).to_be_visible()
        d.get_by_role("button", name="Close").click()

        # New project from the portfolio home
        page.get_by_title("Projects", exact=True).click()
        page.get_by_role("button", name="New project").first.click()
        d = drawer(page, "New project")
        d.get_by_role("button", name="Create project").click()
        expect(d.get_by_text("Give the project a name and a purpose.")).to_be_visible()
        d.get_by_label("Project name").fill("Harbor Fibre Wholesale")
        d.get_by_label("Purpose").fill("Wholesale fibre access cartridge")
        d.get_by_text("UIM", exact=True).click()
        d.get_by_role("button", name="Create project").click()
        toast(page, "Created Harbor Fibre Wholesale. Add documents to start.")

        # Capture documents opens straight after, in the page; use the connectivity example
        d = card(page, "Capture documents")
        expect(d.get_by_role("button", name="Upload")).to_be_disabled()
        d.get_by_role("button", name=re.compile("Use connectivity example")).click()
        expect(d.get_by_text("business-connectivity-example.md")).to_be_visible()
        expect(d.get_by_text("Ready", exact=True)).to_be_visible()
        d.get_by_label("Classification").select_option("Confidential")
        d.get_by_role("button", name="Upload").click()
        expect(d.get_by_text("Uploaded", exact=True)).to_be_visible()
        toast(page, re.compile(r"Uploaded 1 document\."))
        d.get_by_role("button", name="Close", exact=True).last.click()

        # the room shows the new document and the simulated validation activity
        expect(page.get_by_role("heading", name="Harbor Fibre Wholesale")).to_be_visible()
        row = page.locator("tr", has_text="business-connectivity-example.md")
        expect(row.locator("a")).to_have_attribute("title", re.compile("Confidential"))
        expect(row).to_contain_text("Awaiting extraction")
        expect(page.locator(".progress").filter(has_text="Validating documents")).to_be_visible()
        expect(page.get_by_role("button", name="Add documents")).to_be_disabled()
        expect(page.locator(".progress").filter(has_text="Completed · 3 steps")).to_be_visible(timeout=15000)
        expect(page.get_by_role("button", name="Add documents")).to_be_enabled()

        # a refused file: an old binary Office format
        page.get_by_role("button", name="Add documents").click()
        d = card(page, "Capture documents")
        d.locator("input[type=file]").set_input_files({"name": "old.doc", "mimeType": "application/msword", "buffer": b"\xd0\xcf\x11\xe0"})
        expect(d.get_by_text("Not accepted")).to_be_visible()
        expect(d.get_by_role("button", name="Upload")).to_be_disabled()
        d.get_by_role("button", name="Close", exact=True).last.click()

        # switching back through the portfolio keeps both rooms
        page.get_by_title("Projects", exact=True).click()
        expect(page.get_by_text("Northstar Systems").first).to_be_visible()
        tab(page, "Project room")


if __name__ == "__main__":
    run(walk)
