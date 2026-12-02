"""Review queue: tick items and decide them together, or approve every item shown (demo mode)."""
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import browser_page, expect, run, tab, toast  # noqa: E402


def walk():
    with browser_page() as page:
        tab(page, "Review")
        expect(page.get_by_role("button", name=re.compile(r"^Approve all \d+ items shown$"))).to_be_visible()

        # two ticked items, a decision that needs a rationale is refused without one
        page.get_by_role("checkbox", name="Select Access port").check()
        page.get_by_role("checkbox", name="Select Router activation (ASAP)").check()
        expect(page.get_by_text("2 selected")).to_be_visible()
        page.get_by_label("Decision for the selected items").select_option("reject")
        page.get_by_role("button", name="Apply to 2").click()
        toast(page, re.compile(r"^0 items rejected\. Not changed: .*needs a rationale"))
        page.get_by_label("Rationale for the selected items").fill("Out of scope for this release")
        page.get_by_role("button", name="Apply to 2").click()
        toast(page, "2 items rejected.")
        expect(page.get_by_text("2 selected")).to_have_count(0)

        # approve every item shown; items with open findings stay and are named
        page.get_by_role("button", name=re.compile(r"^Approve all \d+ items shown$")).click()
        toast(page, re.compile(r"^\d+ items approved\. Not changed: .*Resolve FD-"))
        page.get_by_role("button", name="Approved").click()
        expect(page.get_by_role("checkbox", name="Select all shown")).to_have_count(0)  # nothing to decide among approved items


if __name__ == "__main__":
    run(walk)
