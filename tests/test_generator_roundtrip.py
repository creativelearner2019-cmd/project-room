"""Round trip with the Design Studio cartridge generator: release spec.json from the project room, generate an
OSM COM workspace from it with the generator skill, read that workspace back and import it as the baseline.

Needs the oracle-scd-ds-artefact-generation-agent skill; set SCD_GENERATOR to its folder (skipped when absent).
"""
import asyncio
import glob
import json
import os
import pathlib
import subprocess
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "plugin" / "server"))
from scd_studio import model as M, server as S, workspace as WS  # noqa: E402

GEN = os.environ.get("SCD_GENERATOR") or next(iter(glob.glob(os.path.expanduser("~/.claude/skills/**/oracle-scd-ds-artefact-generation-agent"), recursive=True)), "")


def _sc(res):
    return res.structured_content if hasattr(res, "structured_content") else res[1] if isinstance(res, tuple) else res


async def run() -> list[str]:
    log: list[str] = []
    base = pathlib.Path(tempfile.mkdtemp())
    os.environ.update(SCD_ROOM=str(base / "ns"), SCD_USER="u-maya", SCD_ROOMS_DIR=str(base / "rooms"))

    async def call(_tool, **args):
        return _sc(await S.server.call_tool(_tool, args))

    for f in ["FD-2", "FD-3", "FD-4", "FD-5"]:
        await call("answer_question", finding_id=f, answer="Answer " + f)
    await call("confirm_interpretation"); await call("confirm_interpretation")
    for n in (await call("get_room"))["room"]["nodes"]:
        if n["status"] not in ("approved", "approved_conditions"):
            await call("review_item", item_id=n["id"], decision="approve")
    st = await call("start_plan", mode="full_auto")
    assert all(t.get("manifest") for t in st["room"]["plan"]["tasks"])                 # Full Auto writes every manifest at Start
    while True:
        nt = await call("next_task")
        if not nt.get("task"):
            break
        await call("submit_task_output", task_id=nt["task"]["id"], output_ref=f"{nt['task']['id']}.json")
    assert (await call("approve_baseline"))["ok"]
    os.environ["SCD_USER"] = "u-arjun"
    rel = await call("release_bundle")
    assert rel["ok"], rel["message"]
    spec_path = pathlib.Path(rel["bundlePath"], "spec.json")
    log.append(f"released {spec_path.name} ({spec_path.stat().st_size} bytes)")

    out = base / "generated"
    res = subprocess.run([sys.executable, "-I", f"{GEN}/scripts/generate_osm_com.py", "--spec", str(spec_path), "--output", str(out), "--no-build"],
                         capture_output=True, text=True, timeout=600, cwd=base)
    assert res.returncode == 0, res.stderr[-2000:]
    log.append("generator: " + ((res.stdout + res.stderr).strip().splitlines() or ["(no output)"])[-1])
    inv = WS.read_workspace(out)
    names = {e["name"] for e in inv["entities"]}
    assert {"BusinessConnectivityPS", "ConnectivityCFS"} <= names, sorted(names)[:40]
    assert not inv["problems"], inv["problems"]
    log.append(f"generated workspace: {inv['counts']['projects']} projects, {inv['counts']['entities']} entities, structure valid")

    os.environ["SCD_USER"] = "u-maya"
    imp = await call("import_workspace", path=str(out))
    assert imp["ok"]
    rows = {x["name"]: x["change"] for x in M.build_spec(imp["room"])[0]["x-scd"]["incremental"]["rows"]}
    assert rows["BusinessConnectivityPS"] == "unchanged" and rows["ConnectivityCFS"] == "unchanged", rows
    log.append("re-imported: the released product and CFS are recognised as existing and unchanged")
    return log


def test_generator_roundtrip():
    if not GEN:
        import pytest
        pytest.skip("cartridge generator skill not installed")
    asyncio.run(run())


if __name__ == "__main__":
    if not GEN:
        print("SKIP: generator skill not found"); sys.exit(0)
    for line in asyncio.run(run()):
        print(line)
    print("PASS")
