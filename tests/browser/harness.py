"""Shared helpers for the Playwright walk-throughs.

Each walk-through opens a built page over a local HTTP server, drives it the way a person would
(by visible text and accessible names, not by implementation details), and fails on any console
error or uncaught page error.

Run one:   python3 tests/browser/test_room_intake.py
Run all:   for t in tests/browser/test_*.py; do python3 "$t"; done
Needs:     pip install playwright && python -m playwright install chromium; a build in web/dist.
"""
from __future__ import annotations

import contextlib
import functools
import http.server
import os
import pathlib
import re
import sys
import threading

from playwright.sync_api import Page, expect, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
DIST = ROOT / "web" / "dist"
HEADLESS = os.environ.get("HEADED") != "1"
expect.set_options(timeout=15000)


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):  # keep test output readable
        pass


@contextlib.contextmanager
def serve(directory: pathlib.Path = ROOT):
    """Serve a folder on a free localhost port for the duration of a walk-through."""
    handler = functools.partial(_Quiet, directory=str(directory))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    try:
        yield f"http://127.0.0.1:{httpd.server_address[1]}"
    finally:
        httpd.shutdown()


class Errors(list):
    """Console errors and uncaught exceptions collected from every page and frame."""

    def watch(self, page: Page) -> None:
        page.on("console", lambda m: self.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: self.append(f"pageerror: {e}\n{getattr(e, 'stack', '')[:1500]}"))

    def check(self) -> None:
        assert not self, "console errors:\n  " + "\n  ".join(self)


@contextlib.contextmanager
def browser_page(path: str = "web/dist/dashboard.html", *, viewport=(1440, 1000)):
    """A fresh browser page on a built screen in demo mode; checks for zero console errors on exit."""
    errors = Errors()
    with serve() as base, sync_playwright() as p:
        b = p.chromium.launch(headless=HEADLESS)
        ctx = b.new_context(viewport={"width": viewport[0], "height": viewport[1]}, accept_downloads=True)
        page = ctx.new_page()
        errors.watch(page)
        page.goto(f"{base}/{path}")
        page.wait_for_load_state("networkidle")
        try:
            yield page
            page.wait_for_timeout(300)
            errors.check()
        finally:
            b.close()


def run(fn) -> None:
    """Run one walk-through as a script, printing PASS like the other tests."""
    fn()
    print(f"{pathlib.Path(sys.argv[0]).stem}: PASS")


# ---------------------------------------------------------------- navigation and common actions
def tab(page: Page, name: str) -> None:
    page.get_by_role("navigation", name="Screens").get_by_role("button", name=name, exact=True).click()


def drawer(page: Page, title: str):
    d = page.get_by_role("dialog", name=title)
    expect(d).to_be_visible()
    return d


def card(page: Page, title: str):
    """A card that opens in the page under the Ask box (Capture documents, Edit Project)."""
    d = page.get_by_role("region", name=title)
    expect(d).to_be_visible()
    return d


def toast(page: Page, text: str | re.Pattern) -> None:
    expect(page.locator(".toast").filter(has_text=text).first).to_be_visible()


def act_as(page: Page, person: str) -> None:
    """Demo mode: switch the acting person (the select lists 'Name (roles)')."""
    sel = page.get_by_label("Acting as")
    value = sel.locator("option", has_text=person).first.get_attribute("value")
    sel.select_option(value)
    toast(page, f"Acting as {person}")


def answer_all_questions(page: Page) -> None:
    """Answer every open finding with its sample answer through the Project discussion chat."""
    page.get_by_role("navigation", name="Screens").get_by_role("button", name="Project room", exact=True).click()
    findings = page.locator("section.sec", has=page.locator(".sec-label", has_text="Validation findings"))
    for _ in range(12):
        ans = findings.get_by_role("button", name=re.compile(r"^Answer FD-"))
        if not ans.count():
            break
        ans.first.click()
        d = page.get_by_role("dialog", name="Project discussion")
        d.locator("button.suggest", has_text="Use sample answer").first.click()
        d.get_by_role("button", name="Send", exact=True).click()
        toast(page, "Answer recorded. Affected items are back in the review queue.")
        # the drawer may reopen with the remaining questions; close it and use the next finding's button
        page.wait_for_timeout(150)
        if page.get_by_role("dialog", name="Project discussion").count():
            page.get_by_role("dialog", name="Project discussion").get_by_role("button", name="Close").click()
    expect(findings.get_by_role("button", name=re.compile(r"^Answer FD-"))).to_have_count(0)


def confirm_all_interpretations(page: Page) -> None:
    tab(page, "Review")
    for _ in range(6):
        btn = page.get_by_role("button", name="Confirm interpretation →")
        if btn.count() and btn.is_enabled():
            btn.click()
            toast(page, "Interpretation confirmed")
            continue
        nxt = page.get_by_role("button", name="Next interpretation")
        if nxt.count() and not page.get_by_role("button", name="Confirm interpretation →").count():
            nxt.click()
            if not page.get_by_role("button", name="Confirm interpretation →").count():
                break
            continue
        break


def approve_all_items(page: Page) -> int:
    """Approve every item waiting in the review queue, one by one. Returns how many were approved."""
    tab(page, "Review")
    page.get_by_role("button", name=re.compile(r"^To review")).click()
    n = 0
    for _ in range(80):
        if page.get_by_text("Every item has been reviewed.").count():
            break
        page.locator("select").filter(has=page.locator("option[value=approve_conditions]")).select_option("approve")
        page.get_by_role("button", name="Record decision").click()
        page.wait_for_timeout(120)
        n += 1
    expect(page.get_by_text("Every item has been reviewed.")).to_be_visible()
    return n


def start_full_auto(page: Page) -> None:
    tab(page, "Plan")
    page.get_by_label("Run mode").select_option("full_auto")
    start = page.get_by_role("button", name=re.compile(r"^(Approve and start plan v\d+|Start)$"))
    expect(start).to_be_enabled()
    start.click()
    toast(page, re.compile(r"Plan v\d+ started"))


def wait_run_finished(page: Page, timeout: int = 30000) -> None:
    """The running view goes away when the run ends; a completed run then opens the Outcome, as in the recording."""
    expect(page.get_by_text("Executing your approved plan")).to_have_count(0, timeout=timeout)
    page.wait_for_timeout(1200)


def ready_for_baseline(page: Page) -> None:
    """Seed room → every gate except the baseline approval passes."""
    answer_all_questions(page)
    confirm_all_interpretations(page)
    approve_all_items(page)
    start_full_auto(page)
    wait_run_finished(page)
    tab(page, "Plan")
    expect(page.get_by_text(re.compile(r"Resolution plan v\d+ completed")).first).to_be_visible()


def open_fold(page: Page) -> None:
    """Open the folded extras (readiness and model rules in the room, task graph and details on the plan)."""
    f = page.locator("details.fold").first
    if f.count() and f.get_attribute("open") is None:
        f.locator(":scope > summary").click()
