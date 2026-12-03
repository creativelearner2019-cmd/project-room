"""Interpretation pager, correction thread and confirm; item review with evidence and decisions (demo mode)."""
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import answer_all_questions, browser_page, drawer, expect, run, tab, toast  # noqa: E402


def walk():
    with browser_page() as page:
        page.get_by_text("Northstar Systems").first.click()
        tab(page, "Review")
        card = page.locator(".doccard")
        expect(card).to_contain_text("1 of 2")
        expect(page.get_by_role("group", name="Interpreted service flow")).to_be_visible()
        first_headline = card.locator("h3").inner_text()

        # pager
        page.get_by_role("button", name="Next interpretation").click()
        expect(card).to_contain_text("2 of 2")
        assert card.locator("h3").inner_text() != first_headline
        page.get_by_role("button", name="Previous interpretation").click()
        expect(card).to_contain_text("1 of 2")

        # confirm is gated while flow questions are open
        confirm = page.get_by_role("button", name="Confirm interpretation →")
        expect(confirm).to_be_disabled()
        expect(card.locator(".why")).to_contain_text(re.compile(r"\d+ questions? about the flow still open"))

        # correction thread: suggestion, send, simulated revision, history
        page.get_by_role("button", name="Correct interpretation").click()
        d = drawer(page, "Correct Interpretation")
        expect(d.get_by_text("What should change about the sequence, dependencies, or router ownership?")).to_be_visible()
        d.get_by_role("button", name=re.compile("Run parallel work; skip customer-managed routers")).click()
        expect(d.locator("textarea")).to_have_value(re.compile("in parallel"))
        d.get_by_role("button", name="Send", exact=True).click()
        toast(page, "Correction recorded. The interpretation agent is revising it.")
        expect(card).to_contain_text("Revising after your correction")
        expect(card).to_contain_text("version 2", timeout=15000)
        expect(card.locator("h3")).to_have_text("Access provisioning and router configuration can run in parallel.")
        page.get_by_role("button", name="Correction history (1)").click()
        d = drawer(page, "Correct Interpretation")
        expect(d.get_by_text("Revised to version 2")).to_be_visible()
        expect(d.locator(".bubble.me")).to_contain_text("in parallel")
        d.get_by_role("button", name="Close").click()

        # answering one question reopens the drawer with only the questions still open (fixed: it used to show stale ones)
        tab(page, "Project room")
        page.get_by_role("button", name="Answer questions").first.click()
        d = drawer(page, "Project discussion")
        expect(d.get_by_text(re.compile(r"^Question 1 of 4 · FD-2"))).to_be_visible()  # one question at a time
        d.locator("button.suggest", has_text="Use sample answer").first.click()
        d.get_by_role("button", name="Send", exact=True).click()
        toast(page, "Answer recorded.")
        d = drawer(page, "Project discussion")
        expect(d.get_by_text(re.compile(r"^Question 1 of 3 · FD-3"))).to_be_visible()
        expect(d.get_by_role("button", name=re.compile("^FD-2:"))).to_have_count(0)
        d.get_by_role("button", name="Close").click()

        # answer the open questions, then confirm both interpretations
        answer_all_questions(page)
        tab(page, "Review")
        expect(confirm).to_be_enabled()
        confirm.click()
        toast(page, "Interpretation confirmed. 1 more to confirm.")
        expect(card).to_contain_text("Changes now go through the review queue.")
        page.get_by_role("button", name="Next interpretation").click()
        page.get_by_role("button", name="Confirm interpretation →").click()
        toast(page, re.compile(r"^Interpretation confirmed\.( \d+ evidence items? approved with it\.)?$"))

        # review queue: confirming approved the plain items; what is left needs a person (filters, evidence, a refused decision and an approval)
        page.get_by_role("navigation", name="Screens").get_by_role("button", name="Review", exact=True).click()
        expect(page.get_by_role("heading", name="Every item has been reviewed.")).to_be_visible()
        page.get_by_role("button", name="Conflict").click()
        page.get_by_role("button", name="Incomplete").click()
        page.get_by_role("button", name="All", exact=True).click()
        page.get_by_role("button", name="All", exact=True).click()
        rows = page.locator(".reviewgrid > section.sec table.t tbody tr")
        first = rows.first
        label = first.locator("td b").inner_text()
        first.click()
        detail = page.locator("section.sec", has_text="Item under review")
        expect(detail.get_by_text("Source evidence")).to_be_visible()
        expect(detail.get_by_text("Downstream impact")).to_be_visible()
        detail.locator("select").first.select_option("reject")
        detail.get_by_role("button", name="Record decision").click()
        toast(page, "This decision needs a rationale.")
        # another item starts with a fresh decision form; coming back does too
        detail.locator("textarea").fill("half-typed note")
        rows.nth(1).click()
        expect(detail.locator("textarea")).to_have_value("")
        expect(detail.locator("select").first).to_have_value("approve")
        rows.first.click()
        detail.locator("select").first.select_option("approve")
        detail.get_by_role("button", name="Record decision").click()
        toast(page, f"{label} is now approved.")

        # show in graph from an item
        rows.first.click()
        page.get_by_role("button", name="Show in graph").click()
        expect(page.get_by_role("button", name="Clear selection")).to_be_visible()


if __name__ == "__main__":
    run(walk)
