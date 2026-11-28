"""The report pages, "Download all artifacts" zip, and the email editor (demo mode)."""
import io
import re
import sys
import pathlib
import zipfile

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import browser_page, expect, run, tab, toast  # noqa: E402

PAGES = ["Summary", "Source documents", "Interpretations", "Findings and decisions", "Execution", "Traceability"]


def walk():
    with browser_page() as page:
        page.get_by_text("Northstar Systems").first.click()
        tab(page, "Handoff")

        # report receipt and page viewer
        rc = page.locator(".receipt")
        expect(rc).to_contain_text("Report not generated yet")
        rc.get_by_role("button", name="Generate report").click()
        toast(page, "Report regenerated (version 1).")
        expect(rc).to_contain_text("Report v1 generated")
        expect(rc).to_contain_text("6 pages · draft content")
        pages = page.locator(".report.pages")
        for i, title in enumerate(PAGES):
            expect(pages.locator(".banner")).to_contain_text(f"Page {i + 1} of 6 · {title}")
            expect(pages.locator("h3")).to_have_text(title)
            page.get_by_role("button", name="Next page").click()
        expect(pages.locator(".banner")).to_contain_text("Page 1 of 6 · Summary")
        page.get_by_role("button", name="Previous page").click()
        expect(pages.locator(".banner")).to_contain_text("Page 6 of 6 · Traceability")
        pages.locator(".thumbs").get_by_role("button", name="3. Interpretations").click()
        expect(pages.locator("h3")).to_have_text("Interpretations")
        expect(pages.locator("table.t")).to_contain_text("INT-1")
        with page.expect_download() as dl:
            page.get_by_role("button", name="Download this page").click()
        assert dl.value.suggested_filename == "report-room-northstar-DRAFT-p3.md"
        assert "## Interpretations" in pathlib.Path(dl.value.path()).read_text()
        rc.get_by_role("button", name="Regenerate").click()
        toast(page, "Report regenerated (version 2).")
        with page.expect_download() as dl:
            rc.get_by_role("button", name="Download report").click()
        md = pathlib.Path(dl.value.path()).read_text()
        assert md.startswith("# Northstar Systems — cartridge preparation report (v2)") and "**DRAFT — NOT APPROVED**" in md, md[:200]

        # one zip with every artifact
        with page.expect_download() as dl:
            rc.get_by_role("button", name="Download all artifacts").click()
        assert dl.value.suggested_filename == "artifacts-room-northstar-DRAFT.zip"
        toast(page, "Downloaded 6 files as one zip.")
        z = zipfile.ZipFile(io.BytesIO(pathlib.Path(dl.value.path()).read_bytes()))
        assert z.testzip() is None
        names = z.namelist()
        assert names == ["DRAFT-NOT-APPROVED-spec.json", "report.md", "evidence-manifest.json", "validation-report.json", "plan.json", "audit.jsonl"], names
        import json
        assert json.loads(z.read("DRAFT-NOT-APPROVED-spec.json"))["schema"] == "oracle-communications-studio-model-spec/v2"
        assert json.loads(z.read("validation-report.json"))["format"] == "scd-validation-report/1.0"

        # email editor
        page.get_by_role("button", name="Write email").click()
        sheet = page.get_by_role("dialog", name="New message")
        expect(sheet).to_be_visible()
        expect(sheet.get_by_label("To", exact=True)).to_have_value("project-team@company.example")
        expect(sheet.get_by_label("Subject")).to_have_value("Northstar Systems — COM generation inputs ready")
        expect(sheet.get_by_label("Message")).to_contain_text("the attached spec is a draft")
        for f in ["DRAFT-NOT-APPROVED-spec.json", "report.md", "evidence-manifest.json", "validation-report.json"]:
            expect(sheet.locator(".attach .chip", has_text=f)).to_be_visible()
        sheet.get_by_role("button", name="Remove report.md").click()
        expect(sheet.locator(".attach .chip", has_text="report.md")).to_have_count(0)
        sheet.get_by_label("Add attachment").select_option("report.md")
        sheet.get_by_label("Add attachment").select_option("plan.json")
        expect(sheet.locator(".attach .chip", has_text="plan.json")).to_be_visible()
        sheet.get_by_role("button", name="Cc Bcc").click()
        sheet.get_by_label("Cc", exact=True).fill("not-an-address")
        sheet.get_by_role("button", name="Send", exact=True).click()
        toast(page, "Not an email address: not-an-address")
        sheet.get_by_label("Cc", exact=True).fill("lena.fischer@company.example")
        # formatting toolbar
        msg = sheet.get_by_label("Message")
        msg.click()
        page.keyboard.press("End")
        page.keyboard.type(" Thanks.")
        page.keyboard.press("Shift+Home")
        sheet.get_by_role("button", name="Bold").click()
        expect(msg.locator("b, strong").first).to_be_visible()
        sheet.get_by_role("button", name="Link selected address").click()
        toast(page, "Select a web address (https://…) in the message first.")
        # preview and back
        sheet.get_by_role("button", name="Preview").click()
        expect(sheet.get_by_text("lena.fischer@company.example")).to_be_visible()
        expect(sheet.locator(".report.in")).to_contain_text("Project team,")
        expect(sheet.get_by_role("button", name="Edit")).to_be_visible()
        sheet.get_by_role("button", name="Edit").click()
        expect(sheet.get_by_label("Subject")).to_be_visible()
        sheet.get_by_role("button", name="Send", exact=True).click()
        toast(page, "Demo mode: no email is sent.")
        expect(page.get_by_role("dialog", name="New message")).to_have_count(0)
        # discard
        page.get_by_role("button", name="Write email").click()
        page.get_by_role("dialog", name="New message").get_by_role("button", name="Discard").click()
        expect(page.get_by_role("dialog", name="New message")).to_have_count(0)


if __name__ == "__main__":
    run(walk)
