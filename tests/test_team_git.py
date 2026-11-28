"""Team working through git and the approved roles file, with two people sharing one room through a bare repository.

Run: python tests/test_team_git.py   (needs git)
"""
import asyncio
import json
import os
import pathlib
import subprocess
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "plugin" / "server"))
from scd_studio import gitsync as G, roles as RO, server as S  # noqa: E402


def _sc(res):
    return res.structured_content if hasattr(res, "structured_content") else res[1] if isinstance(res, tuple) else res


def git(cwd, *a):
    return subprocess.run(["git", *a], cwd=cwd, capture_output=True, text=True, check=True).stdout


async def run() -> list[str]:
    log: list[str] = []
    base = pathlib.Path(tempfile.mkdtemp())
    git(base, "init", "--bare", "-q", "-b", "main", "origin.git")
    for who in ("a", "b"):
        git(base, "clone", "-q", str(base / "origin.git"), who)

    async def call(room, user, _tool, **args):
        os.environ.update(SCD_ROOM=str(room), SCD_USER=user, SCD_ROOMS_DIR=str(base / "rooms"))
        r = _sc(await S.server.call_tool(_tool, args))
        log.append(f"{'OK ' if r['ok'] else 'NO '} [{room.parent.name}] {_tool} -> {r['message'][:150]}")
        return r

    A, B = base / "a" / "northstar", base / "b" / "northstar"
    # roles.json is adopted on first load and audited
    r = await call(A, "u-maya", "get_room")
    assert (A / "roles.json").exists() and r["room"]["roles"]["version"] == 1 and r["room"]["git"]["repo"]
    assert not (await call(A, "u-maya", "update_roles", people=r["room"]["people"], rationale=""))["ok"]
    me_up = [dict(p, roles=p["roles"] + ["technical_lead"]) if p["id"] == "u-maya" else p for p in r["room"]["people"]]
    assert "own roles" in (await call(A, "u-maya", "update_roles", people=me_up, rationale="x"))["message"]
    people = r["room"]["people"] + [{"id": "u-ravi", "name": "Ravi Kumar", "logins": ["ravi"], "roles": ["reviewer"]}]
    up = await call(A, "u-maya", "update_roles", people=people, rationale="Ravi joins as reviewer")
    assert up["ok"] and up["room"]["roles"]["version"] == 2
    assert (await call(A, "ravi", "get_room"))["room"]["user"]["roles"] == ["reviewer"]           # login maps to the person

    # full-text search through the SQLite index (rebuilt from room.json, ignored by git)
    s = await call(A, "u-maya", "search_room", query="customer managed routers")
    assert s["ok"] and s["hits"] and any(h["kind"] == "section" for h in s["hits"]) and (A / ".index.sqlite").exists()
    assert ".index.sqlite" in (A / ".gitignore").read_text() if (A / ".gitignore").exists() else True

    # first sync publishes the room
    s1 = await call(A, "u-maya", "sync_room")
    assert s1["ok"] and s1["sync"]["pushed"] and (A / ".gitattributes").read_text().startswith("audit.jsonl merge=union")
    tracked = git(A, "ls-files")
    assert {"roles.json", ".gitattributes", "audit.jsonl", "room.json"} <= set(tracked.split()) and ".index.sqlite" not in tracked
    git(base / "b", "pull", "-q")
    assert (await call(B, "u-lena", "get_room"))["room"]["roles"]["version"] == 2

    # both change the room concurrently; B syncs second and hits a conflict on room.json
    await call(A, "u-maya", "answer_question", finding_id="FD-3", answer="Skip configuration for customer-managed routers.")
    assert (await call(A, "u-maya", "sync_room"))["sync"]["pushed"]
    await call(B, "u-maya", "answer_question", finding_id="FD-4", answer="Hold the order and notify operations.")
    c = await call(B, "u-maya", "sync_room")
    assert not c["ok"] and "northstar/room.json" in c["conflict"]
    m = await call(B, "u-maya", "sync_room", resolve="theirs")
    assert m["ok"] and m["sync"]["pushed"]
    audit = (B / "audit.jsonl").read_text()
    assert "Skip configuration for customer-managed routers." in audit and "Hold the order and notify operations." in audit   # both sides' entries kept
    assert not G.verify_audit(audit.splitlines())
    room_b = (await call(B, "u-maya", "get_room"))["room"]
    fd = {f["id"]: f["status"] for f in room_b["findings"]}
    assert fd["FD-3"] == "resolved" and fd["FD-4"] == "open"            # took theirs: B's answer is not applied, but it stays in the audit log
    assert any(a.get("rationale") == "Hold the order and notify operations." for a in room_b["audit"])
    log.append("conflict resolved by taking theirs; both answers remain in the merged audit log")
    assert (await call(A, "u-maya", "sync_room"))["ok"] and "Hold the order" in (A / "audit.jsonl").read_text()

    # the audit log cannot be rewritten: an edited line is refused at commit time
    lines = (A / "audit.jsonl").read_text().splitlines()
    e = json.loads(lines[1]); e["rationale"] = "rewritten"; lines[1] = json.dumps(e)
    (A / "audit.jsonl").write_text("\n".join(lines) + "\n")
    t = await call(A, "u-maya", "sync_room")
    assert not t["ok"] and "altered" in t["message"]
    git(A, "checkout", "--", "audit.jsonl")

    # roles.json edited by hand: nobody keeps any role until it is restored
    doc = json.loads((A / "roles.json").read_text())
    doc["people"].append({"id": "u-mallory", "name": "Mallory", "logins": ["mallory"], "roles": ["approver", "release_authority"]})
    (A / "roles.json").write_text(json.dumps(doc))
    bad = await call(A, "mallory", "get_room")
    assert bad["room"]["rolesProblem"] and bad["room"]["user"]["roles"] == []
    assert not (await call(A, "u-maya", "approve_plan"))["ok"]
    git(A, "checkout", "--", "roles.json")
    assert (await call(A, "u-maya", "get_room"))["room"]["rolesProblem"] is None

    # automatic commits after each change, and history
    os.environ["SCD_GIT_AUTOCOMMIT"] = "1"
    before = git(A, "rev-list", "--count", "HEAD").strip()
    await call(A, "u-maya", "answer_question", finding_id="FD-5", answer="Use the CPE model list from procurement.")
    os.environ.pop("SCD_GIT_AUTOCOMMIT")
    assert int(git(A, "rev-list", "--count", "HEAD")) == int(before) + 1
    h = await call(A, "u-maya", "room_history", limit=10)
    assert h["history"][0]["message"].startswith("answer FD-5") and h["history"][0]["author"] == "Maya Devlin"
    log.append(f"history: {[x['message'][:40] for x in h['history'][:4]]}")
    # signed commits (SCD_GIT_SIGN=1) with a throwaway key, when gpg is available
    import shutil
    if shutil.which("gpg"):
        home = base / "gnupg"; home.mkdir(mode=0o700)
        env = {**os.environ, "GNUPGHOME": str(home)}
        subprocess.run(["gpg", "--batch", "--passphrase", "", "--quick-gen-key", "Maya Devlin <maya@example.test>", "ed25519", "sign", "1d"], env=env, check=True, capture_output=True)
        os.environ["GNUPGHOME"] = str(home); os.environ["SCD_GIT_SIGN"] = "1"
        git(A, "config", "user.signingkey", "maya@example.test"); git(A, "config", "gpg.format", "openpgp")
        await call(A, "u-maya", "answer_question", finding_id="FD-2", answer="Access is ready when the line test passes.")
        assert (await call(A, "u-maya", "sync_room"))["ok"]
        os.environ.pop("SCD_GIT_SIGN")
        top = (await call(A, "u-maya", "room_history", limit=1))["history"][0]
        assert top["signed"] and top["verified"], top
        log.append(f"signed commit {top['commit']}")
    assert RO.digest(json.loads((A / "roles.json").read_text())["people"], 2) == json.loads((A / "roles.json").read_text())["digest"]
    return log


def test_team_git():
    asyncio.run(run())


if __name__ == "__main__":
    for line in asyncio.run(run()):
        print(line)
    print("PASS")
