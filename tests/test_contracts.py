"""Contracts: the JSON Schemas for room.json, roles.json, audit entries, manifests and view specs.

1. Every room the server writes in a full workflow (and the seed and pilot rooms) matches room.schema.json; its
   roles.json, audit.jsonl lines, manifests and approved specs match theirs.
2. jsonschema validation reports exactly what the original built-in validators reported (tests/builtin_schema.py),
   on real specs and on hundreds of seeded random mutations of them, and on a set of view specs.
3. The schemas and the generated code (Pydantic models, TypeScript types, Ajv validators) are up to date.
"""
import asyncio
import copy
import json
import os
import pathlib
import random
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "plugin" / "server")); sys.path.insert(0, str(ROOT / "tests"))
from scd_studio import model as M, rules as R, validation as V  # noqa: E402
import builtin_schema as B  # noqa: E402


def _sc(res):
    return res.structured_content if hasattr(res, "structured_content") else res[1] if isinstance(res, tuple) else res


async def full_room(base: pathlib.Path) -> pathlib.Path:
    os.environ.update(SCD_ROOM=str(base / "ns"), SCD_USER="u-maya", SCD_ROOMS_DIR=str(base / "rooms"))
    from scd_studio import server as S
    from test_model_tools import make_workspace
    call = lambda t, **a: S.server.call_tool(t, a)  # noqa: E731
    await call("report_progress", kind="extracting", label="x", done=1, total=2, steps=[{"label": "a", "state": "done"}, {"label": "b", "state": "active"}])
    await call("finish_progress", summary="ok")
    for f in ["FD-2", "FD-3", "FD-4", "FD-5"]:
        await call("answer_question", finding_id=f, answer="A " + f)
    await call("correct_interpretation", text="parallel please")
    it = _sc(await call("get_room"))["room"]["interpretations"][0]
    await call("propose_interpretation", source_id=it["source"], headline="h2", subline="s", steps=it["steps"], fields=it["fields"], interp_id=it["id"], note="revised")
    await call("confirm_interpretation"); await call("confirm_interpretation")
    for n in _sc(await call("get_room"))["room"]["nodes"]:
        if n["status"] not in ("approved", "approved_conditions"):
            await call("review_item", item_id=n["id"], decision="approve_conditions" if n["id"] == "AT2" else "approve", rationale="ok")
    await call("request_plan_change", text="split T3")
    await call("start_plan", mode="full_auto")
    while (t := _sc(await call("next_task")).get("task")):
        await call("submit_task_output", task_id=t["id"], output_ref="out.json")
    await call("regenerate_report")
    await call("save_view", spec={"type": "table", "title": "T", "filter": {"statuses": ["conflict"]}})
    await call("approve_baseline")
    await call("open_rework", reason="r", task_ids=["T5"]); await call("close_rework", decision="discard", rationale="no")
    people = _sc(await call("get_room"))["room"]["people"] + [{"id": "u-x", "name": "X Y", "logins": ["xy"], "roles": ["release_authority"]}]
    assert _sc(await call("update_roles", people=people, rationale="add"))["ok"]
    os.environ["SCD_USER"] = "u-x"; assert _sc(await call("release_bundle"))["ok"]
    os.environ["SCD_USER"] = "u-maya"
    await call("import_workspace", path=str(make_workspace(base / "ds")))
    await call("upload_source", filename="n.md", content_base64="IyBoZWxsbwo=")
    await call("withdraw_source", source_id="S1", rationale="old")
    return base / "ns"


def check_files():
    folder = asyncio.run(full_room(pathlib.Path(tempfile.mkdtemp())))
    for f in [ROOT / "data" / "room-northstar.json", ROOT / "data" / "room-pilot.json", folder / "room.json"]:
        assert not V.errors("room", json.loads(f.read_text())), (f.name, V.errors("room", json.loads(f.read_text()))[:3])
    assert not V.errors("roles", json.loads((folder / "roles.json").read_text()))
    lines = (folder / "audit.jsonl").read_text().splitlines()
    assert lines and all(not V.errors("audit", json.loads(x)) for x in lines)
    ms = list((folder / "manifests").glob("*.json"))
    assert ms and all(not V.errors("manifest", json.loads(m.read_text())) for m in ms)
    for sp in list((folder / "specs").glob("*.json")) + list((folder / "handoff").glob("*/spec.json")):
        assert V.spec_errors(json.loads(sp.read_text())) == []
    print(f"room, roles, {len(lines)} audit entries, {len(ms)} manifests and the specs match their schemas")
    return folder


