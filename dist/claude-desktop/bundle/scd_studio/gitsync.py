"""Team working through git: each person runs locally; a room folder inside a git repository is shared by
committing, pulling and pushing to the team's own git server.

Merge rules (written to the room's .gitattributes):
  audit.jsonl  merge=union   both sides' audit entries are always kept — the log stays append-only
  room.json    -merge        concurrent changes conflict; a person keeps theirs or takes the other side
  roles.json   -merge        same
Before every commit the audit log is checked against the last commit: no entry may be removed or changed, and
every entry's hash must verify. Commits can be signed (SCD_GIT_SIGN=1) and made automatically after each
change (SCD_GIT_AUTOCOMMIT=1).
"""
from __future__ import annotations

import hashlib
import json
import os
import pathlib
import subprocess

ATTRS = "audit.jsonl merge=union\nroom.json -merge\nroles.json -merge\n"
# Uploaded documents stay on the computer they were uploaded on: only the room (its items, findings, audit log and
# each document's record with checksum and extracted sections) is shared through git.
IGNORE = ".index.sqlite\n*.tmp\n# uploaded documents stay with the person who uploaded them\nsources/\n# local copies of downloaded artifacts\nexports/\n"


class GitError(Exception):
    pass


def _git(folder: pathlib.Path, *args: str, check: bool = True, env: dict | None = None) -> subprocess.CompletedProcess:
    res = subprocess.run(["git", *args], cwd=folder, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120, env={**os.environ, **(env or {})})
    if check and res.returncode != 0:
        raise GitError((res.stderr or res.stdout).strip().splitlines()[-1] if (res.stderr or res.stdout).strip() else f"git {args[0]} failed")
    return res


def repo_root(folder: pathlib.Path) -> pathlib.Path | None:
    try:
        return pathlib.Path(_git(folder, "rev-parse", "--show-toplevel").stdout.strip())
    except (GitError, FileNotFoundError):
        return None


def prepare(folder: pathlib.Path) -> None:
    """Write the merge rules and ignore list for the room folder."""
    (folder / ".gitattributes").write_text(ATTRS, encoding="utf-8", newline="\n")
    (folder / ".gitignore").write_text(IGNORE, encoding="utf-8", newline="\n")


def verify_audit(lines: list[str]) -> list[str]:
    """Every entry's hash verifies and points at an entry in the log (a union merge interleaves branches, so the
    chain is a tree, not a single line)."""
    problems, hashes, entries = [], set(), []
    for i, line in enumerate(lines, 1):
        if not line.strip():
            continue
        try:
            e = json.loads(line)
        except json.JSONDecodeError:
            problems.append(f"line {i} is not JSON"); continue
        h = e.pop("hash", None)
        if hashlib.sha256(json.dumps(e, sort_keys=True).encode()).hexdigest()[:16] != h:
            problems.append(f"line {i} ({e.get('id')}) was altered: its hash does not verify")
        hashes.add(h); entries.append((i, e))
    for i, e in entries:
        if e.get("prev") not in hashes and e.get("prev") != "genesis" and i != entries[0][0]:
            problems.append(f"line {i} ({e.get('id')}) points at an entry that is not in the log")
    return problems


def append_only(folder: pathlib.Path) -> list[str]:
    """Compare audit.jsonl with the last commit: nothing removed or changed, and every hash verifies."""
    now = (folder / "audit.jsonl").read_text(encoding="utf-8").splitlines() if (folder / "audit.jsonl").exists() else []
    problems = verify_audit(now)
    res = _git(folder, "show", "HEAD:./audit.jsonl", check=False)
    if res.returncode == 0:
        before = set(res.stdout.splitlines())
        missing = [x for x in before if x.strip() and x not in set(now)]
        if missing:
            problems.append(f"{len(missing)} audit entr{'y was' if len(missing) == 1 else 'ies were'} removed or changed since the last commit")
    return problems


def _identity(folder: pathlib.Path, person: dict) -> dict:
    """The author is always the person acting in the room; the committer (and signing key) is the machine's
    git identity when one is configured, otherwise the same person."""
    login = (person.get("logins") or [person.get("id", "user")])[0]
    env = {"GIT_AUTHOR_NAME": person.get("name", login), "GIT_AUTHOR_EMAIL": f"{login}@scd-studio.local"}
    if not _git(folder, "config", "user.name", check=False).stdout.strip():
        env.update(GIT_COMMITTER_NAME=env["GIT_AUTHOR_NAME"], GIT_COMMITTER_EMAIL=env["GIT_AUTHOR_EMAIL"])
    return env


