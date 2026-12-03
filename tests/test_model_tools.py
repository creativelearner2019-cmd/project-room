"""Ontology, handoff validation, manifests, rework, version comparison, workspace import and document parsing.

Run: python tests/test_model_tools.py   (or pytest). Standard library only.
"""
import asyncio
import json
import os
import pathlib
import sys
import tempfile
import zipfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "plugin" / "server"))
from scd_studio import docparse, model as M, server as S, workspace as WS  # noqa: E402


def _sc(res):
    return res.structured_content if hasattr(res, "structured_content") else res[1] if isinstance(res, tuple) else res


def make_workspace(root: pathlib.Path, broken: bool = False) -> pathlib.Path:
    """A small Design Studio workspace in the generator's layout."""
    ws = root / "workspace"
    def project(name, desc, natures="com.mslv.studio.core.nature"):
        d = ws / name; (d / "model").mkdir(parents=True)
        builders = ["com.mslv.studio.core.builder.generator", "org.eclipse.jdt.core.javabuilder", "com.mslv.studio.core.builder"]
        if broken and name == "TMF_PO_Fulfillment":
            builders.reverse()
        (d / ".project").write_text("<projectDescription><name>%s</name><projects></projects><buildSpec>%s</buildSpec><natures><nature>%s</nature></natures></projectDescription>"
                                    % (name, "".join(f"<buildCommand><name>{b}</name></buildCommand>" for b in builders), natures))
        for f in [".classpath", ".studio", ".buildNumber"]:
            if not (broken and name == "BroadbandService" and f == ".studio"):
                (d / f).write_text("<x/>")
        (d / f"{name}{desc}").write_text(f'<com:modelEntity xmlns:com="http://www.mslv.com/studio/core/model/common" name="{name}"/>')
        return d
    def entity(d, rel, name, display):
        f = d / "model" / rel; f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(f'<?xml version="1.0"?><modelEntity xmlns="http://www.mslv.com/studio/core/model/common" name="{name}"><displayName>{display}</displayName><entity>SimpleService</entity></modelEntity>')
    p = project("BroadbandProduct", ".ddCartridge"); entity(p, "PRODUCTS/BroadbandPS.cmnProduct", "BroadbandPS", "Broadband PS")
    entity(p, "PRODUCTS/BusinessConnectivityPS.cmnProduct", "BusinessConnectivityPS", "Business Connectivity (old name)")
    s = project("BroadbandService", ".ddCartridge"); entity(s, "BroadbandCFS.custSrvc", "BroadbandCFS", "Broadband CFS")
    entity(s, "OrderIntake.custSrvc", "OrderIntake", "Clashing name")  # a CFS with a function's name -> collision
    f = project("TMF_PO_Fulfillment", ".osmCartridge"); entity(f, "FULFILLMENT_PATTERN/SimpleService.productSpec", "SimpleService", "Simple Service")
    entity(f, "FUNCTION/ProvisionFunction.orderComponentSpec", "ProvisionFunction", "Provision")
    entity(f, "SYSTEM/BillingSystem.orderComponentSpec", "BillingSystem", "Billing")
    if broken:
        (ws / "com" / "Nested" ).mkdir(parents=True); (ws / "com" / "Nested" / ".project").write_text("<projectDescription><name>Nested</name></projectDescription>")
    (root / "docs").mkdir(exist_ok=True)
    return root


def ooxml(path: pathlib.Path, files: dict) -> pathlib.Path:
    with zipfile.ZipFile(path, "w") as z:
        for k, v in files.items():
            z.writestr(k, v)
    return path


