"""Write the room, roles, audit-entry, manifest and view-spec JSON Schemas (2020-12) next to the spec schema.

The schemas are the contracts; this script only keeps their enumerations in step with the ontology and the rules
(item types, statuses, roles). Run it after changing either, then tools/gen_contracts.py for the generated code.
tests/test_contracts.py fails if a schema here is out of date.
"""
from __future__ import annotations

import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "plugin" / "server"))
from scd_studio import model as M, roles as RO, rules as R  # noqa: E402

OUT = ROOT / "plugin" / "server" / "scd_studio" / "schemas"
BASE = "https://scd-studio.invalid/schemas/"
D2020 = "https://json-schema.org/draft/2020-12/schema"
ITEM_TYPES = sorted(M.CLASSES)
NODE_ST = ["proposed", "inferred", "approved", "approved_conditions", "rejected", "not_applicable", "rework", "conflict", "incomplete", "impacted"]
EDGE_ST = ["proposed", "inferred", "incomplete", "approved", "rejected", "conflict"]
FINDING_ST = ["open", "resolved", "accepted_risk", "deferred", "not_applicable", "rejected"]
ROOM_ST = ["capturing", "agent_reviewing", "needs_review", "confirm_interpretation", "agent_planning", "awaiting_approval", "executing", "awaiting_baseline", "completed"]
S = {"type": "string"}; N = {"type": "integer", "minimum": 0}; B = {"type": "boolean"}
SN = {"type": ["string", "null"]}
arr = lambda x: {"type": "array", "items": x}  # noqa: E731
STRS = arr(S)


def obj(props: dict, required: list | None = None, closed: bool = False, **kw) -> dict:
    o = {"type": "object", "properties": props, **({"required": required} if required else {}), **kw}
    if closed:
        o["additionalProperties"] = False
    return o


def doc(name: str, title: str, desc: str, body: dict, defs: dict | None = None) -> dict:
    return {"$schema": D2020, "$id": BASE + name, "title": title, "description": desc, **body, **({"$defs": defs} if defs else {})}


audit = doc("audit-entry.schema.json", "Audit entry", "One line of audit.jsonl: an append-only, hash-chained record of a change in a project room. "
            "hash is the first 16 hex digits of sha256 over the entry without hash (keys sorted); prev is the previous entry's hash or genesis. "
            "Entries carried over from before the hash chain (the demo seed) have hash genesis and no prev.",
            obj({"id": {"type": "string", "pattern": "^AU-\\d+$"}, "t": S, "actor": S, "role": S, "action": S, "target": S, "from": S, "to": S,
                 "rationale": SN, "prev": {"type": "string", "pattern": "^(genesis|[0-9a-f]{16})$"}, "hash": {"type": "string", "pattern": "^([0-9a-f]{16}|genesis)$"}},
                ["id", "t", "actor", "role", "action", "target", "from", "to", "rationale", "hash"], closed=True,
                **{"if": {"properties": {"hash": {"const": "genesis"}}}, "else": {"required": ["prev"]}}))

person = obj({"id": {"type": "string", "minLength": 1}, "name": {"type": "string", "minLength": 1}, "logins": STRS,
              "roles": arr({"enum": RO.ROLES})}, ["id", "name", "roles"])
roles = doc("roles.schema.json", "People and roles (roles.json)", "The approved people of a project room, their logins and roles. "
            "digest is sha256 over the canonical people list and version; every approved version is recorded in the audit log.",
            obj({"format": {"const": "scd-roles/1.0"}, "version": {"type": "integer", "minimum": 1}, "approvedBy": S, "approvedAt": S,
                 "people": arr({"$ref": "#/$defs/person"}), "digest": {"type": "string", "pattern": "^sha256:[0-9a-f]{24}$"}},
                ["format", "version", "approvedBy", "approvedAt", "people", "digest"], closed=True),
            {"person": {**person, "additionalProperties": False, "required": ["id", "name", "logins", "roles"]}})

inputs = obj({"items": arr(obj({"id": S, "status": {"enum": ["approved", "approved_conditions"]}, "sha": {"type": "string", "pattern": "^[0-9a-f]{12}$"}}, ["id", "status", "sha"], closed=True)),
              "links": STRS, "upstreamOutputs": arr(obj({"task": S, "output": SN}, ["task", "output"], closed=True)), "sourceRefs": STRS},
             ["items", "links", "upstreamOutputs", "sourceRefs"], closed=True)
