"""Project room store: one folder per room, JSON state plus an append-only, hash-chained audit log.

Every change goes through Room.apply(tool, args), which checks the rules first and never
writes when a check fails.
"""
from __future__ import annotations

import datetime as dt
import getpass
import hashlib
import json
import os
import pathlib
import tempfile

import networkx as nx

from . import docparse
from . import gitsync as G
from . import model as M
from . import workspace as WS
from . import roles as RO
from . import rules as R
from . import validation as VAL
from .contracts import AuditEntry, Manifest, ViewSpec

ITEM_LABEL = {"approved": "approved", "approved_conditions": "approved with conditions", "rejected": "rejected", "rework": "returned for rework", "not_applicable": "not applicable"}
FIELD_FOR = {"FD-2": "Activation prerequisite", "FD-3": "Router ownership", "FD-4": "Exception handling"}


def _now() -> str:
    return dt.datetime.now().replace(microsecond=0).isoformat()


SUPPORTED = {".md": "Markdown", ".txt": "Text", ".html": "HTML", ".pdf": "PDF", ".docx": "Word", ".xlsx": "Excel", ".csv": "CSV",
             ".pptx": "PowerPoint", ".drawio": "draw.io", ".vsdx": "Visio", ".png": "Image", ".jpg": "Image", ".jpeg": "Image",
             ".json": "Structured spec", ".yaml": "Structured spec", ".yml": "Structured spec", ".xml": "Structured spec", ".svg": "draw.io / SVG"}
QUARANTINE = {".docm", ".xlsm", ".pptm", ".exe", ".dll", ".bat", ".cmd", ".ps1", ".sh", ".js", ".vbs"}
CONVERT = {".doc": ".docx", ".xls": ".xlsx", ".ppt": ".pptx", ".vsd": ".vsdx"}
MAX_BYTES = 50 * 1024 * 1024
ZIP_BASED = {".docx", ".xlsx", ".pptx", ".vsdx"}
TEXT_BASED = {".md", ".txt", ".html", ".csv", ".json", ".yaml", ".yml", ".xml", ".svg", ".drawio"}


def sniff(ext: str, head: bytes) -> str | None:
    """Check the file really is what its extension says. Returns a reason when it is not."""
    if ext == ".pdf" and not head.startswith(b"%PDF"):
        return "does not look like a PDF"
    if ext in ZIP_BASED and not head.startswith(b"PK\x03\x04"):
        return f"does not look like a {ext} file"
    if ext == ".png" and not head.startswith(b"\x89PNG"):
        return "does not look like a PNG image"
    if ext in (".jpg", ".jpeg") and not head.startswith(b"\xff\xd8"):
        return "does not look like a JPEG image"
    if ext in TEXT_BASED:
        if b"\x00" in head:
            return "contains binary data, not text"
        if head.startswith((b"MZ", b"\x7fELF", b"PK\x03\x04")):
            return "is an executable or archive, not text"
    return None
ITEM_TYPES = R.REQ_TYPES | R.MODEL_TYPES
UPLOAD_MAX_BYTES = 20 * 1024 * 1024
CATALOG = json.loads((pathlib.Path(__file__).parent / "catalog.json").read_text(encoding="utf-8"))["capabilities"]


def who(user: str | None) -> str:
    """The acting identity: SCD_USER if the host sets it, otherwise the OS login the host runs under."""
    return user or os.environ.get("SCD_USER") or getpass.getuser()


def display_name(login: str | None = None) -> str:
    """The name a new room gives the local person, shown in the room and on their git commits: SCD_USER_NAME if
    set (the extension's "Your name" setting), otherwise the full name of the computer account the server runs
    under, otherwise the login itself."""
    login = login or who(None)
    v = (os.environ.get("SCD_USER_NAME") or "").strip()
    if v and not v.startswith("${"):  # an optional setting left empty can arrive as the literal "${user_config.user_name}"
        return v
    if login == getpass.getuser():
        full = _os_full_name()
        if full:
            return full
    return login


def _os_full_name() -> str:
    try:
        if os.name == "nt":
            import ctypes
            n = ctypes.c_ulong(0)
            ctypes.windll.secur32.GetUserNameExW(3, None, ctypes.byref(n))  # 3 = NameDisplay
            buf = ctypes.create_unicode_buffer(n.value or 256)
            if ctypes.windll.secur32.GetUserNameExW(3, buf, ctypes.byref(n)):
                return buf.value.strip()
            return ""
        import pwd
        return pwd.getpwuid(os.getuid()).pw_gecos.split(",")[0].strip()  # macOS and Linux account full name
    except Exception:  # no full name available: the caller falls back to the login
        return ""


