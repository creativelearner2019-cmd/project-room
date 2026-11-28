"""Deterministic rules for the project room. Authoritative: the screens only preview them.

Mirrors web/src/rules.ts. Keep both in step (tests/test_server.py checks the shared behaviour).
"""
from __future__ import annotations

from . import model as M

CLOSED = {"resolved", "accepted_risk", "not_applicable", "rejected", "deferred"}
SETTLED = {"approved", "approved_conditions", "rejected", "not_applicable"}
REQ_TYPES = {"requirement", "decision", "assumption"}
MODEL_TYPES = set(M.CLASSES) - REQ_TYPES  # from the SCD ontology
NEEDS_RATIONALE = {"reject", "approve_conditions", "not_applicable", "rework", "accepted_risk", "deferred"}
VIEW_TYPES = {"table", "chart", "graph", "matrix", "flow", "compare"}
VIEW_STATUSES = {"approved", "approved_conditions", "proposed", "inferred", "conflict", "incomplete", "impacted", "rejected", "not_applicable", "rework"}


def normalize(r: dict) -> dict:
    """Rooms written before multiple interpretations hold one `interpretation`; convert it."""
    if "interpretations" not in r:
        one = r.pop("interpretation", None)
        r["interpretations"] = [one] if one and one.get("steps") else []
    for it in r["interpretations"]:
        it.setdefault("version", 1); it.setdefault("history", [])
        it["corrections"] = [c if isinstance(c, dict) else {"t": "", "actor": "", "text": c, "version": 1} for c in it.get("corrections", [])]
        prev = None
        for i, st in enumerate(it["steps"]):
            st.setdefault("id", f"s{i + 1}")
            if "deps" not in st:
                st["deps"] = [prev] if prev else []
            prev = st["id"]
    M.normalize_edges(r)
    r.setdefault("specHistory", []); r.setdefault("reworks", [])
    for n in r["nodes"]:
        n.setdefault("props", {})
    return r


def interps_confirmed(r: dict) -> bool:
    return bool(r["interpretations"]) and all(x["status"] == "confirmed" for x in r["interpretations"])


def has(r: dict, role: str) -> bool:
    return role in r["user"]["roles"]


def open_findings(r: dict, stage: str | None = None) -> list[dict]:
    return [f for f in r["findings"] if f["status"] not in CLOSED and (stage is None or f["blocks"] == "plan" or (stage == "handoff" and f["blocks"] == "handoff"))]


def unsettled(r: dict, types: set[str]) -> list[dict]:
    return [n for n in r["nodes"] if n["type"] in types and n["status"] not in SETTLED]


def task_state(r: dict, t: dict) -> tuple[str, str]:
    if t["status"] == "done":
        return "done", "Output approved."
    if t["status"] == "output_review":
        return "output_review", "Output waits for human review before downstream use."
    if t["status"] == "running":
        return "running", "The assistant is executing this task."
    if t["status"] == "failed":
        return "failed", "Run failed; the failure is recorded as evidence."
    if r["plan"]["status"] != "approved":
        return "waiting_plan", "The plan version is not approved yet."
    tasks = {x["id"]: x for x in r["plan"]["tasks"]}
    deps = [d for d in t["deps"] if tasks.get(d, {}).get("status") != "done"]
    if deps:
        return "waiting", f"Waiting for {', '.join(deps)} to finish and be approved."
    findings = {f["id"]: f for f in r["findings"]}
    blockers = [b for b in t["blockers"] if b in findings and findings[b]["status"] not in CLOSED]
    if blockers:
        return "blocked", f"Blocked by open finding {', '.join(blockers)}."
    if t["package"] != "approved":
        return "needs_package", "Input package needs approval before it can run."
    drift = M.manifest_drift(r, t)
    if drift:
        return "needs_package", "Inputs changed since the package was approved (" + "; ".join(drift[:4]) + "). Approve a new package."
    return "ready", "Predecessors, blockers and approvals are complete."


def plan_gate(r: dict) -> list[str]:
    why = []
    if not has(r, "approver"):
        why.append("You need the approver role.")
    blocking = [f for f in open_findings(r, "plan") if f["blocks"] == "plan"]
    if blocking:
        why.append(f"{len(blocking)} plan-blocking finding(s) open ({', '.join(f['id'] for f in blocking)}).")
    if not interps_confirmed(r):
        why.append("Not every interpretation is confirmed.")
    if r["plan"]["status"] == "approved":
        why.append("Plan is already approved.")
    return why


def interpretation_gate(r: dict) -> list[str]:
    why = []
    flow_ids = {n["id"] for n in r["nodes"] if n["type"] in ("fulfillment_step", "fulfillment_pattern")}
    flow = [f for f in r["findings"] if flow_ids & set(f["affects"]) and f["status"] not in CLOSED]
    if flow:
        why.append(f"{len(flow)} question(s) about the flow still open ({', '.join(f['id'] for f in flow)}).")
    if not has(r, "reviewer"):
        why.append("You need the reviewer role.")
    return why


