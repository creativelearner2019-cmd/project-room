"""Edit project: details, people and roles, delete (at once); and room search (demo mode)."""
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import card, act_as, browser_page, drawer, expect, run, tab, toast  # noqa: E402


def walk():
    with browser_page() as page:
        page.get_by_text("Northstar Systems").first.click()

        # search from the review screen
        tab(page, "Review")
        box = page.get_by_label("Search the room")
        box.fill("router")
        box.press("Enter")
        hits = page.locator(".hits .item")
        expect(hits.first).to_be_visible()
        kinds = set(t.split(" · ")[0] for t in hits.locator(".meta").all_inner_texts())
        assert {"item", "section"} <= kinds, kinds
        box.fill("zzqqxx")
        page.get_by_role("button", name="Search", exact=True).click()
        expect(page.locator(".hits").get_by_text("No matches.")).to_be_visible()
        box.fill("activation ready")
        box.press("Enter")
        hit = hits.filter(has=page.locator(".meta", has_text=re.compile(r"^item · "))).first
        title = hit.locator("b").inner_text()
        hit.click()
        expect(page.locator("section.sec", has_text="Item under review").locator("h3")).to_have_text(title)
        # a section hit opens the document
        box = page.get_by_label("Search the room")
        expect(box).to_have_value("activation ready")
        box.press("Enter")
        hits.filter(has=page.locator(".meta", has_text=re.compile(r"^section · "))).first.click()
        expect(page.get_by_role("dialog").get_by_text("Sections used as evidence")).to_be_visible()
        page.get_by_role("dialog").get_by_role("button", name="Close").click()

        # edit project details
        tab(page, "Project room")
        page.get_by_role("button", name="Edit project").click()
        d = card(page, "Edit Project")
        expect(d.get_by_label("Project name", exact=True)).to_have_value("Northstar Systems")
        d.get_by_label("Release", exact=True).fill("2027.1")
        d.get_by_label("Jira references").fill("SCD-104, nope")
        d.get_by_role("button", name="Save changes").click()
        toast(page, "Not a Jira key: nope (expected e.g. SCD-104).")
        expect(d.get_by_label("Release", exact=True)).to_have_value("2027.1")  # a refusal keeps what was typed
        d.get_by_label("Jira references").fill("SCD-104, SCD-221")
        d.get_by_role("button", name="Save changes").click()
        toast(page, "Project details saved.")

        # people and roles
        page.get_by_role("button", name="Edit project").click()
        d = card(page, "Edit Project")
        d.get_by_text("People, roles and team sharing").click()
        team = d.locator(".team").first
        expect(team).to_contain_text("No approved roles file yet.")
        expect(team.get_by_label("Logins of Maya Devlin")).to_be_disabled()
        team.get_by_placeholder("Name").fill("Priya Nair")
        team.get_by_placeholder("Login (as the AI host signs in)").fill("priya")
        team.get_by_role("button", name="Add person").click()
        expect(team.locator("tr").filter(has=page.get_by_role("textbox", name="Name of Priya Nair"))).to_contain_text("u-priya")
        team.get_by_role("button", name="Save people and roles").click()
        toast(page, "Say why the people or roles change.")
        team.get_by_placeholder("Why do people or roles change? (required)").fill("Priya joins as reviewer")
        team.get_by_role("button", name="Save people and roles").click()
        toast(page, "People and roles saved (version 1).")
        expect(page.get_by_role("region", name="Edit Project")).to_have_count(0)  # a saved change re-renders the room
        # the new person shows in Acting as; without the approver role, saving roles is not offered
        act_as(page, "Priya Nair")
        page.get_by_role("button", name="Edit project").click()
        d = card(page, "Edit Project")
        d.get_by_text("People, roles and team sharing").click()
        expect(d.get_by_role("button", name="Save people and roles")).to_be_disabled()
        expect(d.locator(".team").last).to_contain_text("Demo mode: in an AI host, a room inside a git repository is shared")
        d.get_by_role("button", name="Close Edit Project").click()
        act_as(page, "Maya Devlin")

        # delete: three ways, each acting at once (the folder goes to the trash folder)
        def scratch(name):
            # New project opens the "Create your project" card; Save opens the room with Capture documents
            page.get_by_title("Projects", exact=True).click()
            page.get_by_role("button", name="New project").first.click()
            d = card(page, "Create your project")
            d.get_by_label("Project name").fill(name)
            d.get_by_role("button", name="Save project").click()
            toast(page, f"Created {name}. Add documents to start.")
            card(page, "Capture documents").get_by_role("button", name="Close", exact=True).last.click()
            expect(page.get_by_role("heading", name=name, exact=True)).to_be_visible()

        scratch("Scratch Two")
        page.get_by_role("button", name="Edit project").click()
        d = card(page, "Edit Project")
        d.get_by_role("button", name="🗑 Delete project").click()  # no name to type: the action runs at once
        toast(page, "Moved Scratch Two to the trash folder. It can be restored from there.")
        expect(page.get_by_role("heading", name="SCD Developer Assistant")).to_be_visible()
        expect(page.get_by_text("Scratch Two")).to_have_count(0)

        # from the project room's header
        scratch("Scratch Two")
        page.get_by_role("button", name="Delete project", exact=True).click()
        toast(page, "Moved Scratch Two to the trash folder. It can be restored from there.")
        expect(page.get_by_text("Scratch Two")).to_have_count(0)
        # from the projects list, for a project that is not the active one
        scratch("Scratch Two")
        scratch("Scratch Three")  # the next free number
        page.get_by_title("Projects", exact=True).click()
        page.get_by_role("button", name="View all projects").click()
        page.get_by_role("button", name="Delete Scratch Two", exact=True).click()
        toast(page, "Moved Scratch Two to the trash folder. It can be restored from there.")
        expect(page.get_by_role("cell", name="Scratch Two", exact=True)).to_have_count(0)
        expect(page.get_by_role("cell", name="Scratch Three", exact=True)).to_be_visible()


if __name__ == "__main__":
    run(walk)
