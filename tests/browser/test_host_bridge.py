"""Host mode: a screen inside a mocked MCP Apps host.

The parent page plays the host. It answers ui/initialize with a host context (light theme), sends the
tool result that opened the screen, relays every tools/call to the real scd-studio server (in this
process, on a temporary room), and records ui/message and ui/notifications/size-changed. The test then
checks that an approval made on the screen changes the server's room, that the screen polls while the
assistant reports progress, that approval tools stay app-only, and that no console errors occur.
"""
import asyncio
import concurrent.futures
import json
import os
import pathlib
import re
import shutil
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from harness import Errors, ROOT, expect, run, serve, HEADLESS  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

sys.path.insert(0, str(ROOT / "plugin" / "server"))

HOST = """<!DOCTYPE html><html><head><meta charset="utf-8"><title>Mock MCP Apps host</title></head>
<body style="margin:0"><iframe id="app" src="%PAGE%" style="width:1400px;height:900px;border:0"></iframe>
<script>
const log = []; window.hostLog = log;
const f = document.getElementById("app");
window.addEventListener("message", async (e) => {
  if (e.source !== f.contentWindow) return;
  const m = e.data; if (!m || m.jsonrpc !== "2.0") return;
  log.push({ method: m.method, id: m.id, params: m.params });
  const reply = (result) => f.contentWindow.postMessage({ jsonrpc: "2.0", id: m.id, result }, "*");
  if (m.method === "ui/initialize") {
    reply({ protocolVersion: m.params.protocolVersion, hostInfo: { name: "mock-host", version: "1.0.0" },
            hostCapabilities: { serverTools: {}, openLinks: {}, logging: {} },
            hostContext: { theme: "light", displayMode: "inline", availableDisplayModes: ["inline"] } });
  } else if (m.method === "ui/notifications/initialized") {
    const res = await window.callTool(%OPEN%);
    f.contentWindow.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: {} } }, "*");
    f.contentWindow.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: res }, "*");
  } else if (m.method === "tools/call") {
    reply(await window.callTool(m.params.name, m.params.arguments || {}));
  } else if (m.id !== undefined) {
    reply({});  // ui/message, ping and anything else a host acknowledges
  }
});
</script></body></html>"""