def commit(folder: pathlib.Path, message: str, person: dict, sign: bool | None = None) -> str | None:
    """Commit the room folder. Returns the commit id, or None when nothing changed."""
    if repo_root(folder) is None:
        raise GitError("The room folder is not inside a git repository.")
    prepare(folder)
    problems = append_only(folder)
    if problems:
        raise GitError("Audit log check failed: " + "; ".join(problems[:3]))
    _git(folder, "rm", "-r", "--cached", "--ignore-unmatch", "--quiet", "--", "sources")  # stop sharing uploads committed before this rule; the files stay on disk
    _git(folder, "add", "--", ".")
    if _git(folder, "diff", "--cached", "--quiet", "--", ".", check=False).returncode == 0:
        return None
    sign = (os.environ.get("SCD_GIT_SIGN") == "1") if sign is None else sign
    env = _identity(folder, person)
    # Commit what is staged, so the removal of uploads from git above is kept (a commit with a pathspec would take
    # files as they are on disk and share them again). If something outside this room is staged too, leave it out.
    outside = [f for f in _git(folder, "diff", "--cached", "--name-only", "--relative", check=False).stdout.splitlines() if f.startswith("../")]
    others = _git(folder, "diff", "--cached", "--name-only", check=False).stdout.splitlines()
    mine = set(_git(folder, "diff", "--cached", "--name-only", "--", ".", check=False).stdout.splitlines())
    if outside or any(f not in mine for f in others):
        _git(folder, "commit", *(["-S"] if sign else []), "-m", message, "--", ".", env=env)
    else:
        _git(folder, "commit", *(["-S"] if sign else []), "-m", message, env=env)
    return _git(folder, "rev-parse", "--short", "HEAD").stdout.strip()


def status(folder: pathlib.Path) -> dict:
    root = repo_root(folder)
    if root is None:
        return {"repo": False}
    branch = _git(folder, "rev-parse", "--abbrev-ref", "HEAD", check=False).stdout.strip()
    remote = _git(folder, "remote", check=False).stdout.split()
    dirty = bool(_git(folder, "status", "--porcelain", "--", ".", check=False).stdout.strip())
    ahead = behind = None
    if remote and _git(folder, "rev-parse", "--abbrev-ref", "@{u}", check=False).returncode == 0:
        counts = _git(folder, "rev-list", "--left-right", "--count", "HEAD...@{u}", check=False).stdout.split()
        if len(counts) == 2:
            ahead, behind = int(counts[0]), int(counts[1])
    conflicted = [x for x in _git(folder, "diff", "--name-only", "--diff-filter=U", check=False).stdout.split() if x]
    return {"repo": True, "root": str(root), "branch": branch, "remote": remote[0] if remote else None, "uncommitted": dirty,
            "ahead": ahead, "behind": behind, "conflicted": conflicted}


def history(folder: pathlib.Path, limit: int = 30) -> list[dict]:
    if repo_root(folder) is None:
        return []
    out = _git(folder, "log", f"-{limit}", "--format=%h%x1f%an%x1f%aI%x1f%G?%x1f%s", "--", ".", check=False).stdout
    rows = []
    for line in out.splitlines():
        c, a, t, g, s = (line.split("\x1f") + [""] * 5)[:5]
        raw = _git(folder, "cat-file", "commit", c, check=False).stdout
        rows.append({"commit": c, "author": a, "at": t, "message": s,
                     "signed": "\ngpgsig " in raw,               # carries a signature
                     "verified": g in ("G", "U")})               # and git can verify it with the keys configured here
    return rows


def sync(folder: pathlib.Path, person: dict, resolve: str = "") -> dict:
    """Commit, pull (merge) and push. A conflict on room.json or roles.json stops the sync until a person keeps
    their version ("ours") or takes the other side ("theirs"); audit entries from both sides are always kept."""
    st = status(folder)
    if not st["repo"]:
        raise GitError("The room folder is not inside a git repository.")
    if st["conflicted"]:
        if resolve not in ("ours", "theirs"):
            return {"state": "conflict", "files": st["conflicted"]}
        for f in st["conflicted"]:
            rel = os.path.relpath(pathlib.Path(st["root"]) / f, folder)
            if pathlib.Path(rel).name == "audit.jsonl":
                continue
            _git(folder, "checkout", f"--{resolve}", "--", rel)
            _git(folder, "add", "--", rel)
        problems = verify_audit((folder / "audit.jsonl").read_text(encoding="utf-8").splitlines()) if (folder / "audit.jsonl").exists() else []
        if problems:
            raise GitError("Audit log check failed after the merge: " + "; ".join(problems[:3]))
        _git(folder, "commit", "--no-edit", env=_identity(folder, person))
        merged = True
    else:
        commit(folder, f"Room changes by {person.get('name')}", person)
        merged = False
    if not st["remote"]:
        return {"state": "committed", "pushed": False, "merged": merged, "note": "No remote is configured; the changes are committed locally."}
    has_upstream = _git(folder, "rev-parse", "--abbrev-ref", "@{u}", check=False).returncode == 0
    if has_upstream and not merged:
        pull = _git(folder, "pull", "--no-rebase", "--no-edit", check=False, env=_identity(folder, person))
        if pull.returncode != 0:
            conflicted = [x for x in _git(folder, "diff", "--name-only", "--diff-filter=U", check=False).stdout.split() if x]
            if conflicted:
                return {"state": "conflict", "files": conflicted}
            raise GitError((pull.stderr or pull.stdout).strip().splitlines()[-1])
        problems = verify_audit((folder / "audit.jsonl").read_text(encoding="utf-8").splitlines()) if (folder / "audit.jsonl").exists() else []
        if problems:
            raise GitError("Audit log check failed after pulling: " + "; ".join(problems[:3]))
    push = _git(folder, "push", *([] if has_upstream else ["-u", st["remote"], st["branch"]]), check=False)
    if push.returncode != 0:
        raise GitError((push.stderr or push.stdout).strip().splitlines()[-1])
    return {"state": "synced", "pushed": True, "merged": merged}
