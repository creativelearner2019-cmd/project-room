"""Licence policy check over the server's installed runtime dependency closure (and the optional extras).

Allowed: permissive licences. Refused: strong copyleft and non-open licences. Unknown licences fail until they
are reviewed and listed in licence-exceptions.json with a reason. Exit code 1 on any violation.
"""
from __future__ import annotations

import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import deps  # noqa: E402

ALLOW = [r"\bMIT\b", r"\bBSD\b", r"BSD-[23]-Clause", r"Apache", r"\bISC\b", r"Python Software Foundation", r"\bPSF\b", r"MPL-2\.0|Mozilla Public License 2\.0",
         r"\bUnlicense\b", r"\bCC0\b", r"Zlib", r"HPND", r"Historical Permission Notice"]
DENY = [r"\bA?GPL", r"GNU General Public", r"GNU Affero", r"SSPL", r"Commons Clause", r"BUSL|Business Source", r"Proprietary", r"\bCC-BY-NC"]


def verdict(lic: str) -> str:
    if any(re.search(p, lic, re.I) for p in DENY) and not re.search(r"\bLGPL|Lesser General", lic, re.I):
        return "denied"
    if re.search(r"\bLGPL|Lesser General", lic, re.I):
        return "review"  # weak copyleft: allowed for unmodified dynamic use, needs a recorded review
    if any(re.search(p, lic, re.I) for p in ALLOW):
        return "allowed"
    return "unknown"


def main() -> int:
    exc_file = pathlib.Path(__file__).with_name("licence-exceptions.json")
    exceptions = json.loads(exc_file.read_text()) if exc_file.exists() else {}
    rows, bad = [], 0
    for scope, roots in (("runtime", deps.direct()), ("optional", deps.optional())):
        for v in sorted(deps.closure(roots).values(), key=lambda v: v["name"].lower()):
            if v["version"] is None:
                rows.append((scope, v["name"], "-", "not installed", "skipped")); continue
            vd = verdict(v["licence"])
            if vd != "allowed" and v["name"].lower() in exceptions:
                vd = f"accepted: {exceptions[v['name'].lower()]}"
            bad += vd in ("denied", "unknown", "review")
            rows.append((scope, v["name"], v["version"], v["licence"], vd))
    w = max(len(r[1]) for r in rows)
    for r in rows:
        print(f"{r[0]:9} {r[1]:{w}} {r[2]:10} {r[3][:48]:48} {r[4]}")
    print(f"\n{len(rows)} packages; {bad} need attention." if bad else f"\n{len(rows)} packages; all licences are allowed.")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
