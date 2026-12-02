"""Handoff: validation, baseline approval and release (separation of duties), versions, and rework open/accept/discard (demo mode)."""
import re
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import act_as, browser_page, drawer, expect, ready_for_baseline, run, start_full_auto, tab, toast, wait_run_finished  # noqa: E402


def section(page, label):
    return page.locator("section.sec", has=page.locator(".sec-label", has_text=re.compile(f"^{label}$")))


def walk():
    with browser_page() as page:
        page.get_by_text("Northstar Systems").first.click()
        ready_for_baseline(page)

        tab(page, "Outcome")
        expect(page.locator(".draft-mark").first).to_have_text("DRAFT — NOT APPROVED")
        val = section(page, "Validation")
        expect(val.locator("h3")).to_have_text("spec.json passes every check.")
        expect(val).to_contain_text("last handoff run matches this content")
        for check in ["Generator schema", "Cross-references", "Mandatory content", "Ontology rules"]:
            expect(val.locator("tr", has_text=check)).to_contain_text("Passed")
        with page.expect_download() as dl:
            val.get_by_role("button", name="Download validation report").click()
        assert dl.value.suggested_filename == "validation-report-room-northstar.json"
        expect(section(page, "Versions").locator("h3")).to_have_text("No approved version yet.")
        expect(page.locator(".done-list .ok", has_text="Validated spec.json")).to_be_visible()

        # approve the baseline; the approver cannot also release
        page.get_by_role("button", name="Approve baseline").click()
        toast(page, "Baseline v1 approved.")
        rel = page.get_by_role("button", name="Release bundle to cartridge generator")
        expect(rel).to_be_disabled()
        expect(page.get_by_text(re.compile("Separation of duties: the baseline approver cannot release."))).to_be_visible()
        act_as(page, "Arjun Rao")
        page.get_by_role("button", name="Release bundle to cartridge generator").click()
        toast(page, "Bundle released to the cartridge generator.")
        expect(page.get_by_role("heading", name=re.compile(r"documents? resolved\. \d+ findings? verified\."), level=2)).to_be_visible()
        with page.expect_download() as dl:
            page.get_by_role("button", name="Download spec.json").click()
        assert dl.value.suggested_filename == "spec-room-northstar-v1.json"

        # rework: only an approver opens it
        rw = section(page, "Rework")
        expect(rw.get_by_role("button", name="Open rework")).to_be_disabled()
        act_as(page, "Maya Devlin")
        rw = section(page, "Rework")
        rw.get_by_role("button", name="Open rework").click()
        toast(page, "Say what the rework must fix.")
        rw.locator("textarea").fill("Rebuild spec.json with corrected display names")
        rw.locator("label.chip", has_text="T5 ·").locator("input").check()
        rw.get_by_role("button", name="Open rework").click()
        toast(page, "Rework RW-1 opened for T5.")
        rw = section(page, "Rework")
        expect(rw.locator("h3")).to_contain_text("RW-1 is open: Rebuild spec.json with corrected display names")
        expect(rw.get_by_role("button", name="Accept rework")).to_be_disabled()

        # discard restores the baseline copy exactly
        rw.get_by_role("button", name="Discard and restore baseline").click()
        toast(page, "A rationale is required.")
        rw.locator("textarea").fill("Not needed after all")
        rw.get_by_role("button", name="Discard and restore baseline").click()
        toast(page, "Rework discarded; the room is back to baseline v1 exactly as approved.")
        rw = section(page, "Rework")
        expect(rw).to_contain_text("RW-1 discarded by Maya Devlin")

        # open again, redo T5, accept, approve baseline v2, compare versions
        rw.locator("textarea").fill("Regenerate spec.json")
        rw.locator("label.chip", has_text="T5 ·").locator("input").check()
        rw.get_by_role("button", name="Open rework").click()
        toast(page, "Rework RW-2 opened for T5.")
        section(page, "Rework").get_by_role("button", name="Open plan board").click()
        # the plan board offers Start again for the reworked task (fixed: it used to show the old run as completed)
        expect(page.get_by_text(re.compile(r"Resolution plan v\d+ completed"))).to_have_count(0)
        page.get_by_label("Run mode").select_option("step")
        page.get_by_role("button", name="Start", exact=True).click()
        toast(page, "Plan v1 started.")
        t5 = page.locator("ul.steps li", has_text="T5 ·")
        t5.get_by_role("button", name="Review input package").click()
        d = drawer(page, "Input package · T5")
        expect(d.get_by_text(re.compile(r"Preview — digest sha256:"))).to_be_visible()
        d.get_by_role("button", name="Approve input package").click()
        toast(page, "Input package for T5 approved.")
        t5.get_by_role("button", name="Run (simulated)").click()
        toast(page, "Build and validate spec.json finished. Review its output.")
        t5.get_by_role("button", name="Review output").click()
        d = drawer(page, "Output review · T5")
        expect(d.locator("pre.code")).to_contain_text('"schema": "oracle-communications-studio-model-spec/v2"')
        d.get_by_role("button", name="Approve output").click()
        toast(page, "Output approved.")
        expect(page.get_by_text("Resolution plan v1 completed").first).to_be_visible()  # the step-by-step run ends with its last output
        tab(page, "Outcome")
        rw = section(page, "Rework")
        expect(rw).to_contain_text("Every reworked task is done.")
        rw.locator("textarea").fill("Regenerated and checked")
        rw.get_by_role("button", name="Accept rework").click()
        toast(page, "Rework accepted. Approve the baseline again to publish a new spec version.")
        page.get_by_role("button", name="Approve baseline").click()
        toast(page, "Baseline v2 approved.")
        ver = section(page, "Versions")
        expect(ver.locator("h3")).to_have_text("2 approved spec versions on record.")
        ver.get_by_label("From version").select_option("v1")
        ver = section(page, "Versions")
        ver.get_by_label("To version").select_option("v2")
        expect(section(page, "Versions")).to_contain_text("No differences.")
        expect(section(page, "Rework")).to_contain_text("RW-2 accepted by Maya Devlin")


if __name__ == "__main__":
    run(walk)
