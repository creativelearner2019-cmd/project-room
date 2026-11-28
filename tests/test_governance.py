"""Governance: the licence policy refuses copyleft (GPL, AGPL, SSPL, BUSL), and the SBOM is valid CycloneDX 1.5 and
covers the npm runtime dependencies bundled into the screens as well as the Python server."""
import json
import pathlib
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools" / "governance"))
import licenses  # noqa: E402
import sbom  # noqa: E402


def main():
    cases = {"MIT": "allowed", "Apache-2.0": "allowed", "BSD-3-Clause": "allowed", "ISC": "allowed", "MIT OR Apache-2.0": "allowed",
             "GPL-3.0-only": "denied", "GPL-2.0-or-later": "denied", "AGPL-3.0": "denied", "GNU Affero General Public License v3": "denied",
             "SSPL-1.0": "denied", "Server Side Public License": "denied", "BUSL-1.1": "denied", "Business Source License 1.1": "denied",
             "LGPL-2.1": "review", "UNLICENSED": "denied", "Some Custom Licence": "unknown"}
    for lic, want in cases.items():
        assert licenses.verdict(lic) == want, (lic, licenses.verdict(lic), want)
    print(f"licence policy: {len(cases)} cases (copyleft GPL/AGPL, SSPL and BUSL refused)")

    out = pathlib.Path(tempfile.mkdtemp()) / "sbom.json"
    sys.argv = ["sbom.py", str(out)]; sbom.main()
    doc = json.loads(out.read_text())
    from cyclonedx.schema import SchemaVersion
    from cyclonedx.validation.json import JsonStrictValidator
    err = JsonStrictValidator(SchemaVersion.V1_5).validate_str(out.read_text())
    assert err is None, err
    comps = {(c.get("group", "") + "/" + c["name"]).lstrip("/"): c for c in doc["components"]}
    for name in ["preact", "cytoscape", "@xyflow/react", "@dagrejs/dagre", "@modelcontextprotocol/ext-apps", "ajv", "zod"]:
        assert comps[name]["scope"] == "required" and comps[name]["purl"].startswith("pkg:npm/"), name
    assert comps["react"]["scope"] == "excluded"
    for name in ["mcp", "jsonschema", "pydantic", "networkx", "pdfplumber", "lxml"]:
        assert comps[name]["scope"] == "required" and comps[name]["purl"].startswith("pkg:pypi/"), name
    assert comps["vite"]["scope"] == "excluded"
    print("SBOM: valid CycloneDX 1.5; npm runtime and Python runtime components are listed as shipped")


if __name__ == "__main__":
    main()
    print("PASS")
