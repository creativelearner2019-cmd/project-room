"""End-to-end check of the scd-studio MCP server, in process.

Run: cd python && python -m pytest -q   (or: python tests/test_server.py)
"""
import asyncio
import hashlib
import json
import os
import pathlib
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "plugin" / "server"))
from scd_studio import server as S  # noqa: E402


def _sc(res):
    if hasattr(res, "structured_content"):
        return res.structured_content
    if isinstance(res, tuple):
        return res[1]
    return res


async def run() -> list[str]:
    log: list[str] = []
    tmp = tempfile.mkdtemp()
    os.environ["SCD_ROOM"] = tmp
    os.environ["SCD_USER"] = "u-maya"

    async def call(_tool, **args):
        r = _sc(await S.server.call_tool(_tool, args))
        log.append(f"{'OK ' if r['ok'] else 'NO '} {_tool} {args or ''} -> {r['message']}")
        return r

    tools = await S.server.list_tools()
    meta = {t.name: (t.meta or {}) for t in tools}
    assert meta["approve_plan"]["ui"]["visibility"] == ["app"], "approvals must be app-only"
    assert meta["open_review_queue"]["ui"]["resourceUri"] == "ui://scd-studio/review"
    res = await S.server.list_resources()
    assert {str(x.uri) for x in res} >= {f"ui://scd-studio/{s}" for s in S.SCREENS}
    html = await S.server.read_resource("ui://scd-studio/review")
    body = list(html)[0]
    assert "text/html;profile=mcp-app" in str(getattr(body, "mime_type", "")) and "<html" in body.content
    log.append(f"{len(tools)} tools, {len(res)} UI resources")

    # unknown identity can look but not decide
    os.environ["SCD_USER"] = "someone-else"
    assert not (await call("answer_question", finding_id="FD-2", answer="x"))["ok"]
    os.environ["SCD_USER"] = "u-maya"
    # proposals from the assistant: evidence must resolve, everything lands as proposed
    doc = pathlib.Path(tmp, "router-guide.pptx"); doc.write_bytes(b"PK\x03\x04 minimal pptx bytes")
    assert not (await call("register_source", path=str(pathlib.Path(tmp, "old.doc"))))["ok"]
    assert not (await call("register_source", path=str(pathlib.Path(tmp, "deck.pptm"))))["ok"]
    reg = await call("register_source", path=str(doc), sections=[{"loc": "Slide 3 · shape 12", "text": "CPE model X200, provider managed"}])
    sid = reg["sourceId"]
    pr = await call("propose_items", items=[
        {"id": "RL9", "type": "resource_physical", "label": "CPE model X200", "ev": [f"{sid}#Slide 3 · shape 12"], "confidence": 0.8},
        {"id": "BAD1", "type": "rfs", "label": "Ghost RFS", "ev": [f"{sid}#Slide 99"]},
        {"id": "BAD2", "type": "spaceship", "label": "x", "rationale": "y"}],
        edges=[{"from": "RFS2", "to": "RL9", "type": "configures"}])
    assert pr["ok"] and pr["added"] == ["RL9", "RFS2->RL9"] and len(pr["refused"]) == 2
    assert next(n for n in pr["room"]["nodes"] if n["id"] == "RL9")["status"] == "proposed"
    assert not (await call("propose_plan", goal="x", tasks=[{"id": "A", "capability": "nope"}]))["ok"]
    assert not (await call("propose_plan", goal="x", tasks=[{"id": "A", "capability": "scd-package", "deps": ["B"]}, {"id": "B", "capability": "scd-package", "deps": ["A"]}]))["ok"]
    # uploads from a screen: stored in the room, checked, then extracted by the assistant
    import base64
    pdf = base64.b64encode(b"%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF").decode()
    up = await call("upload_source", filename="design-notes.pdf", content_base64=pdf)
    assert up["ok"] and up["room"]["sources"][-1]["status"] == "registered" and up["room"]["sources"][-1]["path"].startswith("sources/")
    fake = base64.b64encode(b"MZ\x90\x00 not really a pdf").decode()
    bad = await call("upload_source", filename="invoice.pdf", content_base64=fake)
    assert not bad["ok"] and "Quarantined" in bad["message"] and not list(pathlib.Path(tmp, "sources").glob("*invoice*"))
    assert not (await call("upload_source", filename="old.doc", content_base64=pdf))["ok"]
    sid = up["sourceId"]
    sec = await call("add_source_sections", source_id=sid, sections=[{"loc": "p1 §1", "text": "Design notes."}])
    assert sec["ok"] and sec["room"]["sources"][-1]["status"] == "extracted"
    lr = await call("list_rooms")
    assert any(p["id"] == lr["room"]["room"]["id"] for p in lr["room"]["portfolio"])
    os.environ["SCD_ROOMS_DIR"] = tmp + "/rooms"; os.environ.pop("SCD_ROOM")
    nr = await call("create_room", name="Harbor Fibre", purpose="Fibre launch", scope=["OSM COM"])
    assert nr["ok"] and nr["room"]["room"]["status"] == "capturing" and len(nr["room"]["portfolio"]) == 1
    os.environ["SCD_ROOM"] = tmp
    assert meta["upload_source"]["ui"]["visibility"] == ["app"]
    assert not (await call("approve_plan"))["ok"]
    assert not (await call("review_item", item_id="RFS2", decision="reject"))["ok"]
    r = await call("propose_view", spec={"type": "html", "title": "x", "html": "<b>"})
    assert not r["ok"] and r["view"] is None
    for f in ["FD-2", "FD-3", "FD-4", "FD-5"]:
        await call("answer_question", finding_id=f, answer="Answer for " + f)
    assert (await call("confirm_interpretation"))["ok"] and (await call("confirm_interpretation"))["ok"]   # INT-1, INT-2
    assert (await call("approve_plan"))["ok"]
    room = (await call("get_room"))["room"]
    for n in room["nodes"]:
        if n["status"] not in ("approved", "approved_conditions"):
            await call("review_item", item_id=n["id"], decision="approve")
    for t in ["T1", "T2", "T3", "T4", "T5"]:
        await call("approve_input_package", task_id=t)
        assert (await call("run_task", task_id=t))["ok"]
        await call("submit_task_output", task_id=t, output_ref=f"{t}-out.json")
        await call("review_output", task_id=t, decision="approve")
    assert (await call("approve_baseline"))["ok"]
    assert not (await call("release_bundle"))["ok"]          # role + separation of duties
    os.environ["SCD_USER"] = "u-arjun"
    rel = await call("release_bundle")
    assert rel["ok"] and pathlib.Path(rel["bundlePath"], "spec.json").exists()
    spec = json.loads(pathlib.Path(rel["bundlePath"], "spec.json").read_text())
    assert spec["schema"] == "oracle-communications-studio-model-spec/v2" and spec["x-scd"]["label"] == "APPROVED" and spec["x-scd"]["baseline"]["approver"] == "Maya Devlin"
    sm = spec["studioModel"]
    assert [p["name"] for p in sm["productSpecifications"]] == ["BusinessConnectivityPS"] and sm["productSpecifications"][0]["domain"] == "BusinessConnectivity"
    assert sm["fulfillmentPatterns"][0]["functionSequence"][:3] == ["OrderIntake", "DecomposeToCFSRFS", "ProvisionAccess"]
    assert sm["productSpecCfsMappings"][0]["customerFacingService"] == "ConnectivityCFS" and sm["productSpecAttributeCfsAttributeMappings"][0]["cfsAttribute"] == "ServiceBandwidth"
    rep = json.loads(pathlib.Path(rel["bundlePath"], "validation-report.json").read_text())
    assert rep["passed"] and rep["checks"]["schema"]["passed"] and rep["checks"]["ontology"]["warnings"]
    log.append(f"bundle: {sorted(x.name for x in pathlib.Path(rel['bundlePath']).iterdir())}")
    # a material change after approval invalidates the baseline
    os.environ["SCD_USER"] = "u-maya"
    await call("review_item", item_id="RL1", decision="reject", rationale="Wrong VLAN model")
    room = (await call("get_room"))["room"]
    assert room["baseline"]["status"] == "needs_rereview" and room["plan"]["status"] == "needs_rereview"
    # audit chain intact
    prev = "genesis"
    for line in pathlib.Path(tmp, "audit.jsonl").read_text().splitlines():
        e = json.loads(line); h = e.pop("hash")
        assert e["prev"] == prev and hashlib.sha256(json.dumps(e, sort_keys=True).encode()).hexdigest()[:16] == h
        prev = h
    log.append("audit chain verified")
    return log


def test_end_to_end():
    asyncio.run(run())


if __name__ == "__main__":
    for line in asyncio.run(run()):
        print(line)
    print("PASS")