manifest = doc("manifest.schema.json", "Input-package manifest", "Written once when a task's input package is approved (manifests/<id>.json and the task's manifest). "
               "digest is sha256 over inputs; a later change to the inputs is detected by recomputing it.",
               obj({"id": {"type": "string", "pattern": "^MF-"}, "task": S, "planVersion": N, "capability": S, "approvedBy": S, "approvedAt": S,
                    "digest": {"type": "string", "pattern": "^sha256:[0-9a-f]{16}$"}, "inputs": {"$ref": "#/$defs/inputs"}},
                   ["id", "task", "planVersion", "capability", "approvedBy", "approvedAt", "digest", "inputs"], closed=True), {"inputs": inputs})

# The view spec carries the screens' wording for each rule (x-message, in the order the rules are checked: x-order),
# so jsonschema and Ajv report exactly what the rules always said.
vt = sorted(R.VIEW_TYPES, key=["table", "chart", "graph", "matrix", "flow", "compare"].index)
view = doc("view.schema.json", "Exploration view spec", "A read-only view the assistant proposes and the screens draw from the room's own data. Never HTML or code.",
           {"type": "object", "x-message": "The view must be a JSON object.", "x-order": 0,
            "properties": {
                "type": {"enum": vt, "x-message": "type must be one of table, chart, graph, matrix, flow, compare.", "x-order": 2},
                "title": {"type": "string", "minLength": 1, "maxLength": 80, "pattern": "\\S", "x-message": "title must be text up to 80 characters.", "x-order": 5},
                "filter": {"type": "object", "x-message": "filter must be an object.", "x-order": 6,
                           "properties": {"types": {"type": "array", "items": {"enum": sorted(set(ITEM_TYPES) | {"gap"}), "x-message": "Unknown item type \"{value}\".", "x-order": 8}},
                                          "statuses": {"type": "array", "items": {"enum": sorted(R.VIEW_STATUSES), "x-message": "Unknown status \"{value}\".", "x-order": 9}}},
                           "additionalProperties": {"not": {}, "x-message": "filter.{key} is not allowed.", "x-order": 7}},
                "groupBy": {"enum": ["type", "status"], "x-message": "groupBy must be type or status.", "x-order": 10},
                "columns": {"const": "status", "x-message": "columns must be status.", "x-order": 11},
                "compare": {"$ref": "#/$defs/compare"},
                "pattern": {"type": "string", "x-message": "pattern is only for type flow and must be an item id.", "x-order": 4}},
            "required": ["type", "title"],
            "x-required": {"type": "type must be one of table, chart, graph, matrix, flow, compare.", "title": "title must be text up to 80 characters."},
            "additionalProperties": {"not": {}, "x-message": "Field \"{key}\" is not allowed in a view spec.", "x-order": 1},
            "allOf": [
                {"if": {"properties": {"type": {"const": "compare"}}, "required": ["type"]},
                 "then": {"required": ["compare"], "x-required": {"compare": "compare needs {\"kind\": \"spec\" or \"source\", \"a\": ..., \"b\": ...}: spec versions like \"v1\" or \"draft\", or source ids."}},
                 "else": {"properties": {"compare": {"not": {}, "x-message": "compare is only for type compare.", "x-order": 3}}}},
                {"if": {"required": ["pattern"]}, "then": {"properties": {"type": {"const": "flow", "x-message": "pattern is only for type flow and must be an item id.", "x-order": 4}}}}]},
           {"compare": {"type": "object", "required": ["kind", "a", "b"], "x-message": "compare needs {\"kind\": \"spec\" or \"source\", \"a\": ..., \"b\": ...}: spec versions like \"v1\" or \"draft\", or source ids.", "x-order": 3,
                        "x-required": {k: "compare needs {\"kind\": \"spec\" or \"source\", \"a\": ..., \"b\": ...}: spec versions like \"v1\" or \"draft\", or source ids." for k in ("kind", "a", "b")},
                        "properties": {"kind": {"enum": ["spec", "source"], "x-message": "compare needs {\"kind\": \"spec\" or \"source\", \"a\": ..., \"b\": ...}: spec versions like \"v1\" or \"draft\", or source ids.", "x-order": 3},
                                       "a": {"type": "string", "x-message": "compare needs {\"kind\": \"spec\" or \"source\", \"a\": ..., \"b\": ...}: spec versions like \"v1\" or \"draft\", or source ids.", "x-order": 3},
                                       "b": {"type": "string", "x-message": "compare needs {\"kind\": \"spec\" or \"source\", \"a\": ..., \"b\": ...}: spec versions like \"v1\" or \"draft\", or source ids.", "x-order": 3}}}})

