"""Server checks for the tools behind the later wireframes: multiple interpretations with corrections,
project editing and delete, document versions and withdrawal, live progress, Full Auto plan runs,
plan change requests and report versions.

Run: python tests/test_wireframe_tools.py   (or pytest)
"""
import asyncio
import base64
import os
import pathlib
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "plugin" / "server"))
from scd_studio import server as S  # noqa: E402


def _sc(res):
    return res.structured_content if hasattr(res, "structured_content") else res[1] if isinstance(res, tuple) else res


async def run() -> list[str]:
    log: list[str] = []
    base = tempfile.mkdtemp(); tmp = os.path.join(base, "northstar")
    os.environ.update(SCD_ROOM=tmp, SCD_USER="u-maya", SCD_ROOMS_DIR=os.path.join(base, "rooms"))

    async def call(_tool, **args):
        r = _sc(await S.server.call_tool(_tool, args))
        log.append(f"{'OK ' if r['ok'] else 'NO '} {_tool} -> {r['message']}")
        return r

    meta = {t.name: (t.meta or {}) for t in await S.server.list_tools()}
    for t in ["update_room", "delete_room", "withdraw_source", "start_plan", "request_plan_change", "regenerate_report"]:
        assert meta[t]["ui"]["visibility"] == ["app"], f"{t} must be app-only"
    for t in ["report_progress", "finish_progress", "next_task"]:
        assert meta.get(t, {}).get("ui", {}).get("visibility") != ["app"], f"{t} is for the assistant"

    room = (await call("get_room"))["room"]
    assert len(room["interpretations"]) == 2 and room["interpretations"][0]["steps"][0]["id"] == "s1"

    # project details (p23)
    assert not (await call("update_room", jira_refs=["not a key"]))["ok"]
    assert not (await call("update_room", lifecycle="Shipping"))["ok"]
    ed = await call("update_room", description="Business connectivity", lifecycle="Active", jira_refs=["SCD-104"], participants=["Maya Devlin", "Arjun Rao"])
    assert ed["ok"] and ed["room"]["room"]["jiraRefs"] == ["SCD-104"] and ed["room"]["room"]["lifecycle"] == "Active"

    # live progress the assistant reports (p5, p24–p25)
    assert not (await call("report_progress", kind="dreaming", label="x", done=0, total=1))["ok"]
    assert not (await call("report_progress", kind="validating", label="x", done=3, total=2))["ok"]
    p1 = await call("report_progress", kind="validating", label="Validating documents", done=0, total=2, steps=[{"label": "Read A", "state": "active"}, {"label": "Read B"}])
    started = p1["room"]["progress"]["started"]
    p2 = await call("report_progress", kind="validating", label="Validating documents", done=1, total=2, steps=[{"label": "Read A", "state": "done"}, {"label": "Read B", "state": "active"}])
    assert p2["room"]["progress"]["started"] == started and p2["room"]["room"]["status"] == "agent_reviewing"
    fin = await call("finish_progress", summary="Both documents read.")
    assert fin["ok"] and fin["room"]["progress"]["status"] == "done" and all(x["state"] == "done" for x in fin["room"]["progress"]["steps"])
    assert not (await call("finish_progress"))["ok"]

    # document versions and withdrawal
    pdf = lambda s: base64.b64encode(b"%PDF-1.7\n" + s + b"\n%%EOF").decode()
    a = await call("upload_source", filename="router-guide.pdf", content_base64=pdf(b"one"))
    sid = a["sourceId"]
    assert not (await call("upload_source", filename="router-guide-v2.pdf", content_base64=pdf(b"two"), replaces="S999"))["ok"]
    b = await call("upload_source", filename="router-guide-v2.pdf", content_base64=pdf(b"two"), replaces=sid)
    srcs = {s["id"]: s for s in b["room"]["sources"]}
    assert b["ok"] and srcs[sid]["status"] == "superseded" and srcs[b["sourceId"]]["title"] == "router-guide.pdf" and srcs[b["sourceId"]]["version"] != srcs[sid]["version"]
    assert not (await call("withdraw_source", source_id="S1"))["ok"]                      # rationale required
    w = await call("withdraw_source", source_id="S1", rationale="Replaced by the vendor's new architecture pack")
    assert w["ok"] and next(s for s in w["room"]["sources"] if s["id"] == "S1")["status"] == "withdrawn"
    assert not (await call("withdraw_source", source_id="S1", rationale="again"))["ok"]

    # fresh copy of the seed for the interpretation and run checks
    tmp2 = os.path.join(base, "northstar-2"); os.environ["SCD_ROOM"] = tmp2
    # multiple interpretations, corrections with revisions (p10–p13)
    for f in ["FD-2", "FD-3", "FD-4", "FD-5"]:
        await call("answer_question", finding_id=f, answer="Answer for " + f)
    c = await call("correct_interpretation", interp_id="INT-1", text="Provisioning and router configuration run in parallel.")
    it = next(x for x in c["room"]["interpretations"] if x["id"] == "INT-1")
    assert c["ok"] and it["status"] == "revision_requested" and it["corrections"][-1]["text"].startswith("Provisioning")
    assert not (await call("confirm_interpretation", interp_id="INT-1"))["ok"]          # waits for the revision
    steps = [dict(s) for s in it["steps"]]; steps[1]["deps"] = []; steps[2]["deps"] = [steps[0]["id"], steps[1]["id"]]
    rv = await call("propose_interpretation", source_id=it["source"], headline="Provisioning and router configuration in parallel.", subline="Activation waits for both.",
                    steps=steps, fields=it["fields"], context=it["context"], interp_id="INT-1", note="Revised after correction")
    it = next(x for x in rv["room"]["interpretations"] if x["id"] == "INT-1")
    assert rv["ok"] and it["version"] == 2 and it["status"] == "awaiting_confirmation" and len(it["history"]) == 1
    assert (await call("confirm_interpretation", interp_id="INT-1"))["ok"]
    assert not (await call("approve_plan"))["ok"]                                         # INT-2 still open
    assert (await call("confirm_interpretation", interp_id="INT-2"))["ok"]

    # Full Auto plan run (p14–p18)
    assert not (await call("next_task"))["ok"]                                            # nothing started yet
    assert not (await call("start_plan", mode="turbo"))["ok"]
    room = (await call("get_room"))["room"]
    for n in room["nodes"]:
        if n["status"] not in ("approved", "approved_conditions"):
            await call("review_item", item_id=n["id"], decision="approve")
    st = await call("start_plan", mode="full_auto")
    assert st["ok"] and st["room"]["plan"]["status"] == "approved" and st["room"]["plan"]["run"]["packages"]
    assert not (await call("start_plan"))["ok"]                                           # already running
    assert not (await call("request_plan_change", text="split T3"))["ok"]                 # not while running
    done = 0
    for _ in range(12):
        nt = await call("next_task")
        if not nt["task"]:
            break
        assert (await call("submit_task_output", task_id=nt["task"]["id"], output_ref=f"{nt['task']['id']}-out.json"))["ok"]
        done += 1
    room = (await call("get_room"))["room"]
    assert done == len(room["plan"]["tasks"]) and room["plan"]["run"]["status"] == "completed" and all(t["status"] == "done" for t in room["plan"]["tasks"])
    assert (await call("request_plan_change", text="Split T3 for provider-managed routers"))["ok"]

    # report versions (p27–p28)
    r1 = await call("regenerate_report"); r2 = await call("regenerate_report")
    assert r1["room"]["report"]["version"] == 1 and r2["room"]["report"]["version"] == 2

    # delete (p23): refused for a pinned room; otherwise the name must match and the folder goes to the trash
    assert not (await call("delete_room", confirm_name=room["room"]["name"]))["ok"]
    os.environ.pop("SCD_ROOM")
    nr = await call("create_room", name="Harbor Fibre", purpose="Fibre launch", scope=["OSM COM"])
    folder = pathlib.Path(next(p["folder"] for p in nr["room"]["portfolio"] if p["name"] == "Harbor Fibre"))
    assert not (await call("delete_room", confirm_name="Harbor"))["ok"]
    d = await call("delete_room", confirm_name="Harbor Fibre")
    assert d["ok"] and not folder.exists() and any(pathlib.Path(base, "rooms", ".trash").iterdir())
    return log


def test_wireframe_tools():
    asyncio.run(run())


if __name__ == "__main__":
    for line in asyncio.run(run()):
        print(line)
    print("PASS")