class Room:
    def __init__(self, folder: pathlib.Path, user: str | None = None):
        self.folder = folder
        self.path = folder / "room.json"
        self.audit_path = folder / "audit.jsonl"
        self.r = json.loads(self.path.read_text(encoding="utf-8"))
        VAL.warn_if_invalid("room", self.r, str(self.path))  # room.schema.json; a mismatch is reported on stderr, not fatal
        R.normalize(self.r)
        self._merge_audit()
        self._load_roles()
        ident = who(user)
        person = next((p for p in self.r["people"] if p["id"] == ident or ident in p.get("logins", [])), None)
        if person is None:  # unknown people can look but not decide
            person = {"id": f"guest-{ident}", "name": ident, "roles": []}
        self.r["user"] = {**person, "initials": "".join(w[0] for w in person["name"].split())[:2].upper()}
        R.normalize(self.r)
        self.r["room"]["status"] = R.room_status(self.r)

    def _merge_audit(self) -> None:
        """audit.jsonl is append-only and merged as a union in git, so entries can arrive from a teammate's
        branch; add any the room state does not have yet."""
        if not self.audit_path.exists():
            return
        have = {e.get("hash") for e in self.r["audit"]}
        for line in self.audit_path.read_text(encoding="utf-8").splitlines():
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                continue
            if e.get("hash") not in have:
                self.r["audit"].append(e); have.add(e.get("hash"))

    def _load_roles(self) -> None:
        doc, problem = RO.load(self.folder)
        self.r["rolesProblem"] = problem
        if doc is None and problem is None:  # first load: adopt the room's people list as roles.json v1
            self.r["user"] = {"name": "scd-studio", "roles": []}
            doc = RO.write(self.folder, self.r["people"], 1, "adopted from room.json")
            self._audit("roles", "people", "none", doc["digest"], f"{len(doc['people'])} people; adopted from the room's people list")
            self._save()
            doc, problem = RO.load(self.folder)
        if problem:
            self.r["people"] = [{**p, "roles": []} for p in (doc or {}).get("people", self.r["people"])]
        else:
            self.r["people"] = doc["people"]
        self.r["roles"] = {k: doc.get(k) for k in ("version", "approvedBy", "approvedAt", "digest")} if doc else None

    # ---- persistence -------------------------------------------------
    def _save(self) -> None:
        self.r["room"]["status"] = R.room_status(self.r)
        self.r["room"]["updated"] = _now()
        fd, tmp = tempfile.mkstemp(dir=self.folder, suffix=".tmp")
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            json.dump(self.r, f, indent=2)
        os.replace(tmp, self.path)

    def _audit(self, action: str, target: str, frm: str, to: str, rationale: str | None = None) -> None:
        prev = self.r["audit"][-1]["hash"] if self.r["audit"] else "genesis"
        e = {"id": f"AU-{len(self.r['audit']) + 1}", "t": _now(), "actor": self.r["user"]["name"], "role": "+".join(self.r["user"]["roles"]),
             "action": action, "target": target, "from": frm, "to": to, "rationale": rationale, "prev": prev}
        e["hash"] = hashlib.sha256(json.dumps(e, sort_keys=True).encode()).hexdigest()[:16]
        e = AuditEntry.model_validate(e).model_dump(by_alias=True)  # the audit-entry contract; same fields, same order
        self.r["audit"].append(e)
        with self.audit_path.open("a", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps(e) + "\n")

    def _log(self, text: str) -> None:
        self.r["activity"].insert(0, {"t": _now(), "text": text})

    def _invalidate(self, what: str) -> None:
        msg = ""
        if self.r["plan"]["status"] == "approved":
            self.r["plan"]["status"] = "needs_rereview"; msg += " Plan sent back for re-review."
        if self.r["baseline"]["status"] == "approved":
            self.r["baseline"]["status"] = "needs_rereview"; msg += " Baseline approval invalidated."
        if msg:
            self._log(f"{what} changed after approval.{msg}")
            self._audit("invalidate", "approvals", "approved", "needs_rereview", f"Material change: {what}")

    def snapshot(self) -> dict:
        snap = json.loads(json.dumps(self.r))
        if not hasattr(self, "_git"):
            try:
                self._git = G.status(self.folder)
            except (G.GitError, OSError):
                self._git = {"repo": False}
        snap["git"] = self._git
        return snap

    def _autocommit(self) -> None:
        if os.environ.get("SCD_GIT_AUTOCOMMIT") != "1":
            return
        try:
            if G.repo_root(self.folder):
                last = self.r["audit"][-1] if self.r["audit"] else {"action": "update", "target": "room"}
                G.commit(self.folder, f"{last['action']} {last['target']} — {self.r['user']['name']}", self.r["user"])
        except G.GitError as e:
            self._log(f"Automatic commit skipped: {e}")
            self._save()
        if hasattr(self, "_git"):
            del self._git

    def result(self, ok: bool, message: str, **extra) -> dict:
        if ok:
            self._save()
            self._autocommit()
        return {"ok": ok, "message": message, "room": self.snapshot(), **extra}

    # ---- tools -------------------------------------------------------
    def apply(self, tool: str, a: dict) -> dict:
        fn = getattr(self, f"t_{tool}", None)
        if fn is None:
            return self.result(False, f"Unknown tool {tool}.")
        return fn(**a)

    def t_answer_question(self, finding_id: str, answer: str) -> dict:
        r = self.r
        f = next((x for x in r["findings"] if x["id"] == finding_id), None)
        if not f:
            return self.result(False, "Unknown finding.")
        if not (R.has(r, "reviewer") or R.has(r, "technical_lead")):
            return self.result(False, "You need the reviewer or technical-lead role.")
        if not answer.strip():
            return self.result(False, "Write an answer first.")
        frm = f["status"]; f["status"] = "resolved"; f["answer"] = answer.strip()
        for n in r["nodes"]:
            if n["id"] in f["affects"] and n["status"] in ("incomplete", "conflict"):
                n["status"] = "proposed"; n["rationale"] = f"Updated from answer to {f['id']}: {f['answer']}"
        for it in r["interpretations"]:
            for fl in it["fields"]:
                if fl["state"] == "warn" and FIELD_FOR.get(f["id"]) == fl["key"]:
                    fl["value"] = f["answer"]; fl["state"] = "ok"
        self._audit("answer", f["id"], frm, "resolved", f["answer"])
        self._log(f"Answer recorded for {f['id']}. Affected items returned to review.")
        self._invalidate(f"Finding {f['id']}")
        return self.result(True, "Answer recorded. Affected items are back in the review queue.")

    def t_disposition_finding(self, finding_id: str, disposition: str, rationale: str = "") -> dict:
        r = self.r
        f = next((x for x in r["findings"] if x["id"] == finding_id), None)
        if not f:
            return self.result(False, "Unknown finding.")
        if disposition not in ("accepted_risk", "deferred", "not_applicable", "rejected"):
            return self.result(False, "Unknown decision.")
        if not rationale.strip():
            return self.result(False, "A rationale is required for this decision.")
        if disposition == "accepted_risk" and not R.has(r, "approver"):
            return self.result(False, "Only an approver can accept a risk.")
        frm = f["status"]; f["status"] = disposition; f["rationale"] = rationale
        self._audit(disposition, f["id"], frm, disposition, rationale)
        self._log(f"{f['id']} marked {disposition.replace('_', ' ')}.")
        self._invalidate(f"Finding {f['id']}")
        return self.result(True, f"{f['id']} updated.")

    def t_review_item(self, item_id: str, decision: str, rationale: str = "") -> dict:
        r = self.r
        n = next((x for x in r["nodes"] if x["id"] == item_id), None)
        if not n:
            return self.result(False, "Unknown item.")
        if not (R.has(r, "reviewer") or R.has(r, "approver")):
            return self.result(False, "You need the reviewer role.")
        if decision in R.NEEDS_RATIONALE and not rationale.strip():
            return self.result(False, "This decision needs a rationale.")
        blocking = [f for f in r["findings"] if n["id"] in f["affects"] and f["status"] not in R.CLOSED]
        if decision in ("approve", "approve_conditions") and blocking:
            return self.result(False, f"Resolve {', '.join(f['id'] for f in blocking)} before approving this item.")
        frm = n["status"]
        if decision == "annotate":
            self._audit("annotate", n["id"], frm, frm, rationale)
            return self.result(True, "Note added.")
        mapping = {"approve": "approved", "approve_conditions": "approved_conditions", "reject": "rejected", "rework": "rework", "not_applicable": "not_applicable"}
        if decision not in mapping:
            return self.result(False, "Unknown decision.")
        n["status"] = mapping[decision]
        if decision == "approve_conditions":
            n["conditions"] = rationale
        nodes = {x["id"]: x for x in r["nodes"]}
        for e in r["edges"]:
            if n["id"] in (e["from"], e["to"]) and e["status"] != "approved":
                o = nodes.get(e["to"] if e["from"] == n["id"] else e["from"])
                if o and o["status"] in R.SETTLED and n["status"] in R.SETTLED:
                    e["status"] = "rejected" if "rejected" in (n["status"], o["status"]) else "approved"
        self._audit(decision, n["id"], frm, n["status"], rationale or None)
        self._log(f"{n['label']}: {ITEM_LABEL[n['status']]}.")
        if frm != n["status"] and frm in R.SETTLED:
            self._invalidate(n["label"])
        return self.result(True, f"{n['label']} is now {ITEM_LABEL[n['status']]}.")

    def t_review_items(self, item_ids: list, decision: str, rationale: str = "") -> dict:
        """The same decision for several items at once (the review queue's selection); one save at the end."""
        ids = [i for i in (item_ids or []) if isinstance(i, str)]
        if not ids:
            return self.result(False, "Select at least one item.")
        if decision == "annotate":
            return self.result(False, "Notes are added one item at a time.")
        self.result = lambda ok, message, **extra: {"ok": ok, "message": message}  # no save per item
        try:
            outs = [(i, self.t_review_item(i, decision, rationale)) for i in ids]
        finally:
            del self.result
        done = [i for i, o in outs if o["ok"]]
        refused = [f"{i}: {o['message']}" for i, o in outs if not o["ok"]]
        msg = f"{len(done)} item{'s' if len(done) != 1 else ''} {ITEM_LABEL.get({'approve': 'approved', 'approve_conditions': 'approved_conditions', 'reject': 'rejected', 'rework': 'rework', 'not_applicable': 'not_applicable'}.get(decision, ''), decision)}."
        if refused:
            msg += f" Not changed: {'; '.join(refused[:5])}{' …' if len(refused) > 5 else ''}"
        return self.result(bool(done), msg)

    def t_set_relationship(self, product_id: str, cfs_id: str, relationship: str, rationale: str = "") -> dict:
        """Say whether a CFS is the Primary or an Auxiliary service of a product specification (productSpecCfsMappings)."""
        if not (R.has(self.r, "reviewer") or R.has(self.r, "approver")):
            return self.result(False, "You need the reviewer role.")
        rel = str(relationship or "").strip().capitalize()
        if rel not in ("Primary", "Auxiliary"):
            return self.result(False, "relationship must be Primary or Auxiliary.")
        e = next((x for x in self.r["edges"] if x["from"] == product_id and x["to"] == cfs_id and x.get("rel") == "realizes"), None)
        if not e:
            return self.result(False, f"{product_id} is not mapped to {cfs_id}.")
        frm = str(e.get("qualifier") or "not stated")
        if frm.capitalize() == rel and "qualifier" in e:
            return self.result(False, f"Already {rel}.")
        e["qualifier"] = rel
        nodes = {n["id"]: n for n in self.r["nodes"]}
        what = f"{nodes.get(product_id, {}).get('label', product_id)} → {nodes.get(cfs_id, {}).get('label', cfs_id)}"
        self._audit("qualify", f"{product_id}->{cfs_id}", frm, rel, rationale.strip() or None)
        self._log(f"{what}: {rel}.")
        if e.get("status") == "approved":
            self._invalidate(what)
        return self.result(True, f"{what} is now {rel}.")

    def t_export_file(self, name: str, content_b64: str) -> dict:
        """Save a downloaded artifact into the project folder's exports/ (screens inside a host cannot download)."""
        import base64, re as _re
        base = _re.sub(r"[^A-Za-z0-9._-]+", "-", pathlib.Path(str(name or "")).name).strip(".-")[:120]
        if not base:
            return self.result(False, "Give the file a name.")
        try:
            data = base64.b64decode(content_b64 or "", validate=True)
        except Exception:
            return self.result(False, "The file content could not be read.")
        if len(data) > 50 * 1024 * 1024:
            return self.result(False, "The file is larger than 50 MB.")
        out = self.folder / "exports"
        out.mkdir(exist_ok=True)
        if not (out / ".gitignore").exists():  # also for rooms whose repo predates exports/
            (out / ".gitignore").write_text("*\n", encoding="utf-8")
        target = out / base
        target.write_bytes(data)
        # nothing in the room changed: no save, no commit (exports/ is a local copy, kept out of git)
        return {"ok": True, "message": f"Saved {base} to {target}.", "room": self.snapshot(), "path": str(target)}

    def _interp(self, interp_id: str = ""):
        its = self.r["interpretations"]
        return next((x for x in its if x["id"] == interp_id), None) if interp_id else (next((x for x in its if x["status"] != "confirmed"), None) or (its[0] if its else None))

    def t_correct_interpretation(self, text: str, interp_id: str = "") -> dict:
        if not text.strip():
            return self.result(False, "Describe the correction first.")
        it = self._interp(interp_id)
        if not it:
            return self.result(False, "No interpretation to correct.")
        it["corrections"].append({"t": _now(), "actor": self.r["user"]["name"], "text": text.strip(), "version": it.get("version", 1)})
        frm = it["status"]; it["status"] = "revision_requested"
        self._audit("correct", it["id"], frm, "revision_requested", text.strip())
        self._log("Correction recorded. The interpretation agent will propose a revised interpretation.")
        self._invalidate(f"Interpretation {it['id']}")
        return self.result(True, "Correction recorded as human rationale. The interpretation agent revises it next.", interpId=it["id"])

    def t_confirm_interpretation(self, interp_id: str = "") -> dict:
        it = self._interp(interp_id)
        if not it:
            return self.result(False, "No interpretation to confirm.")
        why = R.interpretation_gate(self.r)
        if it["status"] == "revision_requested":
            why.append("A correction is waiting for the revised interpretation.")
        if why:
            return self.result(False, " ".join(why))
        it["status"] = "confirmed"
        for f in it["fields"]:
            f["state"] = "ok"
        for st in it["steps"]:
            st["state"] = "ok" if st["state"] == "warn" else st["state"]
        self._audit("confirm", it["id"], "awaiting_confirmation", "confirmed")
        left = sum(1 for x in self.r["interpretations"] if x["status"] != "confirmed")
        # as in the recording, confirming the interpretation is the review of the evidence behind it: no item-by-item queue
        n = 0 if left else self._approve_pending("Approved with the confirmed interpretation.")
        self._log(f"Interpretation {it['id']} confirmed." + (f" {left} still to confirm." if left else
                  (f" {n} evidence item{'s' if n != 1 else ''} approved with it." if n else "") + " The planning agent can prepare the resolution plan."))
        return self.result(True, "Interpretation confirmed." + (f" {left} more to confirm." if left else (f" {n} evidence item{'s' if n != 1 else ''} approved with it." if n else "")))

    def _approve_pending(self, rationale: str) -> int:
        """Approve every proposed or inferred item in one decision; conflicts, incomplete and rework items stay for a person."""
        ids = [x["id"] for x in self.r["nodes"] if x["status"] in ("proposed", "inferred")]
        if not ids:
            return 0
        self.result = lambda ok, message, **extra: {"ok": ok, "message": message}  # no save per item
        try:
            return sum(1 for i in ids if self.t_review_item(i, "approve", rationale)["ok"])
        finally:
            del self.result

    def t_approve_plan(self) -> dict:
        why = R.plan_gate(self.r)
        if why:
            return self.result(False, " ".join(why))
        p = self.r["plan"]; frm = p["status"]
        p.update(status="approved", approvedBy=self.r["user"]["name"], approvedAt=_now())
        self._audit("approve", f"plan v{p['version']}", frm, "approved")
        self._log(f"Approved plan v{p['version']}. Runs can now be created.")
        return self.result(True, f"Plan v{p['version']} approved.")

    def _task(self, task_id: str):
        return next((t for t in self.r["plan"]["tasks"] if t["id"] == task_id), None)

    def t_approve_input_package(self, task_id: str) -> dict:
        t = self._task(task_id)
        if not t:
            return self.result(False, "Unknown task.")
        if not (R.has(self.r, "approver") or R.has(self.r, "reviewer")):
            return self.result(False, "You need the reviewer role.")
        state, why = R.task_state(self.r, t)
        if state != "needs_package":
            return self.result(False, why)
        self._freeze(t)
        self._audit("approve", f"{t['id']} input package", "pending", "approved", f"manifest {t['manifest']['id']} {t['manifest']['digest']}")
        self._log(f"Input package for {t['id']} approved.")
        return self.result(True, f"Input package for {t['id']} approved.")

    def _freeze(self, t: dict) -> None:
        """Approve a task's input package: write its manifest once and keep its digest; any later change to the inputs is detected."""
        inputs = M.manifest_inputs(self.r, t)
        n = len(self.r.get("manifestLog", [])) + 1
        mid = f"MF-{self.r['room']['id']}-p{self.r['plan']['version']}-{t['id']}-{n}"
        m = {"id": mid, "task": t["id"], "planVersion": self.r["plan"]["version"], "capability": t["capability"], "approvedBy": self.r["user"]["name"],
             "approvedAt": _now(), "digest": M.manifest_digest(inputs), "inputs": inputs}
        m = Manifest.model_validate(m).model_dump(by_alias=True)  # the manifest contract; written once, never changed
        d = self.folder / "manifests"; d.mkdir(exist_ok=True)
        (d / f"{mid}.json").write_text(json.dumps(m, indent=2), encoding="utf-8", newline="\n")
        self.r.setdefault("manifestLog", []).append({"id": mid, "task": t["id"], "digest": m["digest"], "at": m["approvedAt"]})
        t["package"] = "approved"; t["manifest"] = m

    def t_run_task(self, task_id: str) -> dict:
        t = self._task(task_id)
        if not t:
            return self.result(False, "Unknown task.")
        state, why = R.task_state(self.r, t)
        if state != "ready":
            return self.result(False, why)
        t["status"] = "running"
        self._audit("run", t["id"], "ready", "running")
        self._log(f"Run started for {t['id']}. The assistant executes it with capability {t['capability']}.")
        return self.result(True, f"{t['title']} started. The assistant will submit its output for review.")

    def t_submit_task_output(self, task_id: str, output_ref: str, succeeded: bool = True, detail: str = "") -> dict:
        t = self._task(task_id)
        if not t or t["status"] != "running":
            return self.result(False, "That task is not running.")
        if t["capability"] == "scd-spec-handoff" and succeeded:
            drift = M.manifest_drift(self.r, t)
            spec, _ = R.build_spec(self.r)
            rep = M.validate_spec(self.r, spec)
            self.r["handoff"]["report"] = {k: rep[k] for k in ("passed", "specFingerprint", "counts")} | {"checks": {k: {"passed": v["passed"], "errors": v["errors"][:20], **({"warnings": v["warnings"][:20]} if "warnings" in v else {})} for k, v in rep["checks"].items()}}
            if drift:
                succeeded, detail = False, "Inputs changed while the task ran: " + "; ".join(drift[:4]) + "."
            elif not rep["passed"]:
                errs = [e for c in rep["checks"].values() for e in c["errors"]]
                succeeded, detail = False, f"spec.json failed validation ({len(errs)} problem(s)): " + "; ".join(errs[:3])
                self.r["handoff"]["validation"] = "failed"
            else:
                self.r["handoff"].update(validation="passed", bundleId=f"bundle-{self.r['room']['id']}-v{(self.r['baseline']['version'] or 0) + 1}",
                                         checksum=rep["specFingerprint"])
        run = self.r["plan"].get("run") or {}
        auto = run.get("status") == "running" and run.get("mode") == "full_auto"
        t["status"] = ("done" if auto else "output_review") if succeeded else "failed"
        if not succeeded and run.get("status") == "running":
            run.update(status="stopped", stoppedAt=_now(), reason=f"{t['id']} failed")
        t["output"] = output_ref
        self._audit("output" if succeeded else "fail", t["id"], "running", t["status"], ("Accepted under the Full Auto start approval. " if auto and succeeded else "") + (detail or "") or None)
        self._log(f"{t['agent']} {'finished' if succeeded else 'failed'} {t['title']}." + ("" if succeeded else f" {detail}"))
        return self.result(True, "Output recorded for review." if succeeded else "Failure recorded as evidence.")

    def t_review_output(self, task_id: str, decision: str, rationale: str = "") -> dict:
        t = self._task(task_id)
        if not t or t["status"] != "output_review":
            return self.result(False, "No output waiting for review.")
        if decision == "reject" and not rationale.strip():
            return self.result(False, "Rejecting an output needs a rationale.")
        t["status"] = "done" if decision == "approve" else "failed"
        if t["status"] == "failed" and t["capability"] == "scd-spec-handoff":
            self.r["handoff"]["validation"] = "not_run"
        self._audit("approve" if decision == "approve" else "reject", f"{t['id']} output", "output_review", t["status"], rationale or None)
        self._log(f"{t['id']} output approved for downstream use." if t["status"] == "done" else f"{t['id']} output rejected; dependent tasks stay blocked.")
        self._finish_run_if_done()
        return self.result(True, "Output approved." if t["status"] == "done" else "Output rejected and recorded as evidence.")

    def _finish_run_if_done(self) -> None:
        """A run ends when every task is done, also when the last output was approved by hand (step by step)."""
        run = self.r["plan"].get("run") or {}
        if run.get("status") == "running" and self.r["plan"]["tasks"] and all(t["status"] == "done" for t in self.r["plan"]["tasks"]):
            run.update(status="completed", finishedAt=_now())
            self._log(f"Resolution plan v{self.r['plan']['version']} completed.")

    def t_retry_task(self, task_id: str) -> dict:
        t = self._task(task_id)
        if not t or t["status"] != "failed":
            return self.result(False, "Only failed tasks can be retried.")
        t["status"] = "not_started"; t["package"] = "pending"
        self._audit("rework", t["id"], "failed", "not_started")
        self._log(f"{t['id']} reopened for rework; a new input package is needed.")
        return self.result(True, "Task reopened for rework.")

    def t_approve_baseline(self) -> dict:
        why = R.baseline_gate(self.r)
        if why:
            return self.result(False, " ".join(why))
        b = self.r["baseline"]
        b.update(status="approved", version=(b["version"] or 0) + 1, approvedBy=self.r["user"]["name"], approvedAt=_now())
        spec, _ = R.build_spec(self.r)
        d = self.folder / "specs"; d.mkdir(exist_ok=True)
        (d / f"v{b['version']}.json").write_text(json.dumps(spec, indent=2), encoding="utf-8", newline="\n")
        self.r["specHistory"].append({"version": b["version"], "approvedBy": b["approvedBy"], "approvedAt": b["approvedAt"],
                                      "fingerprint": "sha256:" + hashlib.sha256(json.dumps(spec, sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:16], "spec": spec})
        for x in self.r["artifacts"]:
            if x["status"] == "Draft":
                x["status"] = "Approved"
            if x["name"] == "Validation report":
                x["status"] = "Passed"
        self._audit("approve", f"baseline v{b['version']}", "not_approved", "approved")
        self._log(f"Requirement baseline v{b['version']} approved.")
        return self.result(True, f"Baseline v{b['version']} approved.")

    def t_release_bundle(self) -> dict:
        why = R.release_gate(self.r)
        if why:
            return self.result(False, " ".join(why))
        spec, excluded = R.build_spec(self.r)
        rep = M.validate_spec(self.r, spec)
        if not rep["passed"]:
            errs = [e for c in rep["checks"].values() for e in c["errors"]]
            return self.result(False, "spec.json no longer passes validation: " + "; ".join(errs[:3]))
        bundle = self.folder / "handoff" / self.r["handoff"]["bundleId"]
        bundle.mkdir(parents=True, exist_ok=True)
        (bundle / "spec.json").write_text(json.dumps(spec, indent=2), encoding="utf-8", newline="\n")
        x = spec["x-scd"]
        (bundle / "evidence-manifest.json").write_text(json.dumps({"sources": [{k: s[k] for k in ("id", "title", "version", "checksum", "status")} for s in self.r["sources"]],
                                                                   "items": x["traceability"], "manifests": self.r.get("manifestLog", [])}, indent=2))
        (bundle / "validation-report.json").write_text(json.dumps(rep, indent=2), encoding="utf-8", newline="\n")
        prev = self.r["specHistory"][-2]["spec"] if len(self.r["specHistory"]) > 1 else None
        if prev:
            (bundle / "changes-since-previous.json").write_text(json.dumps(M.diff_spec(prev, spec), indent=2))
        c = rep["counts"]
        (bundle / "generation-summary.md").write_text(
            f"# {self.r['room']['name']} — generation summary\n\nFormat: {spec['schema']}. Baseline v{self.r['baseline']['version']} approved by {self.r['baseline']['approvedBy']}.\n"
            f"Workspace mode: {x['initiative']['workspaceMode']}. Ontology {x['ontology']}.\n\n"
            f"Domains {c['domains']}, product specifications {c['productSpecifications']}, CFS {c['customerFacingServices']}, fulfillment patterns {c['fulfillmentPatterns']}.\n"
            f"Included items: {len(x['traceability'])}. Excluded: {', '.join(n['label'] for n in excluded) or 'none'}.\n"
            f"Validation: {'passed' if rep['passed'] else 'FAILED'}; ontology warnings: {len(rep['checks']['ontology']['warnings'])}.\n", encoding="utf-8", newline="\n")
        h = self.r["handoff"]
        h.update(released=True, status="released", releasedBy=self.r["user"]["name"], releasedAt=_now())
        for x in self.r["artifacts"]:
            if x["name"] == "COM workspace":
                x["status"] = "Ready to generate"
        self._audit("release", h["bundleId"], "approved", "released")
        self._log("Handoff bundle released to the cartridge generator.")
        return self.result(True, "Bundle released to the cartridge generator.", bundlePath=str(bundle))

    # ---- proposals from the assistant (never approvals) --------------
    def t_register_source(self, path: str, title: str = "", classification: str = "Internal", sections: list | None = None) -> dict:
        r = self.r
        f = pathlib.Path(path).expanduser()
        ext = f.suffix.lower()
        if ext in CONVERT:
            return self.result(False, f"{ext} is an older binary format. Save it as {CONVERT[ext]} and register that file.")
        if ext in QUARANTINE:
            return self.result(False, f"{ext} files can carry macros or executable code and are quarantined, not read.")
        if ext not in SUPPORTED:
            return self.result(False, f"{ext or 'This file type'} is not a supported source type.")
        if not f.is_file():
            return self.result(False, "File not found.")
        if f.stat().st_size > MAX_BYTES:
            return self.result(False, "File is larger than the 50 MB limit.")
        with f.open("rb") as fh:
            why = sniff(ext, fh.read(4096))
        if why:
            return self.result(False, f"Quarantined: {f.name} {why}.")
        secs = [{"loc": str(x["loc"]), "text": str(x["text"])} for x in (sections or []) if isinstance(x, dict) and x.get("loc") and x.get("text")]
        digest = "sha256:" + hashlib.sha256(f.read_bytes()).hexdigest()
        title = title or f.name
        prev = next((x for x in r["sources"] if x["title"] == title), None)
        if prev and prev["checksum"] == digest:
            return self.result(False, f"{title} is already registered at this version.")
        if prev:  # new version of a known source: keep the old one, flag what used it
            prev["status"] = "superseded"
            used = [n for n in r["nodes"] if any(e.split("#")[0] == prev["id"] for e in n["ev"])]
            for n in used:
                if n["status"] in R.SETTLED:
                    n["status"] = "impacted"
            version = f"r{int(prev['version'].lstrip('r') or 1) + 1}"
        else:
            used, version = [], "r1"
        sid = f"S{len(r['sources']) + 1}"
        try:
            rel = str(f.resolve().relative_to(self.folder.resolve()))
        except ValueError:
            rel = str(f.resolve())
        r["sources"].append({"id": sid, "title": title, "type": SUPPORTED[ext], "origin": f"Registered by {r['user']['name']}", "version": version,
                             "received": _now()[:10], "checksum": digest, "classification": classification, "status": "extracted" if secs else "registered",
                             "sections": secs, "path": rel, "bytes": f.stat().st_size,
                             **({"supersedes": prev["id"]} if prev else {})})
        self._audit("register", sid, "none", "registered", f"{title} {version}")
        self._log(f"Registered {title} ({version}).")
        if used:
            self._invalidate(f"Source {title}")
        msg = f"Registered {title} as {sid} {version}." + (f" {len(used)} item(s) that used the previous version are marked impacted." if used else "")
        if not secs:
            msg += " " + self._auto_extract(sid, f)
        return self.result(True, msg, sourceId=sid)

    def _auto_extract(self, sid: str, f: pathlib.Path) -> str:
        """Read a newly registered document into anchored sections straight away, with the local parser: no AI and
        no chat request needed. Images and scanned PDFs have no text and stay registered for the host AI's vision."""
        try:
            out = docparse.parse(f)
        except Exception as e:  # a parser failure never blocks registration
            return f"Sections were not read automatically ({type(e).__name__}); the assistant can read the file."
        if not out["sections"]:
            return "No text found to read automatically" + (f" ({' '.join(out['warnings'])})" if out["warnings"] else "") + "; the assistant reads it with vision."
        res = self.t_add_source_sections(sid, out["sections"])
        return f"Read {len(out['sections'])} sections automatically." if res["ok"] else ""

    def _ref_ok(self, ref: str) -> bool:
        sid, _, loc = ref.partition("#")
        src = next((x for x in self.r["sources"] if x["id"] == sid and x["status"] != "superseded"), None)
        return bool(src and any(sec["loc"] == loc for sec in src["sections"]))

    def t_propose_items(self, items: list | None = None, edges: list | None = None, findings: list | None = None) -> dict:
        r = self.r
        ids = {n["id"] for n in r["nodes"]}
        added, refused = [], []
        for it in items or []:
            nid = it.get("id") or f"N{len(r['nodes']) + 1}"
            ev = [e for e in it.get("ev", []) if isinstance(e, str)]
            bad = [e for e in ev if not self._ref_ok(e)]
            if it.get("type") not in ITEM_TYPES:
                refused.append(f"{nid}: unknown type {it.get('type')!r}."); continue
            if nid in ids:
                refused.append(f"{nid}: id already exists."); continue
            if not str(it.get("label", "")).strip():
                refused.append(f"{nid}: label is required."); continue
            if bad:
                refused.append(f"{nid}: evidence {', '.join(bad)} does not match a registered source section."); continue
            if not ev and not str(it.get("rationale", "")).strip():
                refused.append(f"{nid}: an item with no evidence needs a rationale."); continue
            props, perr = self._props(it["type"], it.get("props") or {})
            if perr:
                refused.append(f"{nid}: {perr}"); continue
            node = {"id": nid, "type": it["type"], "label": it["label"].strip(), "status": "proposed" if ev else "inferred", "ev": ev,
                    "rationale": it.get("rationale", ""), "confidence": float(it.get("confidence", 0.5)), "props": props}
            if it["type"] == "fulfillment_step":
                node["stage"] = it.get("stage", "orchestration")
            r["nodes"].append(node); ids.add(nid); added.append(nid)
        types = {n["id"]: n["type"] for n in r["nodes"]}
        for e in edges or []:
            if not (e.get("from") in ids and e.get("to") in ids and str(e.get("type", "")).strip()):
                refused.append(f"link {e.get('from')}->{e.get('to')}: both ends must exist and the link needs a type."); continue
            a, b = types[e["from"]], types[e["to"]]
            rel, q = M.resolve_relation(e["type"], a, b)
            if not rel:
                ok = M.allowed_relations(a, b)
                refused.append(f"link {e['from']}->{e['to']}: \"{e['type']}\" is not an ontology relation from {M.CLASSES[a]['label']} to {M.CLASSES[b]['label']}"
                               + (f"; use one of {', '.join(ok)}." if ok else "; the ontology has no relation between these types.")); continue
            q = e.get("qualifier", q)
            if any(x["from"] == e["from"] and x["to"] == e["to"] and x.get("rel") == rel and str(x.get("qualifier")) == str(q) for x in r["edges"]):
                refused.append(f"link {e['from']}->{e['to']} ({rel}{f' {q}' if q is not None else ''}) already exists."); continue
            r["edges"].append({"from": e["from"], "to": e["to"], "type": e["type"], "rel": rel, **({"qualifier": str(q)} if q is not None else {}), "status": "proposed"})
            added.append(f"{e['from']}->{e['to']}")
        fids = {f["id"] for f in r["findings"]}
        for f in findings or []:
            need = ["title", "category", "severity", "explanation", "owner", "question"]
            miss = [k for k in need if not str(f.get(k, "")).strip()]
            fid = f.get("id") or f"FD-{len(r['findings']) + 1}"
            if miss or fid in fids or f.get("severity") not in ("high", "medium", "low") or f.get("blocks", "handoff") not in ("plan", "handoff"):
                refused.append(f"{fid}: needs {', '.join(miss) or 'a unique id, severity high/medium/low and blocks plan/handoff'}."); continue
            bad = [x for x in f.get("ev", []) if not self._ref_ok(x)]
            if bad:
                refused.append(f"{fid}: evidence {', '.join(bad)} does not match a registered source section."); continue
            r["findings"].append({"id": fid, "title": f["title"], "category": f["category"], "severity": f["severity"], "explanation": f["explanation"],
                                  "owner": f["owner"], "due": f.get("due", ""), "blocks": f.get("blocks", "handoff"), "status": "open", "ev": f.get("ev", []),
                                  "question": f["question"], "sample": f.get("sample", ""), "affects": [a for a in f.get("affects", []) if a in ids]})
            fids.add(fid); added.append(fid)
        if not added:
            return self.result(False, "Nothing was added. " + " ".join(refused))
        self._audit("propose", "graph", "none", "proposed", f"{len(added)} added, {len(refused)} refused")
        self._log(f"Agent proposed {len(added)} item(s); they wait for review.")
        return self.result(True, f"Added {len(added)} as proposed." + (f" Refused {len(refused)}: " + " ".join(refused) if refused else ""), added=added, refused=refused)

    def _props(self, t: str, props: dict) -> tuple[dict, str | None]:
        """Item properties allowed by the ontology class (name, domain, dataType ...)."""
        spec = M.CLASSES[t].get("attributes", {})
        bad = [k for k in props if k not in spec]
        if bad:
            return {}, f"property {', '.join(bad)} is not defined for {M.CLASSES[t]['label']} (allowed: {', '.join(spec) or 'none'})."
        out = {k: v for k, v in props.items() if v not in (None, "")}
        if "dataType" in out:
            dt = M.DATA_TYPES.get(str(out["dataType"]).lower())
            if not dt:
                return {}, f"dataType {out['dataType']!r} is not one of {', '.join(M.CLASSES['attribute']['attributes']['dataType']['enum'])}."
            out["dataType"] = dt
        return out, None

    def t_upload_source(self, filename: str, content_base64: str, classification: str = "Internal", replaces: str = "") -> dict:
        """A person uploads a file from a screen. Bytes are stored in the room, then registered with the same checks."""
        import base64, binascii
        if not (R.has(self.r, "reviewer") or R.has(self.r, "approver") or R.has(self.r, "technical_lead")):
            return self.result(False, "You need a project role to add documents.")
        name = pathlib.Path(filename).name.strip()
        if not name or name.startswith("."):
            return self.result(False, "The file needs a name.")
        try:
            data = base64.b64decode(content_base64, validate=True)
        except (binascii.Error, ValueError):
            return self.result(False, f"{name}: the upload was corrupted. Try again.")
        if len(data) > UPLOAD_MAX_BYTES:
            return self.result(False, f"{name} is larger than the {UPLOAD_MAX_BYTES // (1024 * 1024)} MB upload limit; register it from disk instead.")
        safe = "".join(c if c.isalnum() or c in "._- " else "_" for c in name)
        dest = self.folder / "sources" / f"{hashlib.sha256(data).hexdigest()[:12]}-{safe}"
        dest.parent.mkdir(exist_ok=True)
        dest.write_bytes(data)
        title = name
        if replaces:  # "Upload new version" of a document: keep its title so the old version is superseded
            old = next((x for x in self.r["sources"] if x["id"] == replaces and x["status"] not in ("superseded", "withdrawn")), None)
            if not old:
                return self.result(False, f"{replaces} is not a current document.")
            title = old["title"]
        res = self.t_register_source(str(dest), title=title, classification=classification)
        if not res["ok"]:
            dest.unlink(missing_ok=True)
            res["message"] = res["message"].replace(dest.name, name)
        return res

    def t_add_source_sections(self, source_id: str, sections: list) -> dict:
        """The assistant adds the sections it extracted from an uploaded source, each with a precise location."""
        src = next((x for x in self.r["sources"] if x["id"] == source_id), None)
        if not src:
            return self.result(False, f"Unknown source {source_id}.")
        have = {x["loc"] for x in src["sections"]}
        new = [{"loc": str(x["loc"]), "text": str(x["text"])} for x in sections if isinstance(x, dict) and x.get("loc") and x.get("text") and str(x["loc"]) not in have]
        if not new:
            return self.result(False, "No new sections: each needs a loc and text, and a new loc.")
        src["sections"] += new
        src["status"] = "extracted"
        self._audit("extract", source_id, "registered", "extracted", f"{len(new)} sections")
        self._log(f"Extracted {len(new)} sections from {src['title']}.")
        return self.result(True, f"Added {len(new)} sections to {source_id}. Propose items that cite them as {source_id}#<loc>.")

    def t_add_evidence(self, item_id: str, refs: list) -> dict:
        """Attach evidence from another source to an existing item or finding. Corroboration only: status is unchanged."""
        r = self.r
        target = next((x for x in r["nodes"] + r["findings"] if x["id"] == item_id), None)
        if not target:
            return self.result(False, f"Unknown item {item_id}.")
        bad = [x for x in refs if not self._ref_ok(x)]
        if bad:
            return self.result(False, f"Evidence {', '.join(bad)} does not match a registered source section.")
        new = [x for x in refs if x not in target["ev"]]
        if not new:
            return self.result(False, "That evidence is already attached.")
        target["ev"] += new
        self._audit("evidence", item_id, "none", "attached", ", ".join(new))
        return self.result(True, f"Attached {len(new)} evidence reference(s) to {item_id}.")

    def t_propose_interpretation(self, source_id: str, headline: str, subline: str, steps: list, fields: list, context: str = "", interp_id: str = "", note: str = "") -> dict:
        r = self.r
        if not any(x["id"] == source_id for x in r["sources"]):
            return self.result(False, f"Unknown source {source_id}.")
        st = []
        for i, x in enumerate(steps):
            if not (isinstance(x, dict) and x.get("label")):
                continue
            sid = str(x.get("id") or f"s{i + 1}")
            st.append({"id": sid, "label": str(x["label"]), "sub": str(x.get("sub", "")), "state": x.get("state") if x.get("state") in ("ok", "warn", "accent") else "ok",
                       "deps": [str(d) for d in x["deps"]] if isinstance(x.get("deps"), list) else ([st[-1]["id"]] if st else [])})
        ids = {x["id"] for x in st}
        if any(d not in ids for x in st for d in x["deps"]):
            return self.result(False, "A step depends on a step id that does not exist.")
        fl = [{"key": str(x.get("key", "")), "value": str(x.get("value", "")), "state": "warn" if x.get("state") == "warn" else "ok"} for x in fields if isinstance(x, dict) and x.get("key")]
        if not st or not fl:
            return self.result(False, "An interpretation needs at least one step and one field.")
        body = {"source": source_id, "headline": headline, "subline": subline, "steps": st, "fields": fl, "context": context}
        if interp_id:
            it = self._interp(interp_id)
            if not it:
                return self.result(False, f"Unknown interpretation {interp_id}.")
            it.setdefault("history", []).append({k: it[k] for k in ("headline", "subline", "steps", "fields", "context")} | {"version": it.get("version", 1), "t": _now()})
            frm = it["status"]
            it.update(body, status="awaiting_confirmation", version=it.get("version", 1) + 1, revisionNote=note)
            self._audit("revise", it["id"], frm, "awaiting_confirmation", note or None)
            self._log(f"Interpretation agent revised {it['id']} to version {it['version']}. It needs confirmation.")
        else:
            nid = f"INT-{max([int(x['id'].split('-')[-1]) for x in r['interpretations']] or [0]) + 1}"
            r["interpretations"].append({"id": nid, "status": "awaiting_confirmation", "agent": "Interpretation agent", "version": 1, "corrections": [], "history": [], **body})
            self._audit("propose", nid, "none", "awaiting_confirmation")
            self._log("Interpretation agent proposed a service-flow interpretation. It needs confirmation.")
        self._invalidate("Interpretation")
        return self.result(True, "Interpretation proposed; a reviewer must confirm it.")

    def t_propose_plan(self, goal: str, tasks: list) -> dict:
        r = self.r
        tids = [t.get("id") for t in tasks]
        errs = []
        if not tasks or len(set(tids)) != len(tids) or not all(tids):
            errs.append("Every task needs a unique id.")
        fids = {f["id"] for f in r["findings"]}
        for t in tasks:
            if t.get("capability") not in CATALOG:
                errs.append(f"{t.get('id')}: capability {t.get('capability')!r} is not in the capability catalog.")
            errs += [f"{t.get('id')}: unknown dependency {d}." for d in t.get("deps", []) if d not in tids]
            errs += [f"{t.get('id')}: unknown blocker {b}." for b in t.get("blockers", []) if b not in fids]
        deps = nx.DiGraph(); deps.add_nodes_from(t.get("id") for t in tasks)
        deps.add_edges_from((t.get("id"), d) for t in tasks for d in t.get("deps", []))
        if not nx.is_directed_acyclic_graph(deps):
            errs.append("Task dependencies form a cycle.")
        if errs:
            return self.result(False, " ".join(errs))
        p = r["plan"]
        version = p["version"] + 1 if p["status"] in ("approved", "needs_rereview") or any(t["status"] != "not_started" for t in p["tasks"]) else max(1, p["version"])
        r["plan"] = {"version": version, "status": "draft", "approvedBy": None, "approvedAt": None, "goal": goal,
                     "tasks": [{"id": t["id"], "title": t.get("title", t["id"]), "agent": CATALOG[t["capability"]]["skill"], "capability": t["capability"],
                                "deps": t.get("deps", []), "blockers": t.get("blockers", []), "package": "pending", "status": "not_started", "detail": t.get("detail", "")} for t in tasks]}
        self._audit("propose", f"plan v{version}", "none", "draft")
        self._log(f"Planning agent proposed plan v{version} with {len(tasks)} tasks. It needs approval before any run.")
        return self.result(True, f"Plan v{version} proposed with {len(tasks)} tasks; it waits for approval.")

    # ---- reading documents and workspaces -----------------------------
    def t_extract_sections(self, source_id: str) -> dict:
        """Run the local parser on a registered source's stored file and add its sections with location anchors."""
        src = next((x for x in self.r["sources"] if x["id"] == source_id), None)
        if not src:
            return self.result(False, f"Unknown source {source_id}.")
        f = self.folder / src.get("path", "") if src.get("path") and not pathlib.Path(src["path"]).is_absolute() else pathlib.Path(src.get("path", ""))
        if not f.is_file():
            return self.result(False, f"The file for {source_id} is not on this computer: uploaded documents are not shared through git, so the person who "
                                      f"uploaded it has it. Its sections are in the room; extract_sections only needs the file to read it again.")
        out = docparse.parse(f)
        if not out["sections"]:
            return self.result(False, f"No text found in {src['title']}. " + " ".join(out["warnings"]) + " Read it with the host AI and call add_source_sections.", parsed=out)
        have = {x["loc"] for x in src["sections"]}
        if src["sections"] and all(str(x["loc"]) in have for x in out["sections"]):  # already read when it was registered
            res = self.result(True, f"{src['title']} is already read: {len(src['sections'])} sections. Propose items that cite them as {source_id}#<loc>.")
        else:
            res = self.t_add_source_sections(source_id, out["sections"])
        res.update(parsed={"type": out["type"], "sections": len(out["sections"]), "links": out["links"], "warnings": out["warnings"]})
        return res

    def t_import_workspace(self, path: str) -> dict:
        """Read an existing Design Studio workspace as this project's starting baseline (incremental update)."""
        if not (R.has(self.r, "reviewer") or R.has(self.r, "approver") or R.has(self.r, "technical_lead")):
            return self.result(False, "You need a project role to import a workspace.")
        try:
            inv = WS.read_workspace(path)
        except (FileNotFoundError, ValueError, PermissionError) as e:
            return self.result(False, str(e))
        prev = self.r.get("workspace")
        keep = ("name", "class", "native", "project", "path", "sha", "displayName", "domain", "refs", "classifiedBy")
        self.r["workspace"] = {"path": inv["path"], "fingerprint": inv["fingerprint"], "importedAt": _now(), "importedBy": self.r["user"]["name"],
                               "families": inv["families"], "projects": [{k: p[k] for k in ("name", "kind", "family", "dependencies", "domain")} for p in inv["projects"]],
                               "entities": [{k: e[k] for k in keep if k in e} for e in inv["entities"]], "problems": inv["problems"], "counts": inv["counts"]}
        (self.folder / "workspace-inventory.json").write_text(json.dumps(inv, indent=2), encoding="utf-8", newline="\n")
        sid = None
        title = f"Design Studio workspace ({pathlib.Path(inv['path']).parent.name if pathlib.Path(inv['path']).name == 'workspace' else pathlib.Path(inv['path']).name})"
        old = next((s for s in self.r["sources"] if s["title"] == title and s["status"] not in ("superseded", "withdrawn")), None)
        if not old or old["checksum"] != inv["fingerprint"]:
            if old:
                old["status"] = "superseded"
            sid = f"S{len(self.r['sources']) + 1}"
            secs = [{"loc": e["path"], "text": f"{e['native']} {e['name']}" + (f" ({e['displayName']})" if e.get("displayName") and e["displayName"] != e["name"] else "")
                     + (f"; domain {e['domain']}" if e.get("domain") else "") + (f"; refers to {', '.join(e['refs'][:8])}" if e.get("refs") else "")} for e in inv["entities"]]
            self.r["sources"].append({"id": sid, "title": title, "type": "Design Studio workspace", "origin": inv["path"], "version": f"r{1 + (int(old['version'][1:]) if old and old['version'][1:].isdigit() else 0)}",
                                      "received": _now()[:10], "checksum": inv["fingerprint"], "classification": "Internal", "status": "extracted", "sections": secs, "path": inv["path"]})
            if old:
                self._invalidate(f"Workspace baseline {title}")
        self._audit("import", "workspace", prev["fingerprint"] if prev else "none", inv["fingerprint"], f"{inv['counts']['projects']} projects, {inv['counts']['entities']} entities")
        c = inv["counts"]["byClass"]
        self._log(f"Imported the Design Studio workspace: {inv['counts']['projects']} projects, {inv['counts']['entities']} entities "
                  f"({c.get('product_spec', 0)} products, {c.get('cfs', 0)} CFS, {c.get('fulfillment_pattern', 0)} patterns). New work is now an incremental update.")
        return self.result(True, f"Workspace imported: {inv['counts']['projects']} projects, {inv['counts']['entities']} entities"
                           + (f", {len(inv['problems'])} structural problem(s)" if inv["problems"] else "") + ". spec.json now records new, changed and untouched entities.",
                           sourceId=sid, counts=inv["counts"], problems=inv["problems"])

    def t_compare_versions(self, kind: str, a: str, b: str) -> dict:
        """Read-only comparison: spec.json versions ('v1', 'v2', 'draft') or two versions of a source document (source ids)."""
        if kind == "spec":
            def get(v):
                if v == "draft":
                    return R.build_spec(self.r)[0]
                h = next((x for x in self.r["specHistory"] if f"v{x['version']}" == v), None)
                return h["spec"] if h else None
            sa, sb = get(a), get(b)
            if sa is None or sb is None:
                have = ", ".join(["draft"] + [f"v{x['version']}" for x in self.r["specHistory"]])
                return {"ok": False, "message": f"Unknown spec version; available: {have}.", "room": self.snapshot()}
            d = M.diff_spec(sa, sb)
        elif kind == "source":
            xa = next((s for s in self.r["sources"] if s["id"] == a), None); xb = next((s for s in self.r["sources"] if s["id"] == b), None)
            if not xa or not xb:
                return {"ok": False, "message": "Unknown source id.", "room": self.snapshot()}
            d = M.diff_sections(xa["sections"], xb["sections"])
        else:
            return {"ok": False, "message": "kind must be spec or source.", "room": self.snapshot()}
        n = len(d["added"]) + len(d["removed"]) + len(d["changed"])
        return {"ok": True, "message": f"{kind} {a} → {b}: {len(d['added'])} added, {len(d['removed'])} removed, {len(d['changed'])} changed." if n else f"{kind} {a} and {b} are the same.",
                "diff": d, "room": self.snapshot()}

    # ---- rework on a copy of the baseline -------------------------------
    def t_open_rework(self, reason: str, task_ids: list | None = None) -> dict:
        r = self.r
        if not R.has(r, "approver"):
            return self.result(False, "Only an approver can open a rework.")
        if not reason.strip():
            return self.result(False, "Say what the rework must fix.")
        if any(w["status"] == "open" for w in r["reworks"]):
            return self.result(False, "A rework is already open.")
        if r["baseline"]["status"] != "approved":
            return self.result(False, "Rework starts from an approved baseline; use the normal review flow before that.")
        tasks = {t["id"]: t for t in r["plan"]["tasks"]}
        bad = [x for x in task_ids or [] if x not in tasks]
        if bad or not task_ids:
            return self.result(False, f"Name the tasks to redo ({', '.join(tasks)}).")
        flow = nx.DiGraph(); flow.add_nodes_from(tasks)  # dependency → task: everything downstream of a reopened task is redone too
        flow.add_edges_from((d, t["id"]) for t in r["plan"]["tasks"] for d in t["deps"] if d in tasks)
        scope = set(task_ids).union(*(nx.descendants(flow, x) for x in task_ids))
        wid = f"RW-{len(r['reworks']) + 1}"
        snap = {k: r[k] for k in ("nodes", "edges", "findings", "plan", "baseline", "handoff", "artifacts", "interpretations")}
        d = self.folder / "rework" / wid; d.mkdir(parents=True, exist_ok=True)
        (d / "baseline-copy.json").write_text(json.dumps(snap, indent=2), encoding="utf-8", newline="\n")
        r["reworks"].append({"id": wid, "status": "open", "reason": reason.strip(), "tasks": sorted(scope), "openedBy": r["user"]["name"], "openedAt": _now(),
                             "baselineVersion": r["baseline"]["version"], "copy": f"rework/{wid}/baseline-copy.json",
                             "copySha": "sha256:" + hashlib.sha256(json.dumps(snap, sort_keys=True).encode()).hexdigest()[:16]})
        for t in r["plan"]["tasks"]:
            if t["id"] in scope:
                t.update(status="not_started", package="pending"); t.pop("manifest", None)
        r["handoff"]["validation"] = "not_run" if any(tasks[x]["capability"] == "scd-spec-handoff" for x in scope) else r["handoff"]["validation"]
        self._audit("open_rework", wid, f"baseline v{r['baseline']['version']}", "rework", reason.strip())
        self._log(f"Rework {wid} opened on a copy of baseline v{r['baseline']['version']}: tasks {', '.join(sorted(scope))} are redone. The approved baseline stays as it is until the rework is accepted.")
        return self.result(True, f"Rework {wid} opened for {', '.join(sorted(scope))}.")

    def t_close_rework(self, decision: str, rationale: str = "") -> dict:
        r = self.r
        w = next((x for x in r["reworks"] if x["status"] == "open"), None)
        if not w:
            return self.result(False, "No rework is open.")
        if not R.has(r, "approver"):
            return self.result(False, "Only an approver can close a rework.")
        if decision not in ("accept", "discard"):
            return self.result(False, "decision must be accept or discard.")
        if not rationale.strip():
            return self.result(False, "A rationale is required.")
        if decision == "accept":
            undone = [t["id"] for t in r["plan"]["tasks"] if t["id"] in w["tasks"] and t["status"] != "done"]
            if undone:
                return self.result(False, f"Finish and approve {', '.join(undone)} before accepting the rework.")
            w.update(status="accepted", closedBy=r["user"]["name"], closedAt=_now(), rationale=rationale.strip())
            r["baseline"]["status"] = "needs_rereview"
            r["handoff"].update(released=False, status="draft")
            msg = "Rework accepted. Approve the baseline again to publish a new spec version."
        else:
            snap = json.loads((self.folder / w["copy"]).read_text(encoding="utf-8"))
            r.update(snap)
            w.update(status="discarded", closedBy=r["user"]["name"], closedAt=_now(), rationale=rationale.strip())
            msg = f"Rework discarded; the room is back to baseline v{w['baselineVersion']} exactly as approved."
        self._audit(f"{decision}_rework", w["id"], "rework", w["status"], rationale.strip())
        self._log(msg)
        return self.result(True, msg)

    # ---- team working through git --------------------------------------
    def t_sync_room(self, resolve: str = "") -> dict:
        if not (R.has(self.r, "reviewer") or R.has(self.r, "approver")):
            return self.result(False, "You need a project role to share the room.")
        try:
            res = G.sync(self.folder, self.r["user"], resolve)
        except G.GitError as e:
            return self.result(False, f"Sync stopped: {e}")
        if hasattr(self, "_git"):
            del self._git
        fresh = Room(self.folder)  # reload: a pull may have brought a teammate's changes
        self.r = fresh.r
        if res["state"] == "conflict":
            return {"ok": False, "message": f"You and a teammate both changed {', '.join(res['files'])}. Keep your version or take theirs; audit entries from both sides are kept either way.",
                    "room": self.snapshot(), "conflict": res["files"]}
        # nothing is written after the push, so the working copy stays clean; git history records the sync itself
        msg = "Synced with the team repository." if res.get("pushed") else res.get("note", "Committed.")
        if res.get("merged"):
            msg += f" The conflict was resolved by keeping {'your' if resolve == 'ours' else 'their'} version; audit entries from both sides are kept."
        return {"ok": True, "message": msg, "room": self.snapshot(), "sync": res}

    def t_room_history(self, limit: int = 30) -> dict:
        rows = G.history(self.folder, limit)
        return {"ok": True, "message": f"{len(rows)} commit(s)." if rows else "This room is not in a git repository yet.", "room": self.snapshot(), "history": rows}

    def t_search_room(self, query: str, kinds: list | None = None, limit: int = 20) -> dict:
        from . import index
        if not query.strip():
            return {"ok": False, "message": "Give some words to search for.", "room": self.snapshot()}
        hits = index.search(self.folder, self.r, query, kinds, max(1, min(limit, 100)))
        return {"ok": True, "message": f"{len(hits)} match(es) for “{query}”.", "room": self.snapshot(), "hits": hits}

    # ---- people and roles ---------------------------------------------
    def t_update_roles(self, people: list, rationale: str = "") -> dict:
        r = self.r
        if not R.has(r, "approver"):
            return self.result(False, "Only an approver can change people and roles.")
        if not rationale.strip():
            return self.result(False, "Say why the people or roles change.")
        current = (RO.load(self.folder)[0] or {}).get("people", r["people"])
        why = RO.validate(people, r["user"], current)
        if why:
            return self.result(False, why)
        old = (r.get("roles") or {}).get("digest") or "none"
        doc = RO.write(self.folder, people, ((r.get("roles") or {}).get("version") or 0) + 1, r["user"]["name"])
        r["people"] = doc["people"]; r["roles"] = {k: doc[k] for k in ("version", "approvedBy", "approvedAt", "digest")}; r["rolesProblem"] = None
        self._audit("roles", "people", old, doc["digest"], rationale.strip())
        self._log(f"People and roles updated to version {doc['version']} by {r['user']['name']}.")
        return self.result(True, f"People and roles saved (version {doc['version']}).")

    # ---- project details -------------------------------------------
    def t_update_room(self, name: str = "", owner: str = "", description: str = "", lifecycle: str = "", participants: list | None = None,
                      jira_refs: list | None = None, release: str = "", workspace_baseline: str = "") -> dict:
        r = self.r
        if not R.has(r, "approver") and r["room"].get("owner") != r["user"]["name"]:
            return self.result(False, "Only the project owner or an approver can edit project details.")
        if lifecycle and lifecycle not in ("Draft", "Active", "On hold", "Closed"):
            return self.result(False, "Lifecycle must be Draft, Active, On hold or Closed.")
        changes = {k: v for k, v in {"name": name.strip(), "owner": owner.strip(), "description": description.strip(), "lifecycle": lifecycle,
                                      "release": release.strip(), "workspaceBaseline": workspace_baseline.strip()}.items() if v}
        if participants is not None:
            changes["participants"] = [str(p).strip() for p in participants if str(p).strip()]
        if jira_refs is not None:
            bad = [j for j in jira_refs if j.strip() and not __import__("re").match(r"^[A-Z][A-Z0-9]+-\d+$", j.strip())]
            if bad:
                return self.result(False, f"Not a Jira key: {', '.join(bad)} (expected e.g. SCD-104).")
            changes["jiraRefs"] = [j.strip() for j in jira_refs if j.strip()]
        if not changes:
            return self.result(False, "Nothing to change.")
        r["room"].update(changes)
        self._audit("edit", r["room"]["id"], "details", "details", ", ".join(sorted(changes)))
        self._log("Project details updated.")
        return self.result(True, "Project details saved.")

    def t_withdraw_source(self, source_id: str, rationale: str = "") -> dict:
        r = self.r
        src = next((x for x in r["sources"] if x["id"] == source_id), None)
        if not src:
            return self.result(False, f"Unknown source {source_id}.")
        if not rationale.strip():
            return self.result(False, "Say why the document is withdrawn.")
        if src["status"] == "withdrawn":
            return self.result(False, "Already withdrawn.")
        frm = src["status"]; src["status"] = "withdrawn"
        hit = 0
        for n in r["nodes"]:
            if n["ev"] and all(e.split("#")[0] == source_id for e in n["ev"]) and n["status"] not in ("rejected", "not_applicable"):
                n["status"] = "impacted"; hit += 1
        self._audit("withdraw", source_id, frm, "withdrawn", rationale)
        self._log(f"Withdrew {src['title']}. {hit} item(s) that relied only on it are impacted.")
        if hit:
            self._invalidate(f"Source {src['title']}")
        return self.result(True, f"Withdrew {src['title']}; {hit} item(s) need re-review.")

    # ---- live progress the assistant reports ------------------------
    def t_report_progress(self, kind: str, label: str, done: int, total: int, steps: list | None = None, detail: str = "") -> dict:
        if kind not in ("validating", "planning", "executing", "extracting"):
            return self.result(False, "kind must be validating, extracting, planning or executing.")
        if total < 1 or not 0 <= done <= total:
            return self.result(False, "done must be between 0 and total.")
        prev = self.r.get("progress") or {}
        self.r["progress"] = {"kind": kind, "label": label, "done": done, "total": total, "detail": detail, "status": "running",
                              "steps": [self._pstep(x) for x in (steps or []) if isinstance(x, dict)],
                              "started": prev.get("started") if prev.get("status") == "running" and prev.get("kind") == kind else _now(), "updated": _now()}
        return self.result(True, f"{label}: {done} of {total}.")

    @staticmethod
    def _pstep(x: dict) -> dict:
        """One progress step: label, state (running/in_progress/queued are read as active/pending) and an optional sub-line."""
        st = {"running": "active", "in_progress": "active", "queued": "pending", "complete": "done", "completed": "done"}.get(x.get("state"), x.get("state"))
        out = {"label": str(x.get("label", "")), "state": st if st in ("done", "active", "pending", "failed") else "pending"}
        if str(x.get("detail", "")).strip(): out["detail"] = str(x["detail"]).strip()[:300]
        return out

    # The steps of "process the documents end to end". The screen button sends one short request; the
    # assistant calls start_processing, which shows the run on the screens at once and returns these steps.
    PROCESS_STEPS = ["Read the documents", "Requirements and model", "Gap analysis", "Interpretation"]

    def t_start_processing(self, source_ids: list | None = None) -> dict:
        r = self.r
        current = [s for s in r["sources"] if s["status"] not in ("superseded", "withdrawn")]
        cited = {e.split("#")[0] for n in r["nodes"] for e in n.get("ev", [])}
        ids = [str(x) for x in (source_ids or [])]
        unknown = [x for x in ids if x not in {s["id"] for s in current}]
        if unknown:
            return self.result(False, f"Unknown or withdrawn source {', '.join(unknown)}.")
        todo = [s for s in current if s["id"] in ids] if ids else [s for s in current if s["id"] not in cited]
        if not todo:
            return self.result(False, "Every document already has proposed items. Pass source_ids to process one again.")
        unread = [s["id"] for s in todo if s["status"] == "registered"]
        names = ", ".join(s["id"] for s in todo)
        self.r["progress"] = {"kind": "extracting", "label": f"Processing {names}", "done": 0, "total": len(self.PROCESS_STEPS), "status": "running",
                              "detail": f"0 of {len(self.PROCESS_STEPS)} steps done. Reading {', '.join(s['title'] for s in todo)}.", "started": _now(), "updated": _now(),
                              "steps": [{"label": l, "state": "active" if i == 0 else "pending", **({"detail": "Reading the anchored sections"} if i == 0 else {})}
                                        for i, l in enumerate(self.PROCESS_STEPS)]}
        steps = [
            (f"First read {', '.join(unread)} with vision (no readable text): add their sections with add_source_sections. " if unread else "")
            + f"Call extract_sections for each of {names} to get the anchored sections; if a result is cut, use search_room for the rest.",
            "Requirements and model (scd-source-extraction, scd-service-modelling): get_ontology for allowed links, then propose_items with the "
            "requirements, decisions, assumptions and the Oracle SCD entities (product specifications, CFS, RFS, resources, fulfillment patterns, "
            "functions and systems) and the links between them. Every item cites its evidence as SOURCE#loc, copied exactly from the sections. "
            "Do not invent entities the documents do not name.",
            "Gap analysis (scd-gap-analysis): check_model, then propose_items(findings=...) for each ontology gap, conflict, ambiguity, missing "
            "mandatory setting and ownership gap: title, category, severity, plain-language explanation, owner (the room owner if nobody else fits), "
            "blocks, question, a suggested answer, evidence and affected items.",
            "Interpretation: propose_interpretation with the service flow and the decisions behind it.",
        ]
        guide = " ".join(f"{i + 1}) {t}" for i, t in enumerate(steps))
        guide += (f" After each step call report_progress(kind='extracting', label='Processing {names}', done=<steps finished>, total={len(steps)}, "
                  "detail='<n> of 4 steps done. <what is happening now>.', steps=[{label, state: done|active|pending, detail: one short line, "
                  "for example the counts found or what is being checked}]) so the screens follow along; call finish_progress at the end. Do not stop to ask the person: they review "
                  "everything on the screens. Finish with two lines on what waits for their review.")
        self._log(f"Assistant started processing {names}.")
        return self.result(True, f"Started processing {names}. Do these steps now: {guide}", sources=[s["id"] for s in todo], steps=steps)

    def t_finish_progress(self, summary: str = "", failed: bool = False) -> dict:
        p = self.r.get("progress")
        if not p or p.get("status") != "running":
            return self.result(False, "No activity is running.")
        # a plan run that stopped finishes as failed: the remaining steps stay queued, never ticked
        failed = failed or (p.get("kind") == "executing" and (self.r["plan"].get("run") or {}).get("status") == "stopped")
        if failed:
            p.update(status="failed", updated=_now(), detail=summary or p.get("detail", ""))
            for x in p["steps"]:
                x["state"] = "failed" if x["state"] == "active" else x["state"]
            self._log(summary or f"{p['label']} stopped.")
            return self.result(True, "Activity recorded as stopped.")
        p.update(status="done", done=p["total"], updated=_now(), detail=summary or p.get("detail", ""))
        for x in p["steps"]:
            x["state"] = "done" if x["state"] in ("active", "pending") else x["state"]
        self._log(summary or f"{p['label']} finished.")
        return self.result(True, "Activity finished.")

    # ---- plan runs ----------------------------------------------------
    def t_start_plan(self, mode: str = "full_auto") -> dict:
        r = self.r; p = r["plan"]
        if mode not in ("full_auto", "step"):
            return self.result(False, "mode must be full_auto or step.")
        if not p["tasks"]:
            return self.result(False, "There is no plan to start.")
        if p.get("run", {}).get("status") == "running":
            return self.result(False, "The plan is already running.")
        if p["status"] != "approved":
            why = R.plan_gate(r)
            if why:
                return self.result(False, " ".join(why))
            p.update(status="approved", approvedBy=r["user"]["name"], approvedAt=_now())
        elif not R.has(r, "approver"):
            return self.result(False, "You need the approver role.")
        packages = []
        if mode == "full_auto":
            # Start after a stopped run picks up where it failed, and covers evidence still waiting for approval
            for t in p["tasks"]:
                if t["status"] == "failed":
                    t["status"] = "not_started"; t["package"] = "pending"
                    self._audit("rework", t["id"], "failed", "not_started", "Reopened by Start after the run stopped.")
            if R.interps_confirmed(r):
                n = self._approve_pending("Approved with the Full Auto start of plan v%s." % p["version"])
                if n:
                    self._log(f"{n} evidence item{'s' if n != 1 else ''} approved with the start.")
            for t in p["tasks"]:
                if t["status"] != "done" and t["package"] != "approved":
                    self._freeze(t); packages.append(t["id"])
        p["run"] = {"mode": mode, "status": "running", "startedBy": r["user"]["name"], "startedAt": _now(), "packages": packages}
        self._audit("start", f"plan v{p['version']}", "approved", "running",
                    f"Explicit Start ({'Full Auto' if mode == 'full_auto' else 'step by step'})" + (f"; input packages {', '.join(packages)} approved" if packages else ""))
        self._log(f"Plan v{p['version']} started ({'Full Auto' if mode == 'full_auto' else 'step by step'}) by {r['user']['name']}.")
        return self.result(True, f"Plan v{p['version']} started.")

    def t_next_task(self) -> dict:
        r = self.r; p = r["plan"]; run = p.get("run") or {}
        if run.get("status") != "running":
            return self.result(False, "No plan run is active. A person starts it from the plan screen.")
        for t in p["tasks"]:
            if t["status"] == "running":
                return self.result(True, f"{t['id']} is running; submit its output first.", task=t)
        states = [(t, R.task_state(r, t)) for t in p["tasks"]]
        ready = [t for t, (st, _) in states if st == "ready"]
        if ready:
            t = ready[0]; t["status"] = "running"
            self._audit("run", t["id"], "ready", "running", "Full Auto" if run["mode"] == "full_auto" else None)
            self._log(f"{t['agent']} started {t['title']}.")
            return self.result(True, f"Run {t['id']}: {t['title']} with capability {t['capability']}.", task=t)
        if all(t["status"] == "done" for t in p["tasks"]):
            run.update(status="completed", finishedAt=_now())
            self._log(f"Resolution plan v{p['version']} completed.")
            return self.result(True, "All tasks are complete.", task=None)
        failed = [t for t in p["tasks"] if t["status"] == "failed"]
        if failed:  # nothing can move until a person starts again: end the run so the screens offer Start, not Continue
            run.update(status="stopped", stoppedAt=_now(), reason=f"{failed[0]['id']} failed")
            self._log(f"Run stopped: {failed[0]['id']} failed.")
            return self.result(True, f"The run is stopped: {failed[0]['id']} failed. A person presses Start (Full Auto) on the plan screen; it reopens {failed[0]['id']} and continues.", task=None)
        waiting = [f"{t['id']}: {why}" for t, (st, why) in states if st not in ("done", "ready")]
        return self.result(True, "No task can run now. " + " ".join(waiting), task=None)

    def t_request_plan_change(self, text: str) -> dict:
        p = self.r["plan"]
        if not text.strip():
            return self.result(False, "Describe the change first.")
        if p.get("run", {}).get("status") == "running":
            return self.result(False, "The plan is running; wait for it to finish or fail.")
        p.setdefault("changeRequests", []).append({"t": _now(), "actor": self.r["user"]["name"], "text": text.strip()})
        self._audit("request_change", f"plan v{p['version']}", p["status"], p["status"], text.strip())
        self._log("Plan change requested. The planning agent proposes a new version.")
        return self.result(True, "Change request recorded; the planning agent proposes a new plan version.")

    def t_regenerate_report(self) -> dict:
        rep = self.r.get("report") or {"version": 0}
        self.r["report"] = {"version": rep["version"] + 1, "generatedAt": _now(), "by": self.r["user"]["name"]}
        self._audit("regenerate", "report", f"v{rep['version']}", f"v{rep['version'] + 1}")
        self._log(f"Report regenerated (version {rep['version'] + 1}).")
        return self.result(True, f"Report regenerated (version {rep['version'] + 1}).")

    def t_validate_view(self, spec: dict) -> dict:
        errs = R.validate_view(spec)
        return {"ok": not errs, "message": " ".join(errs) or "View spec is valid.", "room": self.snapshot()}

    def t_save_view(self, spec: dict) -> dict:
        errs = R.validate_view(spec)
        if errs:
            return self.result(False, " ".join(errs))
        ViewSpec.model_validate(spec)  # the view contract (already checked against view.schema.json)
        self.r["views"].append({**spec, "id": f"V{len(self.r['views']) + 1}", "savedBy": self.r["user"]["name"]})
        self._log(f'Saved view "{spec["title"]}".')
        return self.result(True, "View saved to the project room.")