sev = {"enum": ["high", "medium", "low"]}
room_defs = {
    "section": obj({"loc": S, "text": S}, ["loc", "text"]),
    "source": obj({"id": {"type": "string", "pattern": "^S\\d+$"}, "title": S, "type": S, "origin": S, "version": {"type": "string", "pattern": "^r\\d+$"}, "received": S, "checksum": S,
                   "classification": S, "status": {"enum": ["registered", "extracted", "reviewed", "superseded", "withdrawn"]}, "sections": arr({"$ref": "#/$defs/section"}),
                   "path": S, "bytes": N, "supersedes": S}, ["id", "title", "type", "version", "checksum", "status", "sections"]),
    "node": obj({"id": S, "type": {"enum": ITEM_TYPES}, "label": S, "status": {"enum": NODE_ST}, "ev": STRS, "rationale": S, "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                 "props": {"type": "object"}, "stage": S, "conditions": S}, ["id", "type", "label", "status", "ev"]),
    "edge": obj({"from": S, "to": S, "type": S, "rel": SN, "qualifier": S, "status": {"enum": EDGE_ST}}, ["from", "to", "type", "status"]),
    "finding": obj({"id": S, "title": S, "category": S, "severity": sev, "explanation": S, "owner": S, "due": S, "blocks": {"enum": ["plan", "handoff"]}, "status": {"enum": FINDING_ST},
                    "ev": STRS, "question": S, "sample": S, "affects": STRS, "answer": S, "rationale": S}, ["id", "title", "category", "severity", "explanation", "owner", "due", "blocks", "status", "ev", "question", "sample", "affects"]),
    "step": obj({"id": S, "label": S, "sub": S, "state": {"enum": ["ok", "warn", "accent"]}, "deps": STRS}, ["id", "label", "sub", "state", "deps"]),
    "field": obj({"key": S, "value": S, "state": {"enum": ["ok", "warn"]}}, ["key", "value", "state"]),
    "interpretation": obj({"id": S, "source": S, "status": {"enum": ["awaiting_confirmation", "revision_requested", "confirmed"]}, "agent": S, "version": {"type": "integer", "minimum": 1},
                           "headline": S, "subline": S, "steps": arr({"$ref": "#/$defs/step"}), "fields": arr({"$ref": "#/$defs/field"}), "context": S,
                           "corrections": arr(obj({"t": S, "actor": S, "text": S, "version": N}, ["text"])), "history": arr({"type": "object"}), "revisionNote": S},
                          ["id", "source", "status", "agent", "version", "headline", "subline", "steps", "fields", "context", "corrections", "history"]),
    "task": obj({"id": S, "title": S, "agent": S, "capability": S, "deps": STRS, "blockers": STRS, "package": {"enum": ["pending", "approved"]},
                 "status": {"enum": ["not_started", "running", "output_review", "done", "failed"]}, "detail": S, "output": SN, "manifest": {"$ref": "manifest.schema.json"}},
                ["id", "title", "capability", "deps", "blockers", "package", "status"]),
    "run": obj({"mode": {"enum": ["full_auto", "step"]}, "status": {"enum": ["running", "stopped", "completed"]}, "startedBy": S, "startedAt": S, "finishedAt": S, "stoppedAt": S,
                "reason": S, "packages": STRS}, ["mode", "status", "startedBy", "startedAt", "packages"]),
    "plan": obj({"version": N, "status": {"enum": ["draft", "approved", "needs_rereview"]}, "approvedBy": SN, "approvedAt": SN, "goal": S, "tasks": arr({"$ref": "#/$defs/task"}),
                 "run": {"$ref": "#/$defs/run"}, "changeRequests": arr(obj({"t": S, "actor": S, "text": S}, ["text"]))}, ["version", "status", "tasks"]),
    # a saved view: a view spec (checked against view.schema.json by save_view) plus who saved it
    "view": obj({"id": {"type": "string", "pattern": "^V\\d+$"}, "savedBy": S, "type": {"enum": vt}, "title": S, "filter": {"type": "object"}, "groupBy": S, "columns": S,
                 "pattern": S, "compare": {"type": "object"}}, ["id", "savedBy", "type", "title"]),
    "progress": obj({"kind": {"enum": ["validating", "extracting", "planning", "executing", "interpreting"]}, "label": S, "done": N, "total": N, "detail": S,
                     "status": {"enum": ["running", "done", "failed", "paused"]}, "steps": arr(obj({"label": S, "state": {"enum": ["done", "active", "pending", "failed"]}, "detail": S}, ["label", "state"])),
                     "started": S, "updated": S}, ["kind", "label", "done", "total", "status", "steps", "started", "updated"]),
    "rework": obj({"id": S, "status": {"enum": ["open", "accepted", "discarded"]}, "reason": S, "tasks": STRS, "openedBy": S, "openedAt": S, "baselineVersion": N, "copy": S,
                   "copySha": S, "closedBy": S, "closedAt": S, "rationale": S}, ["id", "status", "reason", "tasks"]),
    "person": person,
    # the acting person, filled in by the server for each request (a guest has no roles)
    "user": obj({"id": S, "name": S, "logins": STRS, "roles": arr({"enum": RO.ROLES}), "initials": S}, ["name", "roles"]),
}
room = doc("room.schema.json", "Project room (room.json)", "The state of one project room. The server writes it after every accepted change; the screens read it. "
           "Proposals stay proposed or inferred until a person decides; approvals, baseline and release are recorded here and in audit.jsonl.",
           obj({"schemaVersion": {"const": "0.1.0"},
                "room": obj({"id": S, "name": S, "owner": S, "status": {"enum": ROOM_ST}, "updated": S, "scope": STRS, "purpose": S, "description": S,
                             "lifecycle": {"enum": ["Draft", "Active", "On hold", "Closed"]}, "participants": STRS, "jiraRefs": STRS, "release": S, "workspaceBaseline": S}, ["id", "name", "owner", "status", "updated", "scope", "purpose"]),
                "user": {"$ref": "#/$defs/user"}, "people": arr({"$ref": "#/$defs/person"}),
                "portfolio": arr(obj({"id": S, "name": S, "status": S, "updated": S, "folder": S, "documents": N}, ["id", "name", "status", "updated"])),
                "sources": arr({"$ref": "#/$defs/source"}), "nodes": arr({"$ref": "#/$defs/node"}), "edges": arr({"$ref": "#/$defs/edge"}), "findings": arr({"$ref": "#/$defs/finding"}),
                "interpretations": arr({"$ref": "#/$defs/interpretation"}), "plan": {"$ref": "#/$defs/plan"},
                "baseline": obj({"status": {"enum": ["not_approved", "approved", "needs_rereview"]}, "version": {"type": ["integer", "null"]}, "approvedBy": SN, "approvedAt": SN}, ["status"]),
                "handoff": obj({"status": {"enum": ["draft", "released"]}, "bundleId": SN, "checksum": SN, "validation": {"enum": ["not_run", "passed", "failed"]}, "released": B,
                                "releasedBy": S, "releasedAt": S, "report": {"type": "object"}}, ["status", "validation", "released"]),
                "artifacts": arr(obj({"name": S, "status": S, "summary": S}, ["name", "status"])), "activity": arr(obj({"t": S, "text": S}, ["t", "text"])),
                "audit": arr({"$ref": "audit-entry.schema.json"}), "views": arr({"$ref": "#/$defs/view"}),
                "specHistory": arr(obj({"version": {"type": "integer", "minimum": 1}, "approvedBy": S, "approvedAt": S, "fingerprint": S, "spec": {"$ref": "https://telecom-design-studio.dev/schemas/studio-model-spec.v2.schema.json"}},
                                       ["version", "approvedBy", "approvedAt", "fingerprint", "spec"])),
                "reworks": arr({"$ref": "#/$defs/rework"}), "progress": {"oneOf": [{"type": "null"}, {"$ref": "#/$defs/progress"}]},
                "manifestLog": arr(obj({"id": S, "task": S, "digest": S, "at": S}, ["id", "task", "digest"])),
                "report": obj({"version": {"type": "integer", "minimum": 1}, "generatedAt": S, "by": S}, ["version"]),
                "roles": {"oneOf": [{"type": "null"}, obj({"version": {"type": ["integer", "null"]}, "approvedBy": SN, "approvedAt": SN, "digest": SN})]},
                "rolesProblem": SN, "workspace": {"type": "object"}},
               ["schemaVersion", "room", "user", "people", "portfolio", "sources", "nodes", "edges", "findings", "interpretations", "plan", "baseline", "handoff", "artifacts", "activity", "audit", "views"]), room_defs)


def main() -> None:
    check = "--check" in sys.argv
    stale = []
    for name, s in [("audit-entry", audit), ("roles", roles), ("manifest", manifest), ("view", view), ("room", room)]:
        f = OUT / f"{name}.schema.json"; text = json.dumps(s, indent=2, ensure_ascii=False) + "\n"
        if check:
            if not f.exists() or f.read_text() != text:
                stale.append(f.name)
        else:
            f.write_text(text)
    if check and stale:
        sys.exit(f"out of date: {', '.join(stale)} (run tools/write_schemas.py)")
    print("schemas up to date" if check else f"wrote 5 schemas to {OUT}")


if __name__ == "__main__":
    main()
