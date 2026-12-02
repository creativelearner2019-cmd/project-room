"""Project room, New project (Create your project) and Add documents with the connectivity example (demo mode)."""
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import open_fold, card, browser_page, drawer, expect, run, tab, toast  # noqa: E402


def walk():
    with browser_page() as page:
        # portfolio home
        expect(page.get_by_role("heading", name="SCD Developer Assistant")).to_be_visible()
        expect(page.get_by_text("Welcome, Maya Devlin")).to_be_visible()
        expect(page.get_by_role("img", name="Projects by status")).to_be_visible()
        page.get_by_role("button", name="View all projects").click()
        expect(page.get_by_role("heading", name="Projects", exact=True)).to_be_visible()
        expect(page.get_by_text("12 projects", exact=True)).to_be_visible()
        page.get_by_role("button", name="Back to the overview").click()

        # open the project room
        page.get_by_role("link", name="Northstar Systems").click() if page.get_by_role("link", name="Northstar Systems").count() else page.get_by_text("Northstar Systems").first.click()
        expect(page.get_by_role("heading", name="Northstar Systems")).to_be_visible()
        expect(page.get_by_text("4 validation errors. Answer the questions to continue.")).to_be_visible()
        open_fold(page)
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

        # Resolve findings: one decision per finding, recorded together; decisions other than answers need a rationale
        page.get_by_role("button", name="Resolve findings").click()
        d = drawer(page, "Resolve findings")
        d.get_by_label("Decision for FD-2").select_option("deferred")
        d.get_by_label("Decision for FD-4").select_option("rejected")
        d.get_by_role("button", name="Record decisions").click()
        expect(d.get_by_text(re.compile(r"A rationale is needed for FD-2, FD-4"))).to_be_visible()
        d.get_by_label("Rationale for FD-4").fill("Covered by the activation runbook")
        d.get_by_label("Shared rationale").fill("Decided in the design review")
        d.get_by_role("button", name="Record decisions").click()
        toast(page, "Recorded 2 decisions.")
        expect(page.locator(".fitem", has_text="Activation failure behaviour not specified")).to_contain_text(re.compile("rejected", re.I))

        # a disposition that needs a rationale is refused without one
        page.get_by_role("button", name=re.compile(r"^Answer FD-")).first.click()
        page.get_by_role("dialog", name="Project discussion").get_by_role("button", name="Other decision…").click()
        d = drawer(page, re.compile(r"Decide FD-\d"))
        d.get_by_role("button", name="Record decision").click()
        toast(page, "A rationale is required for this decision.")
        expect(d).to_be_visible()
        d.get_by_role("button", name="Close").click()

        # New project from the portfolio home: the "Create your project" card
        page.get_by_title("Projects", exact=True).click()
        page.get_by_role("button", name="New project").first.click()
        d = card(page, "Create your project")
        expect(d.get_by_label("Project owner")).to_have_value("Maya Devlin")
        d.get_by_role("button", name="Save project").click()
        expect(d.get_by_text("Give the project a name.")).to_be_visible()
        d.get_by_label("Project name").fill("Harbor Fibre Wholesale")
        d.get_by_label("Project description").fill("Wholesale fibre access cartridge")
        d.get_by_label("Lifecycle state").select_option("Active")
        d.get_by_label("Jira references").fill("bad key")
        d.get_by_role("button", name="Save project").click()
        expect(d.get_by_text("Not a Jira key: bad key (expected e.g. SCD-104).")).to_be_visible()
        d.get_by_label("Jira references").fill("SCD-104, SCD-108")
        d.get_by_label("Release").fill("26.1")
        d.get_by_text("Additional settings").click()
        d.get_by_text("UIM", exact=True).click()
        d.get_by_role("button", name="Save project").click()
        toast(page, "Created Harbor Fibre Wholesale. Add documents to start.")

        # Capture documents opens straight after, in the page; choosing the sample pack uploads it and starts the review at once
        d = card(page, "Capture documents")
        expect(d).to_contain_text("Document agent · Capture and review")
        d.get_by_label("Classification").select_option("Confidential")
        d.get_by_role("button", name=re.compile("Use sample pack")).click()
        toast(page, re.compile(r"Uploaded 1 document\."))
        expect(page.get_by_role("region", name="Capture documents")).to_have_count(0)  # every file accepted: the card closes

        # the room shows the new document and the simulated validation activity
        expect(page.get_by_role("heading", name="Harbor Fibre Wholesale", exact=True)).to_be_visible()
        row = page.locator(".drow", has_text="business-connectivity-example.md")
        expect(row.locator("a")).to_have_attribute("title", re.compile("Confidential"))
        expect(row).to_contain_text("Awaiting extraction")
        card_ = page.locator(".progress").filter(has_text="Validating documents")
        expect(card_).to_be_visible()
        expect(card_).to_contain_text("Source review agent · Document checks")
        expect(card_).to_contain_text("0 of 1 document reviewed. Checking fields, formats, and discrepancies.")
        expect(card_).to_contain_text("Checking required fields, formats, and discrepancies")
        expect(page.get_by_role("button", name="Add documents")).to_be_disabled()
        expect(page.locator(".progress").filter(has_text="Completed · 1 step")).to_be_visible(timeout=15000)
        expect(page.locator(".progress")).to_contain_text("Reviewed")
        expect(page.get_by_role("button", name="Add documents")).to_be_enabled()

        # a refused file: an old binary Office format
        page.get_by_role("button", name="Add documents").click()
        d = card(page, "Capture documents")
        d.locator("input[type=file]").set_input_files({"name": "old.doc", "mimeType": "application/msword", "buffer": b"\xd0\xcf\x11\xe0"})
        expect(d.get_by_text("Not accepted")).to_be_visible()
        expect(d.get_by_role("button", name="Upload")).to_have_count(0)
        d.get_by_role("button", name="Close", exact=True).last.click()

        # switching back through the portfolio keeps both rooms
        page.get_by_title("Projects", exact=True).click()
        expect(page.get_by_text("Northstar Systems").first).to_be_visible()
        tab(page, "Project room")


if __name__ == "__main__":
    run(walk)