# ---------------------------------------------------------------- jsonschema vs the built-in validators
def mutations(spec: dict, rnd: random.Random, n: int):
    """Seeded random breakages: wrong types, empty strings, bad patterns and enums, missing fields, duplicates."""
    paths = []

    def walk(x, p):
        paths.append(p)
        if isinstance(x, dict):
            for k, v in x.items():
                walk(v, p + [k])
        elif isinstance(x, list):
            for i, v in enumerate(x):
                walk(v, p + [i])
    walk(spec, [])
    for _ in range(n):
        s = copy.deepcopy(spec)
        for _ in range(rnd.randint(1, 4)):
            p = rnd.choice(paths)
            try:
                parent = s
                for q in p[:-1]:
                    parent = parent[q]
                if not p:
                    continue
                k = p[-1]; cur = parent[k]
            except (KeyError, IndexError, TypeError):
                continue
            op = rnd.choice(["type", "empty", "delete", "dup", "junk", "null", "num", "pattern"])
            if op == "type":
                parent[k] = [cur] if not isinstance(cur, list) else {"x": cur}
            elif op == "empty" and isinstance(cur, str):
                parent[k] = ""
            elif op == "delete" and isinstance(parent, dict):
                del parent[k]
            elif op == "dup" and isinstance(cur, list) and cur:
                cur.append(copy.deepcopy(cur[0]))
            elif op == "junk" and isinstance(cur, dict):
                cur["zz_extra"] = 1
            elif op == "null":
                parent[k] = None
            elif op == "num":
                parent[k] = True if rnd.random() < 0.3 else 7
            elif op == "pattern" and isinstance(cur, str):
                parent[k] = "has space " + cur
        yield s


def specs() -> list[dict]:
    out = []
    for f in ["room-northstar.json", "room-pilot.json"]:
        r = R.normalize(json.loads((ROOT / "data" / f).read_text()))
        out.append(M.build_spec(r)[0])
        settled = copy.deepcopy(r)
        for n in settled["nodes"]:
            n["status"] = "approved"
        for e in settled["edges"]:
            e["status"] = "approved"
        out.append(M.build_spec(settled)[0])
    return out


def check_spec_messages():
    rnd = random.Random(20261128)
    n = same = crashed = 0
    for base in specs():
        for s in [base, *mutations(base, rnd, 120), 5, "x", None, [], {}]:
            try:
                want = B.schema_errors(s, M.SPEC_SCHEMA)
            except TypeError:  # the built-in validator crashed on a non-hashable unique key; the new one reports it
                crashed += 1; V.spec_errors(s); continue
            got = V.spec_errors(s)
            assert got == want, f"spec messages differ:\n  builtin:    {want[:6]}\n  jsonschema: {got[:6]}"
            n += 1; same += bool(want)
    print(f"spec.json: jsonschema and the built-in validator agree on {n} specs ({same} invalid; {crashed} more crashed the built-in one)")


VIEWS = [
    {"type": "table", "title": "Conflicts", "filter": {"statuses": ["conflict", "incomplete"]}},
    {"type": "chart", "title": "By status", "groupBy": "status"}, {"type": "matrix", "title": "M", "groupBy": "type", "columns": "status"},
    {"type": "flow", "title": "F", "pattern": "FP1"}, {"type": "compare", "title": "C", "compare": {"kind": "spec", "a": "v1", "b": "draft"}},
    {"type": "html", "title": "Custom page", "html": "<script>alert(1)</script>"}, {"type": "table", "title": ""}, {"type": "table", "title": "   "},
    {"type": "table", "title": "x" * 81}, {"type": "table"}, {"title": "no type"}, {}, [], "table", None, 7,
    {"type": "table", "title": "t", "filter": {"types": ["cfs", "nope", "gap", "nope2"], "statuses": ["approved", "weird"], "extra": 1}},
    {"type": "table", "title": "t", "filter": "all"}, {"type": "chart", "title": "t", "groupBy": "owner"}, {"type": "matrix", "title": "t", "columns": "type"},
    {"type": "compare", "title": "t"}, {"type": "compare", "title": "t", "compare": {"kind": "spec", "a": "v1"}}, {"type": "compare", "title": "t", "compare": "v1"},
    {"type": "compare", "title": "t", "compare": {"kind": "other", "a": 1, "b": "x"}}, {"type": "table", "title": "t", "compare": {"kind": "spec", "a": "v1", "b": "v2"}},
    {"type": "table", "title": "t", "pattern": "FP1"}, {"type": "flow", "title": "t", "pattern": 3}, {"type": "graph", "title": 5, "html": 1, "script": 2},
    {"type": "nope", "title": "t", "compare": {"kind": "spec", "a": "v1", "b": "v2"}, "pattern": "x", "groupBy": "x", "columns": "x", "filter": {"types": ["zz"]}},
    {"type": "table", "title": "t", "filter": {"types": ["cfs", "cfs", "bad", "bad"]}},
]


def check_view_messages():
    types = set(M.CLASSES) | {"gap"}
    for v in VIEWS:
        want = B.validate_view(v, types); got = V.view_errors(v)
        assert got == want, f"view {json.dumps(v)[:80]}:\n  builtin:    {want}\n  jsonschema: {got}"
        assert R.validate_view(v) == want
    print(f"view specs: jsonschema and the built-in rules agree on {len(VIEWS)} specs")


def check_generated():
    out = subprocess.run([sys.executable, str(ROOT / "tools" / "write_schemas.py"), "--check"], capture_output=True, text=True)
    assert out.returncode == 0, out.stdout + out.stderr
    out = subprocess.run([sys.executable, str(ROOT / "tools" / "gen_contracts.py"), "--check"], capture_output=True, text=True)
    assert out.returncode == 0, out.stdout + out.stderr
    print("schemas and generated code are up to date")


if __name__ == "__main__":
    check_files()
    check_spec_messages()
    check_view_messages()
    if "--no-gen" not in sys.argv:
        check_generated()
    print("PASS")
