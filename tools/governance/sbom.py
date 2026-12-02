"""CycloneDX SBOM for the plugin, from the CycloneDX tools themselves:

  Python  cyclonedx-py (cyclonedx-bom) over the installed environment, kept to the server's runtime dependency
          closure (scope required) and its optional extras (scope optional)
  npm     cyclonedx-npm over the screens' production dependencies (scope required: they are bundled into every
          screen). React packages that npm installs as peer dependencies are recorded as excluded: the build aliases
          them to Preact, so they are not shipped.
  build   the build and test tools (Vite, TypeScript, Vitest, Playwright …) as excluded

Run: python3 tools/governance/sbom.py [out.json]   (default dist/sbom.cdx.json; needs cyclonedx-bom, npm ci --prefix web)
"""
from __future__ import annotations

import json
import pathlib
import subprocess
import sys
import tempfile
import uuid

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import deps  # noqa: E402

ROOT = deps.ROOT
NOT_SHIPPED = {"react", "react-dom", "scheduler"}  # aliased to preact/compat by web/vite.config.ts


def _norm(n: str) -> str:
    return n.lower().replace("_", "-")


def python_part(tmp: pathlib.Path) -> tuple[list, list]:
    out = tmp / "py.json"
    subprocess.run([sys.executable, "-m", "cyclonedx_py", "environment", "--of", "JSON", "--sv", "1.5", "--output-reproducible", "-o", str(out), sys.executable],
                   check=True, capture_output=True, text=True)
    bom = json.loads(out.read_text())
    run, opt = deps.closure(deps.direct()), deps.closure(deps.optional())
    keep = {_norm(v["name"]): "required" for v in run.values() if v["version"]} | {_norm(v["name"]): "optional" for k, v in opt.items() if v["version"] and k not in run}
    comps = []
    for c in bom.get("components", []):
        scope = keep.get(_norm(c["name"]))
        if scope:
            comps.append({**c, "scope": scope})
    refs = {c["bom-ref"] for c in comps}
    dep = [{"ref": d["ref"], "dependsOn": [x for x in d.get("dependsOn", []) if x in refs]} for d in bom.get("dependencies", []) if d["ref"] in refs]
    return comps, dep


def npm_part(tmp: pathlib.Path) -> tuple[list, list, list]:
    web = ROOT / "web"; out = tmp / "npm.json"
    subprocess.run(["npx", "--no-install", "cyclonedx-npm", "--omit", "dev", "--output-format", "JSON", "--spec-version", "1.5", "--output-reproducible",
                    "--output-file", str(out)], check=True, capture_output=True, text=True, cwd=web)
    bom = json.loads(out.read_text())
    comps = []
    def walk(cs):
        for c in cs:
            shipped = bool(c.get("group")) or c["name"] not in NOT_SHIPPED  # "react" itself, not "@xyflow/react"
            comps.append({k: v for k, v in c.items() if k != "components"} | {"scope": "required" if shipped else "excluded",
                         **({} if shipped else {"description": "npm peer dependency; the build aliases it to Preact (preact/compat), so it is not shipped."})})
            walk(c.get("components", []))
    walk(bom.get("components", []))
    root_ref = bom["metadata"]["component"]["bom-ref"]
    refs = {c["bom-ref"] for c in comps}
    dep = [{"ref": d["ref"], "dependsOn": [x for x in d.get("dependsOn", []) if x in refs]} for d in bom.get("dependencies", []) if d["ref"] in refs]
    direct = next((d.get("dependsOn", []) for d in bom.get("dependencies", []) if d["ref"] == root_ref), [])
    return comps, dep, [x for x in direct if x in refs]


def build_tools() -> list:
    pkg = json.loads((ROOT / "web" / "package.json").read_text())
    out = []
    for name in sorted(pkg.get("devDependencies", {})):
        try:
            v = json.loads((ROOT / "web" / "node_modules" / name / "package.json").read_text())
        except FileNotFoundError:
            continue
        lic = v.get("license") if isinstance(v.get("license"), str) else None
        out.append({"type": "library", "bom-ref": f"build:pkg:npm/{name}@{v['version']}", "name": name, "version": v["version"], "scope": "excluded",
                    "purl": f"pkg:npm/{name.replace('@', '%40')}@{v['version']}", "description": "Build or test tool; not shipped.", **({"licenses": [{"expression": lic}]} if lic else {})})
    for name in ("playwright", "datamodel-code-generator", "pip-licenses", "cyclonedx-bom"):
        v = deps.closure([name]).get(name)
        if v and v["version"]:
            out.append({"type": "library", "bom-ref": f"build:pkg:pypi/{name}@{v['version']}", "name": v["name"], "version": v["version"], "scope": "excluded",
                        "purl": f"pkg:pypi/{name}@{v['version']}", "description": "Build or test tool; not shipped.", "licenses": [{"expression": v["licence"]}] if " " not in v["licence"] else [{"license": {"name": v["licence"]}}]})
    return out


def main() -> None:
    plugin = json.loads((ROOT / "plugin" / "plugin.json").read_text())
    me = f"pkg:generic/{plugin['name']}@{plugin['version']}"
    with tempfile.TemporaryDirectory() as t:
        tmp = pathlib.Path(t)
        py, py_dep = python_part(tmp)
        npm, npm_dep, npm_direct = npm_part(tmp)
    run = deps.closure(deps.direct())
    py_direct = [c["bom-ref"] for c in py if _norm(c["name"]) in {_norm(run[n]["name"]) for n in deps.direct() if n in run}]
    bom = {"bomFormat": "CycloneDX", "specVersion": "1.5", "serialNumber": f"urn:uuid:{uuid.uuid4()}", "version": 1,
           "metadata": {"tools": {"components": [{"type": "application", "name": "cyclonedx-py"}, {"type": "application", "name": "cyclonedx-npm"},
                                                 {"type": "application", "name": "scd-developer-assistant sbom.py", "version": "2.0"}]},
                        "component": {"type": "application", "bom-ref": me, "name": plugin["name"], "version": plugin["version"],
                                      "licenses": [{"license": {"id": plugin.get("license", "Apache-2.0")}}], "description": plugin.get("description", "")}},
           "components": py + npm + build_tools(),
           "dependencies": [{"ref": me, "dependsOn": py_direct + npm_direct}] + py_dep + npm_dep}
    out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist" / "sbom.cdx.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(bom, indent=2) + "\n")
    shipped_npm = sum(c["scope"] == "required" for c in npm)
    print(f"SBOM: {sum(c['scope'] == 'required' for c in py)} Python runtime, {sum(c['scope'] == 'optional' for c in py)} optional, "
          f"{shipped_npm} npm runtime (bundled in the screens), {len(npm) - shipped_npm} npm not shipped, {len(build_tools())} build tools -> "
          f"{out.relative_to(ROOT) if out.is_relative_to(ROOT) else out}")


if __name__ == "__main__":
    main()
