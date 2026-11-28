"""CycloneDX 1.5 SBOM for the plugin: the server's installed runtime dependency closure (Python), optional
extras, build-time tools, and the screens (no runtime JavaScript dependencies). Offline; standard library only.

Run: python3 tools/governance/sbom.py [out.json]   (default dist/sbom.cdx.json)
"""
from __future__ import annotations

import datetime as dt
import json
import pathlib
import subprocess
import sys
import uuid

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import deps  # noqa: E402

ROOT = deps.ROOT


def comp(v: dict, scope: str = "required") -> dict:
    c = {"type": "library", "bom-ref": f"pkg:pypi/{v['name'].lower()}@{v['version']}", "name": v["name"], "version": v["version"] or "unknown",
         "scope": scope, "purl": f"pkg:pypi/{v['name'].lower()}@{v['version']}"}
    lic = v["licence"]
    if lic and lic not in ("UNKNOWN", "NOT INSTALLED"):
        c["licenses"] = [{"expression": lic}] if any(x in lic for x in (" OR ", " AND ", " WITH ")) or lic.replace("-", "").replace(".", "").isalnum() else [{"license": {"name": lic}}]
    return c


def main() -> None:
    plugin = json.loads((ROOT / "plugin" / "plugin.json").read_text())
    run = deps.closure(deps.direct())
    opt = {k: v for k, v in deps.closure(deps.optional()).items() if k not in run}
    tsc = subprocess.run(["tsc", "-v"], capture_output=True, text=True).stdout.strip().split()[-1] if subprocess.run(["which", "tsc"], capture_output=True).returncode == 0 else "unknown"
    me = f"pkg:generic/{plugin['name']}@{plugin['version']}"
    bom = {"bomFormat": "CycloneDX", "specVersion": "1.5", "serialNumber": f"urn:uuid:{uuid.uuid4()}", "version": 1,
           "metadata": {"timestamp": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
                        "tools": {"components": [{"type": "application", "name": "telecom-design-studio sbom.py", "version": "1.0"}]},
                        "component": {"type": "application", "bom-ref": me, "name": plugin["name"], "version": plugin["version"],
                                      "licenses": [{"license": {"id": plugin.get("license", "Apache-2.0")}}], "description": plugin.get("description", "")}},
           "components": [comp(v) for v in sorted(run.values(), key=lambda v: v["name"].lower())]
           + [comp(v, "optional") for v in sorted(opt.values(), key=lambda v: v["name"].lower())]
           + [{"type": "application", "bom-ref": f"pkg:npm/typescript@{tsc}", "name": "typescript", "version": tsc, "scope": "excluded",
               "purl": f"pkg:npm/typescript@{tsc}", "description": "Build-time compiler for the screens; not shipped.", "licenses": [{"license": {"id": "Apache-2.0"}}]}],
           "dependencies": [{"ref": me, "dependsOn": [f"pkg:pypi/{run[n]['name'].lower()}@{run[n]['version']}" for n in deps.direct() if n in run]}]
           + [{"ref": f"pkg:pypi/{v['name'].lower()}@{v['version']}", "dependsOn": [f"pkg:pypi/{run[x]['name'].lower()}@{run[x]['version']}" for x in v["requires"] if x in run]} for v in run.values()]}
    out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist" / "sbom.cdx.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(bom, indent=2))
    print(f"SBOM: {len(run)} runtime, {len(opt)} optional, 1 build-time component(s) -> {out.relative_to(ROOT) if out.is_relative_to(ROOT) else out}")


if __name__ == "__main__":
    main()
