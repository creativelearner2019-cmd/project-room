"""Check every project room's audit log in the repository: each entry's hash verifies, and compared with a base
revision (for example the target branch of a pull request) no entry was removed or changed.

Run: python3 tools/governance/check_audit.py [--base origin/main]
"""
from __future__ import annotations

import argparse
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "plugin" / "server"))
from scd_studio.gitsync import verify_audit  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser(); ap.add_argument("--base", default=""); ap.add_argument("root", nargs="?", default=str(ROOT))
    a = ap.parse_args(); root = pathlib.Path(a.root)
    bad = 0; logs = [p for p in root.rglob("audit.jsonl") if not any(x in p.parts for x in ("node_modules", ".git", ".trash"))]
    for log in logs:
        problems = verify_audit(log.read_text().splitlines())
        if a.base:
            rel = log.relative_to(root).as_posix()
            old = subprocess.run(["git", "show", f"{a.base}:{rel}"], cwd=root, capture_output=True, text=True)
            if old.returncode == 0:
                now = set(log.read_text().splitlines())
                gone = [x for x in old.stdout.splitlines() if x.strip() and x not in now]
                if gone:
                    problems.append(f"{len(gone)} entr{'y' if len(gone) == 1 else 'ies'} removed or changed since {a.base}")
        for p in problems:
            print(f"{log.relative_to(root)}: {p}")
        bad += bool(problems)
    print(f"Audit check: {len(logs)} log(s), {bad} with problems.")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
