"""Licence policy over everything the plugin ships:

  Python  the server's installed runtime dependency closure and optional extras; licences from pip-licenses
          (package metadata and classifiers), falling back to the metadata walk in deps.py when it is absent
  npm     the screens' production dependencies (bundled into every screen); licences from license-checker

Allowed: permissive licences. Refused: copyleft (GPL, AGPL, LGPL without a recorded review), SSPL, BUSL,
Commons Clause and non-open licences. Unknown licences fail until reviewed and listed in licence-exceptions.json
with a reason. Exit code 1 on any violation.

Run: python3 tools/governance/licenses.py          (needs pip-licenses, and npm ci --prefix web for the npm part)
"""
from __future__ import annotations

import json
import pathlib
import re
import shutil
import subprocess
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import deps  # noqa: E402

ROOT = deps.ROOT
ALLOW = [r"\bMIT\b", r"\bBSD\b", r"BSD-[23]-Clause", r"0BSD", r"Apache", r"\bISC\b", r"Python Software Foundation", r"\bPSF\b", r"MPL-2\.0|Mozilla Public License 2\.0",
         r"\bUnlicense\b", r"\bCC0\b", r"Zlib", r"HPND", r"Historical Permission Notice", r"BlueOak"]
DENY = [r"\bA?GPL", r"GNU General Public", r"GNU Affero", r"SSPL|Server Side Public", r"Commons Clause", r"BUSL|Business Source", r"Proprietary", r"\bCC-BY-NC", r"UNLICENSED"]


def verdict(lic: str) -> str:
    if re.search(r"\bLGPL|Lesser General", lic, re.I):
        return "review"  # weak copyleft: only with a recorded review in licence-exceptions.json
    if any(re.search(p, lic, re.I) for p in DENY):
        return "denied"
    if any(re.search(p, lic, re.I) for p in ALLOW):
        return "allowed"
    return "unknown"


def python_rows() -> list[tuple[str, str, str, str]]:
    run, opt = deps.closure(deps.direct()), deps.closure(deps.optional())
    names = sorted({v["name"] for v in list(run.values()) + list(opt.values()) if v["version"]})
    lic = {}
    if shutil.which("pip-licenses"):
        out = subprocess.run(["pip-licenses", "--format=json", "--from=mixed", "--packages", *names], capture_output=True, text=True, check=True).stdout
        lic = {x["Name"].lower(): x["License"] for x in json.loads(out)}
    rows = []
    for scope, cl in (("python", run), ("python-opt", {k: v for k, v in opt.items() if k not in run})):
        for v in sorted(cl.values(), key=lambda v: v["name"].lower()):
            if v["version"] is None:
                rows.append((scope, v["name"], "-", "not installed")); continue
            rows.append((scope, v["name"], v["version"], lic.get(v["name"].lower()) or v["licence"]))
    return rows


def npm_rows() -> list[tuple[str, str, str, str]]:
    web = ROOT / "web"
    if not (web / "node_modules").exists():
        sys.exit("web/node_modules is missing: run `npm ci --prefix web` first.")
    out = subprocess.run(["npx", "--no-install", "license-checker", "--production", "--json", "--start", str(web)], capture_output=True, text=True, check=True, cwd=web).stdout
    me = json.loads((web / "package.json").read_text())["name"]
    rows = []
    for key, v in sorted(json.loads(out).items()):
        name, _, version = key.rpartition("@")
        if name == me:
            continue  # this project (Apache-2.0)
        lic = v.get("licenses"); lic = " OR ".join(lic) if isinstance(lic, list) else str(lic)
        rows.append(("npm", name, version, lic))
    return rows


def main() -> int:
    exc_file = pathlib.Path(__file__).with_name("licence-exceptions.json")
    exceptions = json.loads(exc_file.read_text()) if exc_file.exists() else {}
    rows, bad = [], 0
    for scope, name, version, lic in python_rows() + npm_rows():
        if version == "-":
            rows.append((scope, name, version, lic, "skipped")); continue
        vd = verdict(lic)
        if vd != "allowed" and name.lower() in exceptions:
            vd = f"accepted: {exceptions[name.lower()]}"
        bad += vd in ("denied", "unknown", "review")
        rows.append((scope, name, version, lic, vd))
    w = max(len(r[1]) for r in rows)
    for r in rows:
        print(f"{r[0]:10} {r[1]:{w}} {r[2]:12} {r[3][:48]:48} {r[4]}")
    n_py, n_npm = sum(r[0].startswith("python") for r in rows), sum(r[0] == "npm" for r in rows)
    print(f"\n{len(rows)} packages ({n_py} Python, {n_npm} npm); " + (f"{bad} need attention." if bad else "all licences are allowed."))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
