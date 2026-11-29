"""Approved people and roles for a project room (roles.json).

The host's signed-in identity (SCD_USER, else the OS login) is mapped to a person here. The file carries a
digest, and every approved version of it is recorded in the room's audit log; a roles.json whose digest does
not match the last audited one was changed outside the app, so nobody gets roles until an approver fixes it.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import pathlib

from . import validation as VAL
from .contracts import RolesDoc

ROLES = ["viewer", "reviewer", "approver", "release_authority", "technical_lead"]
FILE = "roles.json"


def digest(people: list[dict], version: int) -> str:
    canon = json.dumps({"version": version, "people": sorted(({"id": p["id"], "name": p["name"], "logins": sorted(p.get("logins", [])),
                                                                "roles": sorted(p.get("roles", []))} for p in people), key=lambda p: p["id"])},
                       sort_keys=True, separators=(",", ":"))
    return "sha256:" + hashlib.sha256(canon.encode()).hexdigest()[:24]


def _audited_digest(folder: pathlib.Path) -> str | None:
    f = folder / "audit.jsonl"
    last = None
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                continue
            if e.get("action") == "roles":
                last = e.get("to")
    return last


def load(folder: pathlib.Path) -> tuple[dict | None, str | None]:
    """(roles document, problem). None, None when the room has no roles.json yet."""
    f = folder / FILE
    if not f.exists():
        return None, None
    try:
        doc = json.loads(f.read_text(encoding="utf-8"))
        people, version = doc["people"], int(doc["version"])
    except (json.JSONDecodeError, KeyError, TypeError, ValueError):
        return None, "roles.json cannot be read."
    bad = VAL.errors("roles", doc)
    if bad:
        return doc, f"roles.json does not match its schema ({bad[0]})."
    d = digest(people, version)
    if d != doc.get("digest"):
        return doc, "roles.json was edited outside the app (its digest does not match its content)."
    if _audited_digest(folder) != d:
        return doc, "roles.json does not match the last approved version in the audit log."
    return doc, None


def validate(people: list, me: dict, current: list[dict]) -> str | None:
    if not isinstance(people, list) or not people:
        return "The people list cannot be empty."
    ids, logins = set(), set()
    for p in people:
        if not isinstance(p, dict) or not str(p.get("id", "")).strip() or not str(p.get("name", "")).strip():
            return "Every person needs an id and a name."
        if p["id"] in ids:
            return f"Person id {p['id']} is used twice."
        ids.add(p["id"])
        bad = [x for x in p.get("roles", []) if x not in ROLES]
        if bad:
            return f"Unknown role {', '.join(bad)} (allowed: {', '.join(ROLES)})."
        for login in p.get("logins", []):
            if login in logins:
                return f"Login {login} belongs to two people."
            logins.add(login)
    if not any("approver" in p.get("roles", []) for p in people):
        return "Keep at least one approver."
    mine_before = next((p for p in current if p["id"] == me["id"]), None)
    mine_after = next((p for p in people if p["id"] == me["id"]), None)
    if mine_before and (not mine_after or sorted(mine_after.get("roles", [])) != sorted(mine_before.get("roles", []))
                        or sorted(mine_after.get("logins", [])) != sorted(mine_before.get("logins", []))):
        return "You cannot change your own roles or logins; another approver must."
    return None


def write(folder: pathlib.Path, people: list[dict], version: int, by: str) -> dict:
    clean = [{"id": p["id"].strip(), "name": p["name"].strip(), "logins": sorted({x.strip() for x in p.get("logins", []) if x.strip()}),
              "roles": [r for r in ROLES if r in p.get("roles", [])]} for p in people]
    doc = {"format": "scd-roles/1.0", "version": version, "approvedBy": by, "approvedAt": dt.datetime.now().replace(microsecond=0).isoformat(),
           "people": clean, "digest": digest(clean, version)}
    doc = RolesDoc.model_validate(doc).model_dump()  # the roles.json contract
    (folder / FILE).write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8", newline="\n")
    return doc