async def run() -> list[str]:
    log: list[str] = []
    base = pathlib.Path(tempfile.mkdtemp())
    os.environ.update(SCD_ROOM=str(base / "ns"), SCD_USER="u-maya", SCD_ROOMS_DIR=str(base / "rooms"))

    async def call(_tool, **args):
        r = _sc(await S.server.call_tool(_tool, args))
        log.append(f"{'OK ' if r['ok'] else 'NO '} {_tool} -> {r['message'][:160]}")
        return r

    meta = {t.name: (t.meta or {}) for t in await S.server.list_tools()}
    assert meta["open_rework"]["ui"]["visibility"] == ["app"] and meta["close_rework"]["ui"]["visibility"] == ["app"]
    assert "app" not in meta["get_ontology"]["ui"]["visibility"]

    # ---- ontology on proposals
    onto = await call("get_ontology")
    assert onto["ontology"]["version"] and any(c["sid"]["match"] == "exactMatch" for c in onto["ontology"]["classes"])
    r = await call("propose_items", items=[{"id": "PS9", "type": "product_spec", "label": "Fibre Max", "rationale": "Named by the PM.", "props": {"name": "FibreMaxPS", "domain": "Broadband"}},
                                          {"id": "AT9", "type": "attribute", "label": "Speed", "rationale": "x", "props": {"dataType": "megabits"}},
                                          {"id": "AT8", "type": "attribute", "label": "Speed tier", "rationale": "x", "props": {"dataType": "integer"}},
                                          {"id": "BAD", "type": "cfs", "label": "x", "rationale": "y", "props": {"colour": "red"}}],
                         edges=[{"from": "PS9", "to": "RL1", "type": "assigns"},             # no relation PS -> logical resource named 'assigns'
                                {"from": "PS9", "to": "CFS1", "type": "maps to (auxiliary)"},
                                {"from": "PS9", "to": "AT8", "type": "has characteristic"},
                                {"from": "RFS1", "to": "PS9", "type": "realizes"}])
    assert r["added"] == ["PS9", "AT8", "PS9->CFS1", "PS9->AT8"], r["added"]
    msgs = " ".join(r["refused"])
    assert "megabits" in msgs and "colour" in msgs and "use one of realized_as_resource" in msgs and "no relation" in msgs
    e = next(x for x in r["room"]["edges"] if x["from"] == "PS9" and x["to"] == "CFS1")
    assert e["rel"] == "realizes" and e["qualifier"] == "auxiliary"
    assert next(n for n in r["room"]["nodes"] if n["id"] == "AT8")["props"]["dataType"] == "Number"
    cm = await call("check_model")
    assert any(v["shape"] == "SH-PS-PATTERN" and v["item"] == "PS9" for v in cm["ontologyFindings"])
    # the OSM orchestration layer is part of the ontology: wrong links refused, ordered links checked
    r = await call("propose_items", items=[{"id": "ST9", "type": "orchestration_stage", "label": "Ship stage", "rationale": "x"},
                                          {"id": "TK9", "type": "automation_task", "label": "Ship CPE", "rationale": "x"}],
                         edges=[{"from": "OI1", "to": "F4", "type": "runs"}, {"from": "OS1", "to": "ST9", "type": "stage 1"}, {"from": "TK9", "to": "SYS1", "type": "invokes"}])
    assert "runs" in " ".join(r["refused"]) and r["added"] == ["ST9", "TK9", "OS1->ST9", "TK9->SYS1"]
    shapes = {(v["shape"], v["item"]) for v in (await call("check_model"))["ontologyFindings"]}
    assert ("SH-SEQ-STAGES", "OS1") in shapes and ("SH-ATASK-SUBPROC", "TK9") in shapes and ("SH-STAGE-FUNC", "ST9") in shapes

    # ---- get Northstar to an approved baseline with stored manifests
    for f in ["FD-2", "FD-3", "FD-4", "FD-5"]:
        await call("answer_question", finding_id=f, answer="Answer " + f)
    await call("confirm_interpretation"); await call("confirm_interpretation")
    for n in (await call("get_room"))["room"]["nodes"]:
        if n["status"] not in ("approved", "approved_conditions") or n["id"] in ("PS9", "AT8", "ST9", "TK9"):  # confirming approved the rest
            await call("review_item", item_id=n["id"], decision="reject" if n["id"] in ("PS9", "AT8", "ST9", "TK9") else "approve", rationale="Out of scope" if n["id"] in ("PS9", "AT8", "ST9", "TK9") else "")
    assert (await call("approve_plan"))["ok"]
    pk = await call("approve_input_package", task_id="T1")
    m = next(t for t in pk["room"]["plan"]["tasks"] if t["id"] == "T1")["manifest"]
    assert pathlib.Path(base, "ns", "manifests", m["id"] + ".json").exists() and m["digest"].startswith("sha256:")
    # an approved input changes after the package was approved -> the package is stale and the run is refused
    await call("review_item", item_id="AT2", decision="approve_conditions", rationale="Only for fibre access")
    assert not (await call("run_task", task_id="T1"))["ok"]                    # the change also sent the plan back for re-review
    assert (await call("approve_plan"))["ok"]
    run = await call("run_task", task_id="T1")
    assert not run["ok"] and "Inputs changed since the package was approved" in run["message"] and "AT2 changed" in run["message"]
    assert (await call("approve_input_package", task_id="T1"))["ok"] and (await call("run_task", task_id="T1"))["ok"]
    await call("submit_task_output", task_id="T1", output_ref="T1.json"); await call("review_output", task_id="T1", decision="approve")
    for t in ["T2", "T3", "T4"]:
        await call("approve_input_package", task_id=t); await call("run_task", task_id=t)
        await call("submit_task_output", task_id=t, output_ref=f"{t}.json"); await call("review_output", task_id=t, decision="approve")
    # validation runs for real at the handoff task: break the model first, then fix it
    # (a product without a pattern is allowed since ontology 1.3, so break a rule that still blocks: CFS1 loses its RFS while UIM is in scope)
    for rfs in ("RFS1", "RFS2"):
        await call("review_item", item_id=rfs, decision="reject", rationale="Testing the handoff validation")
    await call("approve_plan") if (await call("get_room"))["room"]["plan"]["status"] != "approved" else None
    room = (await call("get_room"))["room"]
    for t in room["plan"]["tasks"]:
        if t["id"] != "T5" and t["status"] != "done":
            await call("approve_input_package", task_id=t["id"]); await call("run_task", task_id=t["id"])
            await call("submit_task_output", task_id=t["id"], output_ref="x"); await call("review_output", task_id=t["id"], decision="approve")
    await call("approve_input_package", task_id="T5"); await call("run_task", task_id="T5")
    bad = await call("submit_task_output", task_id="T5", output_ref="spec.json")
    t5 = next(t for t in bad["room"]["plan"]["tasks"] if t["id"] == "T5")
    assert t5["status"] == "failed" and bad["room"]["handoff"]["validation"] == "failed" and not bad["room"]["handoff"]["report"]["checks"]["ontology"]["passed"]
    log.append("handoff task failed on purpose: " + "; ".join(bad["room"]["handoff"]["report"]["checks"]["mandatory"]["errors"][:2]))
    for rfs in ("RFS1", "RFS2"):
        await call("review_item", item_id=rfs, decision="approve")
    await call("approve_plan")
    await call("retry_task", task_id="T5")
    await call("approve_input_package", task_id="T5"); await call("run_task", task_id="T5")
    ok = await call("submit_task_output", task_id="T5", output_ref="spec.json")
    assert ok["room"]["handoff"]["validation"] == "passed", ok["room"]["handoff"]["report"]
    await call("review_output", task_id="T5", decision="approve")
    b1 = await call("approve_baseline")
    assert b1["ok"] and b1["room"]["specHistory"][0]["version"] == 1 and pathlib.Path(base, "ns", "specs", "v1.json").exists()

    # ---- rework on a copy of the baseline: discard restores exactly, accept needs re-approval
    assert not (await call("open_rework", reason="", task_ids=["T3"]))["ok"]
    rw = await call("open_rework", reason="Service model misses the CPE model", task_ids=["T3"])
    w = rw["room"]["reworks"][-1]
    assert rw["ok"] and w["tasks"] == ["T3", "T4", "T5"] and pathlib.Path(base, "ns", w["copy"]).exists()
    assert rw["room"]["baseline"]["status"] == "approved"                       # the approved baseline is untouched
    os.environ["SCD_USER"] = "u-arjun"
    assert "A rework is open" in (await call("release_bundle"))["message"]
    os.environ["SCD_USER"] = "u-maya"
    await call("review_item", item_id="RL1", decision="reject", rationale="experiment inside the rework")
    d = await call("close_rework", decision="discard", rationale="Not needed after all")
    assert d["ok"] and next(n for n in d["room"]["nodes"] if n["id"] == "RL1")["status"] == "approved" and d["room"]["baseline"]["status"] == "approved"
    rw = await call("open_rework", reason="Rename the CFS", task_ids=["T5"])
    assert not (await call("close_rework", decision="accept", rationale="done"))["ok"]       # T5 not redone yet
    await call("approve_input_package", task_id="T5"); await call("run_task", task_id="T5")
    await call("submit_task_output", task_id="T5", output_ref="spec2.json"); await call("review_output", task_id="T5", decision="approve")
    acc = await call("close_rework", decision="accept", rationale="Rework verified")
    assert acc["ok"] and acc["room"]["baseline"]["status"] == "needs_rereview"
    assert (await call("approve_baseline"))["room"]["baseline"]["version"] == 2

    # ---- version comparison
    same = await call("compare_versions", kind="spec", a="v1", b="v2")
    assert same["ok"] and not same["diff"]["added"]
    assert not (await call("compare_versions", kind="spec", a="v9", b="draft"))["ok"]

    # ---- workspace import: incremental update, collisions, untouched entities
    wsroot = make_workspace(base / "ds")
    inv = WS.read_workspace(wsroot)
    assert inv["counts"]["projects"] == 3 and inv["counts"]["byClass"] == {"cfs": 2, "fulfillment_pattern": 1, "fulfillment_step": 1, "product_spec": 2, "system": 1}
    assert not inv["problems"] and next(e for e in inv["entities"] if e["name"] == "BroadbandPS")["domain"] == "Broadband"
    imp = await call("import_workspace", path=str(wsroot))
    assert imp["ok"] and imp["room"]["workspace"]["fingerprint"] == inv["fingerprint"] and imp["room"]["baseline"]["status"] == "approved"
    src = next(s for s in imp["room"]["sources"] if s["id"] == imp["sourceId"])
    assert any(sec["loc"].endswith("BroadbandPS.cmnProduct") for sec in src["sections"])
    cm = await call("check_model")
    inc = cm["validationReport"]["checks"]["incremental"]
    assert inc["applies"] and not inc["passed"] and "OrderIntake" in inc["errors"][0]                  # name collision with an existing CFS
    spec = M.build_spec(imp["room"])[0]
    rows = {x["name"]: x for x in spec["x-scd"]["incremental"]["rows"]}
    assert rows["BusinessConnectivityPS"]["change"] == "changed" and rows["BusinessConnectivityPS"]["fields"] == ["displayName", "domain"]
    assert rows["ConnectivityCFS"]["change"] == "new" and {"BroadbandPS", "BroadbandCFS"} <= {u["name"] for u in spec["x-scd"]["incremental"]["untouched"]}
    assert spec["x-scd"]["initiative"]["workspaceMode"] == "incremental"
    broken = WS.read_workspace(make_workspace(base / "broken", broken=True))
    probs = " ".join(broken["problems"])
    assert "must be flat" in probs and "builder order" in probs and "missing .studio" in probs
    log.append(f"workspace problems found: {len(broken['problems'])}")

    # ---- local document parsing with anchors
    W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    docx = ooxml(base / "req.docx", {"word/document.xml": f'<w:document {W}><w:body>'
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Router ownership</w:t></w:r></w:p>'
        '<w:p><w:r><w:t>Customer-managed routers skip configuration.</w:t></w:r></w:p>'
        '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Bandwidth</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Number</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>'})
    out = docparse.parse(docx)
    assert out["sections"] == [{"loc": "§1 Router ownership", "text": "Customer-managed routers skip configuration.\nBandwidth | Number"}]
    V = "http://schemas.microsoft.com/office/visio/2012/main"; RNS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    vsdx = ooxml(base / "flow.vsdx", {"visio/pages/pages.xml": f'<Pages xmlns="{V}" xmlns:r="{RNS}"><Page NameU="Flow"><Rel r:id="rId1"/></Page></Pages>',
        "visio/pages/_rels/pages.xml.rels": '<Relationships><Relationship Id="rId1" Target="page1.xml"/></Relationships>',
        "visio/pages/page1.xml": f'<PageContents xmlns="{V}"><Shapes><Shape ID="1"><Text>Provision</Text></Shape><Shape ID="2"><Text>Activate</Text></Shape><Shape ID="3"><Text>then</Text></Shape></Shapes>'
                                 '<Connects><Connect FromSheet="3" FromCell="BeginX" ToSheet="1"/><Connect FromSheet="3" FromCell="EndX" ToSheet="2"/></Connects></PageContents>'})
    out = docparse.parse(vsdx)
    assert out["links"] == [{"from": "Provision", "to": "Activate", "label": "then", "loc": "Flow · connector 3"}]
    import base64
    up = await call("upload_source", filename="req.docx", content_base64=base64.b64encode(docx.read_bytes()).decode())
    ex = await call("extract_sections", source_id=up["sourceId"])
    assert ex["ok"] and ex["parsed"]["sections"] == 1 and next(s for s in ex["room"]["sources"] if s["id"] == up["sourceId"])["status"] == "extracted"
    return log


def test_model_tools():
    asyncio.run(run())


if __name__ == "__main__":
    for line in asyncio.run(run()):
        print(line)
    print("PASS")
