"""The screens' TypeScript model (web/src/model.ts) must give the same answers as the server's Python model
(model.py): ontology findings, spec.json, validation report, incremental comparison, diffs and manifest digests.

Needs node and the compiled web/build/model.js (built by `python3 build.py`, a Vite library build of web/src/model.ts). Skipped when node is absent.
"""
import asyncio
import copy
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "plugin" / "server"))
sys.path.insert(0, str(ROOT / "tests"))
from scd_studio import model as M, rules as R, server as S  # noqa: E402

PKG = ROOT / "plugin" / "server" / "scd_studio"
# spec.json fingerprints recorded on the code before the stack migration (fixed clock and folder); every step must keep them
FINGERPRINTS = {"northstar seed": "sha256:76f40ab6f1dabb9a", "pilot": "sha256:49a59ff29da064af",
                "approved + workspace": "sha256:b5901cc43261b65c", "broken": "sha256:963ef25de26699bd"}


def _sc(res):
    return res.structured_content if hasattr(res, "structured_content") else res[1] if isinstance(res, tuple) else res


async def approved_room(base: pathlib.Path) -> dict:
    """Northstar taken to a released baseline, with a workspace imported afterwards. The clock is fixed so the
    approval time in spec.json, and so the fingerprints, are the same on every run."""
    from scd_studio import room as RM
    RM._now = lambda: "2026-11-28T12:00:00"
    os.environ.update(SCD_ROOM=str(base / "ns"), SCD_USER="u-maya", SCD_ROOMS_DIR=str(base / "rooms"))
    call = lambda t, **a: S.server.call_tool(t, a)  # noqa: E731
    for f in ["FD-2", "FD-3", "FD-4", "FD-5"]:
        await call("answer_question", finding_id=f, answer="A " + f)
    await call("confirm_interpretation"); await call("confirm_interpretation")
    for n in _sc(await call("get_room"))["room"]["nodes"]:
        if n["status"] not in ("approved", "approved_conditions") or n["id"] == "AT2":  # confirming approved the rest already
            await call("review_item", item_id=n["id"], decision="approve_conditions" if n["id"] == "AT2" else "approve", rationale="Fibre only")
    await call("start_plan", mode="full_auto")
    while True:
        nt = _sc(await call("next_task"))
        if not nt.get("task"):
            break
        await call("submit_task_output", task_id=nt["task"]["id"], output_ref="out.json")
    await call("approve_baseline")
    from test_model_tools import make_workspace
    await call("import_workspace", path=str(make_workspace(base / "ds")))
    return _sc(await call("get_room"))["room"]


def cases() -> list[tuple[str, dict]]:
    base = pathlib.Path(tempfile.gettempdir()) / "scd-parity"  # a fixed folder: the workspace path is part of spec.json
    shutil.rmtree(base, ignore_errors=True); base.mkdir()
    ns = json.loads((ROOT / "data" / "room-northstar.json").read_text())
    pilot = json.loads((ROOT / "data" / "room-pilot.json").read_text())
    done = asyncio.run(approved_room(base))
    broken = copy.deepcopy(done)  # cycles, bad link, duplicate positions, missing data types, both realizations
    broken["edges"] += [{"from": "F8", "to": "F1", "type": "next", "status": "approved"}, {"from": "PS1", "to": "RL1", "type": "configures", "status": "approved"},
                        {"from": "PS1", "to": "RP2", "type": "realized as resource", "status": "approved"}, {"from": "FP1", "to": "F2", "type": "step 2", "status": "approved"},
                        {"from": "OS1", "to": "ST1", "type": "stage 2", "status": "approved"}, {"from": "OI1", "to": "F4", "type": "runs", "status": "approved"}]
    broken["edges"] = [e for e in broken["edges"] if not (e["from"] == "SP1" and e["to"] == "TK2")]  # a manual task with no subprocess
    for n in broken["nodes"]:
        if n["id"] == "AT1":
            n["props"] = {}
        if n["id"] == "PS1":
            n["label"] = "Business Connectivity — fibre ünd copper"
    out = []
    for name, r in [("northstar seed", ns), ("pilot", pilot), ("approved + workspace", done), ("broken", broken)]:
        r = R.normalize(copy.deepcopy(r)) if name != "broken" else R.normalize({**copy.deepcopy(r), "edges": [{k: v for k, v in e.items() if k not in ("rel", "qualifier")} for e in r["edges"]]})
        out.append((name, r))
    return out


def python_answers(r: dict) -> dict:
    spec, excl = M.build_spec(r)
    t = r["plan"]["tasks"][-1]
    other = copy.deepcopy(spec); other["studioModel"]["domains"] = other["studioModel"]["domains"][1:] + [{"name": "Zeta", "displayName": "Zeta"}]
    return {"check": M.check_model(r), "checkSettled": M.check_model(r, True), "spec": spec, "excluded": [n["id"] for n in excl],
            "report": M.validate_spec(r, spec), "incremental": M.incremental(r) if r.get("workspace") else None, "diff": M.diff_spec(spec, other),
            "manifest": M.manifest_inputs(r, t), "digest": M.manifest_digest(M.manifest_inputs(r, t)),
            "relations": [M.resolve_relation(x, a, b) for x, a, b in [("uses pattern (Mobile)", "product_spec", "fulfillment_pattern"), ("step 12", "fulfillment_pattern", "fulfillment_step"),
                                                                       ("fulfilled by (TMF 641)", "fulfillment_step", "system"), ("fulfilled by", "rfs", "system"), ("decomposes to", "cfs", "rfs"),
                                                                       ("nonsense", "cfs", "rfs"), ("Realizes", "product_spec", "cfs")]],
            "pascal": [M.pascal(x) for x in ["Decompose to CFS / RFS", "5G slice", "ünd copper", ""]]}


