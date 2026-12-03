"""As in the walkthrough recording, there is no item-by-item approval step: confirming the interpretation approves the
evidence behind it, and Start in Full Auto after a stopped run reopens the failed task and covers evidence still waiting."""
import json
import os
import pathlib
import shutil
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "plugin" / "server"))
os.environ.pop("SCD_USER", None)

from scd_studio.room import Room  # noqa: E402

PENDING = ("proposed", "inferred")


def fresh(tmp: pathlib.Path) -> Room:
    d = tmp / "room"; d.mkdir()
    shutil.copy(ROOT / "data" / "room-northstar.json", d / "room.json")
    rm = Room(d)
    rm.r["user"]["roles"] = ["reviewer", "approver"]
    for f in rm.r["findings"]:  # every question decided, so the interpretation can be confirmed
        if f["status"] not in ("resolved", "accepted_risk", "deferred", "not_applicable", "dismissed"):
            f["status"] = "accepted_risk"
    for it in rm.r["interpretations"]:
        it["status"] = "awaiting_confirmation"
    for n in rm.r["nodes"]:
        if n["status"] in ("approved", "approved_conditions"):
            n["status"] = "proposed"
    return rm


def main():
    with tempfile.TemporaryDirectory() as t:
        rm = fresh(pathlib.Path(t))
        pending = sum(1 for n in rm.r["nodes"] if n["status"] in PENDING)
        assert pending, "the seed has items to approve"
        its = rm.r["interpretations"]
        for i, it in enumerate(its):
            res = rm.apply("confirm_interpretation", {"interp_id": it["id"]})
            assert res["ok"], res
            left = [n for n in rm.r["nodes"] if n["status"] in PENDING]
            if i < len(its) - 1:
                assert len(left) == pending, "items wait until the last interpretation is confirmed"
        assert not [n for n in rm.r["nodes"] if n["status"] in PENDING], "confirming approves the evidence"
        assert "approved with it" in res["message"], res["message"]
        assert any(e.get("rationale") == "Approved with the confirmed interpretation." for e in rm.r["audit"]), "each approval is audited"

    with tempfile.TemporaryDirectory() as t:
        rm = fresh(pathlib.Path(t))
        for it in rm.r["interpretations"]:  # confirmed earlier, before this behaviour existed: items still proposed
            it["status"] = "confirmed"
        p = rm.r["plan"]
        if not p["tasks"]:
            p["tasks"] = [{"id": "T1", "title": "Prepare", "capability": "scd-preparation", "deps": [], "blockers": [], "detail": "x",
                           "agent": "Preparation agent", "status": "not_started", "package": "pending"}]
        p["status"] = "approved"
        for tk in p["tasks"]:
            tk["status"] = "not_started"; tk["package"] = "pending"; tk["blockers"] = []
        p["tasks"][0]["status"] = "failed"
        p["run"] = {"mode": "full_auto", "status": "stopped", "reason": "T1 failed"}
        res = rm.apply("start_plan", {"mode": "full_auto"})
        assert res["ok"], res
        assert p["tasks"][0]["status"] == "not_started" and p["tasks"][0]["package"] == "approved", p["tasks"][0]
        assert not [n for n in rm.r["nodes"] if n["status"] in PENDING], "Start covers evidence still waiting"
        assert p["run"]["status"] == "running"
        # a run left "running" with a failed task (pressed Start on an older version) is ended by next_task
        p["tasks"][0]["status"] = "failed"; p["run"]["status"] = "running"
        res = rm.apply("next_task", {})
        assert res["ok"] and p["run"]["status"] == "stopped" and "presses Start" in res["message"], res
        p["run"]["status"] = "running"; p["tasks"][0]["status"] = "running"
        # the run stops again: finishing its progress records a failure, never a row of ticks
        rm.r["progress"] = {"kind": "executing", "label": "Running plan v1", "done": 0, "total": 2, "status": "running", "started": "x", "updated": "x",
                            "steps": [{"label": "T1", "state": "active"}, {"label": "T2", "state": "pending"}]}
        p["run"]["status"] = "stopped"
        assert rm.apply("finish_progress", {"summary": "Stopped at T1."})["ok"]
        assert rm.r["progress"]["status"] == "failed" and [x["state"] for x in rm.r["progress"]["steps"]] == ["failed", "pending"], rm.r["progress"]
        json.dumps(rm.r)
    with tempfile.TemporaryDirectory() as t:  # Primary / Auxiliary on a product -> CFS mapping
        rm = fresh(pathlib.Path(t))
        e = next(x for x in rm.r["edges"] if x.get("rel") == "realizes")
        assert not rm.apply("set_relationship", {"product_id": e["from"], "cfs_id": e["to"], "relationship": "secondary"})["ok"]
        res = rm.apply("set_relationship", {"product_id": e["from"], "cfs_id": e["to"], "relationship": "auxiliary"})
        assert res["ok"] and e["qualifier"] == "Auxiliary", res
        from scd_studio import rules as R
        for n in rm.r["nodes"]:
            n["status"] = "approved"
        for x in rm.r["edges"]:
            x["status"] = "approved"
        spec, _ = R.build_spec(rm.r)
        assert '"relationship": "Auxiliary"' in json.dumps(spec), "spec.json carries the relationship"
    with tempfile.TemporaryDirectory() as t:  # a download saved into exports/ when the host cannot download
        rm = fresh(pathlib.Path(t))
        res = rm.apply("export_file", {"name": "../../evil name.json", "content_b64": "e30="})
        out = rm.folder / "exports" / "evil-name.json"
        assert res["ok"] and out.read_text() == "{}" and res["path"] == str(out), res
        assert not rm.apply("export_file", {"name": "x.json", "content_b64": "not base64!"})["ok"]
    print("test_one_click_evidence: PASS")


if __name__ == "__main__":
    main()