def baseline_gate(r: dict) -> list[str]:
    why = []
    if not has(r, "approver"):
        why.append("You need the approver role.")
    if open_findings(r, "handoff"):
        why.append(f"{len(open_findings(r, 'handoff'))} finding(s) still open.")
    if unsettled(r, REQ_TYPES | MODEL_TYPES):
        why.append(f"{len(unsettled(r, REQ_TYPES | MODEL_TYPES))} requirement or design item(s) not reviewed yet.")
    if r["plan"]["status"] != "approved":
        why.append("Execution plan not approved.")
    if any(t["status"] != "done" for t in r["plan"]["tasks"]):
        why.append("Some task outputs are not approved.")
    if r["handoff"]["validation"] != "passed":
        why.append("spec.json validation has not passed.")
    blocking = [v for v in M.check_model(r, settled=True) if v["severity"] == "blocking"]
    if blocking:
        why.append(f"{len(blocking)} ontology rule(s) fail on approved content ({blocking[0]['message']}).")
    if any(w.get("status") == "open" for w in r.get("reworks", [])):
        why.append("A rework is open; accept or discard it first.")
    if r["baseline"]["status"] == "approved":
        why.append("Baseline already approved.")
    return why


def release_gate(r: dict) -> list[str]:
    why = []
    if not has(r, "release_authority"):
        why.append("You need the release-authority role.")
    if r["baseline"]["status"] != "approved":
        why.append("Baseline is not approved.")
    if r["handoff"]["validation"] != "passed":
        why.append("Validation has not passed.")
    if r["baseline"].get("approvedBy") and r["baseline"]["approvedBy"] == r["user"]["name"]:
        why.append("Separation of duties: the baseline approver cannot release.")
    if r["handoff"]["released"]:
        why.append("Bundle already released.")
    if any(w.get("status") == "open" for w in r.get("reworks", [])):
        why.append("A rework is open.")
    return why


def room_status(r: dict) -> str:
    if r["handoff"]["released"]:
        return "completed"
    if not r["sources"]:
        return "capturing"
    if not r["nodes"]:
        return "agent_reviewing"
    prog = r.get("progress") or {}
    if prog.get("status") == "running" and prog.get("kind") in ("validating", "extracting", "planning"):
        return "agent_planning" if prog["kind"] == "planning" else "agent_reviewing"
    if r["plan"]["status"] == "approved" or (r["plan"].get("run") or {}).get("status") == "running":
        return "executing" if any(t["status"] != "done" for t in r["plan"]["tasks"]) else "awaiting_baseline"
    if [f for f in r["findings"] if f["blocks"] == "plan" and f["status"] not in CLOSED]:
        return "needs_review"
    if not r["interpretations"]:
        return "agent_reviewing"
    if not interps_confirmed(r):
        return "confirm_interpretation"
    if not r["plan"]["tasks"]:
        return "agent_planning"
    return "awaiting_approval"


def build_spec(r: dict) -> tuple[dict, list[dict]]:
    """spec.json in the cartridge generator's format (see model.build_spec)."""
    return M.build_spec(r)


def validate_view(v) -> list[str]:
    if not isinstance(v, dict):
        return ["The view must be a JSON object."]
    errs = [f'Field "{k}" is not allowed in a view spec.' for k in v if k not in {"type", "title", "filter", "groupBy", "columns", "compare", "pattern"}]
    if v.get("type") not in VIEW_TYPES:
        errs.append("type must be one of table, chart, graph, matrix, flow, compare.")
    if v.get("type") == "compare":
        c = v.get("compare")
        if not isinstance(c, dict) or c.get("kind") not in ("spec", "source") or not isinstance(c.get("a"), str) or not isinstance(c.get("b"), str):
            errs.append('compare needs {"kind": "spec" or "source", "a": ..., "b": ...}: spec versions like "v1" or "draft", or source ids.')
    elif "compare" in v:
        errs.append("compare is only for type compare.")
    if "pattern" in v and (v.get("type") != "flow" or not isinstance(v["pattern"], str)):
        errs.append("pattern is only for type flow and must be an item id.")
    if not isinstance(v.get("title"), str) or not v["title"].strip() or len(v["title"]) > 80:
        errs.append("title must be text up to 80 characters.")
    flt = v.get("filter")
    if flt is not None:
        if not isinstance(flt, dict):
            errs.append("filter must be an object.")
        else:
            errs += [f"filter.{k} is not allowed." for k in flt if k not in {"types", "statuses"}]
            errs += [f'Unknown item type "{t}".' for t in flt.get("types", []) if t not in REQ_TYPES | MODEL_TYPES | {"gap"}]
            errs += [f'Unknown status "{s}".' for s in flt.get("statuses", []) if s not in VIEW_STATUSES]
    if "groupBy" in v and v["groupBy"] not in ("type", "status"):
        errs.append("groupBy must be type or status.")
    if "columns" in v and v["columns"] != "status":
        errs.append("columns must be status.")
    return errs