JS = r"""
const fs = require("fs");
globalThis.__ONTOLOGY__ = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
globalThis.__SPEC_SCHEMA__ = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
const Model = new Function(fs.readFileSync(process.argv[4], "utf8") + "; return Model;")();
const rooms = JSON.parse(fs.readFileSync(process.argv[5], "utf8"));
const broken = JSON.parse(fs.readFileSync(process.argv[6], "utf8"));
const out = rooms.map(r => {
  const { spec, excluded } = Model.buildSpec(r); const t = r.plan.tasks[r.plan.tasks.length - 1];
  const other = JSON.parse(JSON.stringify(spec)); other.studioModel.domains = [...other.studioModel.domains.slice(1), { name: "Zeta", displayName: "Zeta" }];
  return { check: Model.checkModel(r), checkSettled: Model.checkModel(r, true), spec, excluded: excluded.map(n => n.id), report: Model.validateSpec(r, spec),
    incremental: r.workspace ? Model.incremental(r) : null, diff: Model.diffSpec(spec, other), manifest: Model.manifestInputs(r, t), digest: Model.manifestDigest(Model.manifestInputs(r, t)),
    relations: [["uses pattern (Mobile)", "product_spec", "fulfillment_pattern"], ["step 12", "fulfillment_pattern", "fulfillment_step"], ["fulfilled by (TMF 641)", "fulfillment_step", "system"],
      ["fulfilled by", "rfs", "system"], ["decomposes to", "cfs", "rfs"], ["nonsense", "cfs", "rfs"], ["Realizes", "product_spec", "cfs"]].map(([x, a, b]) => Model.resolveRelation(x, a, b)),
    pascal: ["Decompose to CFS / RFS", "5G slice", "ünd copper", ""].map(Model.pascal) };
});
process.stdout.write(JSON.stringify({ out, schema: broken.map(s => Model.schemaErrors(s)) }));
"""


def run() -> list[str]:
    node = shutil.which("node")
    js = ROOT / "web" / "build" / "model.js"
    assert node and js.exists(), "needs node and web/build/model.js"
    cs = cases()
    tmp = pathlib.Path(tempfile.mkdtemp())
    (tmp / "rooms.json").write_text(json.dumps([r for _, r in cs]))
    (tmp / "run.js").write_text(JS)
    # broken specs: seeded random mutations; Ajv (screens) and jsonschema (server) must report the same schema problems
    import random
    from test_contracts import mutations
    sp = M.build_spec(cs[0][1])[0]
    broken = [x for x in mutations(sp, random.Random(7), 200) if isinstance(x, dict)]
    (tmp / "broken.json").write_text(json.dumps(broken))
    res = subprocess.run([node, str(tmp / "run.js"), str(PKG / "ontology" / "scd-ontology.json"), str(PKG / "schemas" / "studio-model-spec.v2.schema.json"), str(js), str(tmp / "rooms.json"), str(tmp / "broken.json")],
                         capture_output=True, text=True, timeout=120)
    assert res.returncode == 0, res.stderr[-3000:]
    got = json.loads(res.stdout); ts = got["out"]
    from scd_studio import validation as V
    for i, (b, t) in enumerate(zip(broken, got["schema"])):
        assert V.spec_errors(b) == t, f"broken spec {i}: schema errors differ\n  python: {V.spec_errors(b)[:4]}\n  ts:     {t[:4]}"
    log = []
    for (name, r), t in zip(cs, ts):
        py = json.loads(json.dumps(python_answers(r)))
        py["relations"] = [list(x) for x in py["relations"]]
        for k in py:
            if py[k] != t[k]:
                a, b = json.dumps(py[k], sort_keys=True, indent=1).splitlines(), json.dumps(t[k], sort_keys=True, indent=1).splitlines()
                first = next((i for i, (x, y) in enumerate(zip(a, b)) if x != y), min(len(a), len(b)))
                raise AssertionError(f"{name}: {k} differs at line {first}:\n  python: {a[first] if first < len(a) else '<end>'}\n  ts:     {b[first] if first < len(b) else '<end>'}")
        rep = py["report"]
        assert rep["specFingerprint"] == FINGERPRINTS[name], f"{name}: spec fingerprint {rep['specFingerprint']} differs from the recorded {FINGERPRINTS[name]}"
        log.append(f"{name}: identical — {len(py['check'])} ontology findings, spec {rep['specFingerprint']}, validation {'passed' if rep['passed'] else 'failed'}")
    log.append(f"{len(broken)} broken specs: Ajv and jsonschema report identical schema problems ({sum(1 for x in got['schema'] if x)} with problems)")
    return log


def test_parity():
    if not shutil.which("node"):
        import pytest
        pytest.skip("node not installed")
    run()


if __name__ == "__main__":
    for line in run():
        print(line)
    print("PASS")
