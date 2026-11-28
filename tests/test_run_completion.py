"""A step-by-step run ends when its last output is approved, and a rework can be started again from the plan."""
import asyncio
import os
import pathlib
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "plugin" / "server"))


def _sc(res):
    return res.structured_content if hasattr(res, "structured_content") else res[1] if isinstance(res, tuple) else res


async def main():
    base = pathlib.Path(tempfile.mkdtemp())
    os.environ.update(SCD_ROOM=str(base / "ns"), SCD_USER="u-maya", SCD_ROOMS_DIR=str(base / "rooms"))
    from scd_studio import server as S
    call = lambda t, **a: S.server.call_tool(t, a)  # noqa: E731
    for f in ["FD-2", "FD-3", "FD-4", "FD-5"]:
        await call("answer_question", finding_id=f, answer="A " + f)
    await call("confirm_interpretation"); await call("confirm_interpretation")
    for n in _sc(await call("get_room"))["room"]["nodes"]:
        if n["status"] not in ("approved", "approved_conditions"):
            await call("review_item", item_id=n["id"], decision="approve")
    assert _sc(await call("start_plan", mode="step"))["ok"]

    async def step_through():
        for _ in range(10):
            room = _sc(await call("get_room"))["room"]
            todo = [t for t in room["plan"]["tasks"] if t["status"] != "done"]
            if not todo:
                return room
            for t in todo:
                if _sc(await call("approve_input_package", task_id=t["id"]))["ok"] or t["package"] == "approved":
                    if _sc(await call("run_task", task_id=t["id"]))["ok"]:
                        assert _sc(await call("submit_task_output", task_id=t["id"], output_ref=f"{t['id']}.json"))["ok"]
                        assert _sc(await call("review_output", task_id=t["id"], decision="approve"))["ok"]
        raise AssertionError("tasks did not finish")

    room = await step_through()
    assert room["plan"]["run"]["status"] == "completed", room["plan"]["run"]
    print("step-by-step run completed with its last approved output")
    assert _sc(await call("approve_baseline"))["ok"]
    assert _sc(await call("open_rework", reason="Regenerate", task_ids=["T5"]))["ok"]
    res = _sc(await call("start_plan", mode="step"))
    assert res["ok"], res["message"]
    room = await step_through()
    assert room["plan"]["run"]["status"] == "completed"
    assert _sc(await call("close_rework", decision="accept", rationale="done"))["ok"]
    print("rework started again from the plan and completed")


if __name__ == "__main__":
    asyncio.run(main())
    print("PASS")
