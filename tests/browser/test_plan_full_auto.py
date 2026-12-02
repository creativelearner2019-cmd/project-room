"""The plan run with Full Auto, including a spec.json validation failure that stops the run (demo mode)."""
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import (open_fold, answer_all_questions, browser_page, confirm_all_interpretations, drawer, expect, run, start_full_auto,  # noqa: E402
                     tab, toast, wait_run_finished)


def walk():
    with browser_page() as page:
        page.get_by_text("Northstar Systems").first.click()

        # before the gates pass, Start is refused with the reasons
        tab(page, "Plan")
        open_fold(page)
        expect(page.get_by_role("group", name="Task graph")).to_be_visible()
        expect(page.get_by_text(re.compile(r"The cartridge preparation plan v1 is waiting on \d+ conditions?\."))).to_be_visible()
        start = page.get_by_role("button", name="Approve and start plan v1")
        expect(start).to_be_disabled()
        expect(page.locator(".why").filter(has_text="Not available yet:").first).to_contain_text("plan-blocking finding")

        # adjust plan details: a change request is recorded
        page.get_by_role("button", name="Adjust plan details?").click()
        d = drawer(page, "Adjust plan details")
        d.locator("textarea").fill("Split T3 so router configuration runs separately for provider-managed routers")
        d.get_by_role("button", name="Send to planning agent").click()
        toast(page, "Change request recorded; the planning agent proposes a new plan version.")
        expect(page.get_by_text("Requested changes")).to_be_visible()

        answer_all_questions(page)
        confirm_all_interpretations(page)

        # reject the only approved product specification so the handoff task fails validation
        tab(page, "Review")
        page.get_by_role("button", name="Approved", exact=True).click()
        row = page.locator("table.t tbody tr", has=page.locator("td", has_text=re.compile(r"^Product Spec$")))
        ps_label = row.first.locator("td b").inner_text()
        row.first.click()
        detail = page.locator("section.sec", has_text="Item under review")
        detail.locator("select").first.select_option("reject")
        detail.locator("textarea").fill("Hold the product back to test the handoff gate")
        detail.get_by_role("button", name="Record decision").click()
        toast(page, f"{ps_label} is now rejected.")

        # Full Auto: the run proceeds task by task and stops at the failing handoff task
        start_full_auto(page)
        expect(page.get_by_text("Executing your approved plan")).to_be_visible()
        expect(page.locator(".progress").filter(has_text="Running plan v1")).to_be_visible()
        open_fold(page)  # task details are folded during a Full Auto run
        expect(page.get_by_text("Runs automatically when its turn comes.").first).to_be_visible()
        wait_run_finished(page)
        expect(page.get_by_text(re.compile(r"The last run stopped: T5 failed: spec\.json failed validation"))).to_be_visible()
        t5 = page.locator("ul.steps li", has_text="T5 ·")
        expect(t5).to_contain_text("Failed")
        expect(page.get_by_text("Approved input adjustments (5)")).to_have_count(0)
        tab(page, "Outcome")
        expect(page.locator("section.sec", has=page.locator(".sec-label", has_text=re.compile("^Validation$")))).to_contain_text("At least one approved product specification is required for OSM.")

        # fix: approve the product again, reopen T5, start again; only T5 runs and passes
        tab(page, "Review")
        page.get_by_role("button", name="All", exact=True).click()
        page.locator("table.t tbody tr", has_text=ps_label).first.click()
        detail.locator("select").first.select_option("approve")
        detail.get_by_role("button", name="Record decision").click()
        toast(page, f"{ps_label} is now approved.")
        tab(page, "Plan")
        open_fold(page)
        page.locator("ul.steps li", has_text="T5 ·").get_by_role("button", name="Reopen for rework").click()
        toast(page, "Task reopened for rework.")
        start_full_auto(page)
        wait_run_finished(page)
        expect(page.get_by_role("heading", name="Outcome", exact=True)).to_be_visible()  # a completed run opens the Outcome
        tab(page, "Plan")
        expect(page.get_by_text("Resolution plan v1 completed").first).to_be_visible()
        page.get_by_text(re.compile(r"Approved input adjustments \(\d\)")).click()
        expect(page.locator("details.adjust li").first).to_contain_text("input package approved at Start by Maya Devlin")
        page.locator(".planview").get_by_role("button", name="View outcome").click()
        expect(page.get_by_role("heading", name="Outcome", exact=True)).to_be_visible()


if __name__ == "__main__":
    run(walk)