def walk():
    tmp = pathlib.Path(tempfile.mkdtemp())
    room = tmp / "rooms" / "northstar"
    os.environ.update(SCD_ROOM=str(room), SCD_USER="u-maya", SCD_ROOMS_DIR=str(tmp / "rooms"))
    from scd_studio import server as S  # noqa: E402

    pool = concurrent.futures.ThreadPoolExecutor(1)

    def call(name: str, args: dict) -> dict:
        res = pool.submit(asyncio.run, S.server.call_tool(name, args)).result()
        if isinstance(res, tuple):  # (content, structured)
            return {"content": [c.model_dump(mode="json", by_alias=True, exclude_none=True) for c in res[0]], "structuredContent": res[1]}
        return res.model_dump(mode="json", by_alias=True, exclude_none=True)

    # approvals are app-only; open_* and proposals are model-visible
    tools = {t.name: t for t in pool.submit(asyncio.run, S.server.list_tools()).result()}
    vis = lambda n: ((tools[n].meta or {}).get("ui") or {}).get("visibility")  # noqa: E731
    for n in ["answer_question", "review_item", "approve_plan", "start_plan", "approve_baseline", "release_bundle", "update_roles", "delete_room"]:
        assert vis(n) == ["app"], (n, vis(n))
    assert vis("open_project_room") == ["model", "app"] and (tools["open_project_room"].meta["ui"]["resourceUri"] == "ui://scd-studio/room")

    site = tmp / "site"; site.mkdir()
    for name in ("room", "handoff", "osm"):
        shutil.copy(ROOT / "plugin" / "server" / "scd_studio" / "ui" / f"{name}.html", site / f"{name}.html")
    (site / "host.html").write_text(HOST.replace("%PAGE%", "room.html").replace("%OPEN%", '"open_project_room", {}'))
    # the assistant opens the OSM design screen on a named view
    (site / "host-osm.html").write_text(HOST.replace("%PAGE%", "osm.html").replace("%OPEN%", '"open_osm_design", { view: "orchestration.plan" }'))
    errors = Errors()
    with serve(site) as base, sync_playwright() as p:
        b = p.chromium.launch(headless=HEADLESS)
        page = b.new_page(viewport={"width": 1440, "height": 1000})
        errors.watch(page)
        page.expose_function("callTool", call)
        page.goto(f"{base}/host.html")
        app = page.frame_locator("#app")

        # loaded from the host's tool result, themed by the host context, no demo banner
        expect(app.get_by_role("heading", name="Northstar Systems")).to_be_visible()
        expect(app.locator("html")).to_have_attribute("data-theme", "light")
        expect(app.locator(".mode")).to_have_count(0)
        methods = lambda: [x["method"] for x in page.evaluate("hostLog")]  # noqa: E731
        assert methods()[:2] == ["ui/initialize", "ui/notifications/initialized"], methods()

        # an approval on the screen reaches the server and is stored with the person's identity
        app.get_by_role("button", name=re.compile(r"^Answer FD-2:")).click()
        d = app.get_by_role("dialog", name="Project discussion")
        d.locator("button.suggest", has_text="Use sample answer").first.click()
        d.get_by_role("button", name="Send", exact=True).click()
        expect(app.locator(".toast").filter(has_text="Answer recorded.")).to_be_visible()
        saved = json.loads((room / "room.json").read_text())
        assert next(f for f in saved["findings"] if f["id"] == "FD-2")["status"] == "resolved"
        assert saved["audit"][-1]["actor"] == "Maya Devlin" and saved["audit"][-1]["action"] == "answer"
        calls = [x for x in page.evaluate("hostLog") if x["method"] == "tools/call"]
        assert any(c["params"]["name"] == "answer_question" for c in calls), calls
        if app.get_by_role("dialog", name="Project discussion").count():
            app.get_by_role("dialog", name="Project discussion").get_by_role("button", name="Close").click()

        # a refusal from the server is shown and nothing changes
        app.get_by_role("button", name=re.compile(r"^Answer FD-")).first.click()
        app.get_by_role("dialog", name="Project discussion").get_by_role("button", name="Other decision…").click()
        app.get_by_role("dialog").get_by_role("button", name="Record decision").click()
        expect(app.locator(".toast.err").filter(has_text="A rationale is required for this decision.")).to_be_visible()
        app.get_by_role("dialog").get_by_role("button", name="Close").click()

        # Ask box → ui/message with the screen as context
        ask = app.get_by_label("Ask the assistant")
        ask.fill("What blocks the plan?")
        ask.press("Enter")
        expect(app.locator(".toast").filter(has_text="Sent to the assistant in your AI host.")).to_be_visible()
        msg = [x for x in page.evaluate("hostLog") if x["method"] == "ui/message"]
        assert msg and msg[-1]["params"]["role"] == "user", msg
        assert msg[-1]["params"]["content"][0]["text"] == "[Northstar Systems · room] What blocks the plan?", msg[-1]

        # the project room carries every view: the Graph tab opens in place
        nav = app.get_by_role("navigation", name="Screens")
        nav.get_by_role("button", name="Graph", exact=True).click()
        expect(nav.get_by_role("button", name="Graph", exact=True)).to_have_attribute("aria-current", "page")
        assert not [x for x in page.evaluate("hostLog") if x["method"] == "ui/message" and "open_knowledge_graph" in json.dumps(x)]
        nav.get_by_role("button", name="Project room", exact=True).click()

        # a split page (Handoff carries no diagram library): its Graph tab asks the host to open that screen
        page.evaluate("document.getElementById('app').src = 'handoff.html'")
        app = page.frame_locator("#app")
        nav = app.get_by_role("navigation", name="Screens")
        nav.get_by_role("button", name="Graph, opens through the assistant", exact=True).click()
        expect(app.locator(".live[role=status] .toast").filter(has_text="Asked the assistant to open the knowledge graph.")).to_be_visible()
        msg = [x for x in page.evaluate("hostLog") if x["method"] == "ui/message"]
        assert msg[-1]["params"]["content"][0]["text"] == "Open the knowledge graph (open_knowledge_graph).", msg[-1]
        expect(nav.get_by_role("button", name="Outcome", exact=True)).to_have_attribute("aria-current", "page")  # the page stays where it was
        nav.get_by_role("button", name="Project room", exact=True).click()  # a screen this page carries still opens in place
        expect(nav.get_by_role("button", name="Project room", exact=True)).to_have_attribute("aria-current", "page")
        page.evaluate("document.getElementById('app').src = 'room.html'")
        app = page.frame_locator("#app")
        expect(app.get_by_role("navigation", name="Screens").get_by_role("button", name="Project room", exact=True)).to_have_attribute("aria-current", "page")

        # host polling while the assistant works: progress reported over MCP appears without any click
        call("report_progress", {"kind": "extracting", "label": "Extracting sources", "done": 0, "total": 3,
                                 "steps": [{"label": "Read S1", "state": "active"}, {"label": "Read S2", "state": "pending"}, {"label": "Propose items", "state": "pending"}]})
        page.evaluate("document.getElementById('app').src = 'room.html?reopened=1'")  # the assistant reopens the screen while it works
        expect(app.locator(".progress").filter(has_text="Extracting sources")).to_be_visible()
        n_before = len([c for c in page.evaluate("hostLog") if c["method"] == "tools/call" and c["params"]["name"] == "get_room"])
        call("report_progress", {"kind": "extracting", "label": "Extracting sources", "done": 2, "total": 3,
                                 "steps": [{"label": "Read S1", "state": "done"}, {"label": "Read S2", "state": "done"}, {"label": "Propose items", "state": "active"}]})
        expect(app.locator(".progress").filter(has_text="2 of 3 steps")).to_be_visible(timeout=10000)
        call("finish_progress", {"summary": "Extraction finished"})
        expect(app.locator(".progress").filter(has_text="Completed · 3 steps")).to_be_visible(timeout=10000)
        n_after = len([c for c in page.evaluate("hostLog") if c["method"] == "tools/call" and c["params"]["name"] == "get_room"])
        assert n_after > n_before, "the screen did not poll get_room while the agent worked"
        count = lambda name: len([c for c in page.evaluate("hostLog") if c["method"] == "tools/call" and c["params"]["name"] == name])
        page.wait_for_timeout(6000)  # idle again: the screen only checks room_stamp and stops reloading the room
        n_idle, s_idle = count("get_room"), count("room_stamp")
        page.wait_for_timeout(6000)
        assert count("get_room") == n_idle and count("room_stamp") > s_idle, "idle: cheap stamp checks only"
        # a change by the assistant while nothing runs still reaches the open screen
        call("propose_items", {"findings": [{"id": "FD-POLL", "title": "Polling check finding", "category": "Ambiguity", "severity": "low", "blocks": "handoff",
                                             "explanation": "x", "owner": "Bhavana Batchu", "question": "y"}]})
        page.wait_for_timeout(6000)
        assert count("get_room") > n_idle, "the screen did not reload after the room changed"

        # the host switches theme
        page.evaluate("""document.getElementById('app').contentWindow.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { theme: 'dark' } }, '*')""")
        expect(app.locator("html")).to_have_attribute("data-theme", "dark")

        # downloads: the sandboxed frame cannot use <a download>; this host has no downloadFile capability,
        # so the screen asks the server to save the file into the project folder's exports/
        btn = app.get_by_role("button", name=re.compile(r"^Download")).first
        page.evaluate("document.getElementById('app').src = 'handoff.html'")
        app = page.frame_locator("#app")
        btn = app.get_by_role("button", name=re.compile(r"^Download (draft )?spec\.json$"))
        btn.wait_for()
        if True:
            btn.click()
            app.locator(".toast").filter(has_text=re.compile(r"^Saved .+ to .+exports")).first.wait_for()
            assert any(x["method"] == "tools/call" and x["params"]["name"] == "export_file" for x in page.evaluate("hostLog"))
        res = call("export_file", {"name": "../spec test.json", "content_b64": "e30="})
        out = room / "exports" / "spec-test.json"
        assert res["structuredContent"]["ok"] and out.read_text() == "{}" and (room / "exports" / ".gitignore").exists(), res

        # open_osm_design(view=...) opens the OSM design screen on that view
        page.goto(f"{base}/host-osm.html")
        app = page.frame_locator("#app")
        expect(app.get_by_role("navigation", name="OSM design views").get_by_role("button", name=re.compile("^Orchestration"))).to_have_attribute("aria-current", "page")
        expect(app.get_by_role("button", name="Plan preview", exact=True)).to_have_attribute("aria-pressed", "true")
        expect(app.get_by_role("heading", level=2, name="The orchestration plan OSM would build for one product.")).to_be_visible()

        # size-changed is reported to the host
        sizes = [x for x in page.evaluate("hostLog") if x["method"] == "ui/notifications/size-changed"]
        assert sizes and sizes[-1]["params"]["height"] > 400, sizes

        page.wait_for_timeout(300)
        errors.check()
        b.close()
    pool.shutdown()


if __name__ == "__main__":
    run(walk)
