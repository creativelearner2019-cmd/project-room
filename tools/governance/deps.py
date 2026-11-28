"""Resolve the installed runtime dependency closure of the scd-studio server from package metadata (offline)."""
from __future__ import annotations

import importlib.metadata as md
import pathlib
import re
import sys
import tomllib

ROOT = pathlib.Path(__file__).resolve().parents[2]


def _name(req: str) -> str:
    return re.split(r"[\s<>=!~;\[(]", req.strip(), maxsplit=1)[0].lower().replace("_", "-")


def _applies(req: str) -> bool:
    """Evaluate the environment marker of a requirement for this interpreter (extras are not installed)."""
    if ";" not in req:
        return True
    marker = req.split(";", 1)[1]
    if "extra" in marker:
        return False
    try:
        from packaging.markers import Marker  # usually present; fall back to keeping the requirement
        return Marker(marker).evaluate()
    except Exception:  # noqa: BLE001
        return "sys_platform == \"win32\"" not in marker and "platform_system == \"Windows\"" not in marker


def direct() -> list[str]:
    p = tomllib.loads((ROOT / "plugin" / "server" / "pyproject.toml").read_text())["project"]
    return [_name(x) for x in p["dependencies"]]


def optional() -> list[str]:
    p = tomllib.loads((ROOT / "plugin" / "server" / "pyproject.toml").read_text())["project"]
    return [_name(x) for v in p.get("optional-dependencies", {}).values() for x in v]


def licence(dist: md.Distribution) -> str:
    m = dist.metadata
    expr = m.get("License-Expression")
    if expr:
        return expr.strip()
    classifiers = [c.split("::")[-1].strip() for c in m.get_all("Classifier") or [] if c.startswith("License ::")]
    text = (m.get("License") or "").strip()
    if classifiers:
        return " OR ".join(sorted(set(classifiers)))
    return text.splitlines()[0][:80] if text else "UNKNOWN"


def closure(roots: list[str]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    todo = list(roots)
    while todo:
        n = todo.pop()
        if n in out:
            continue
        try:
            d = md.distribution(n)
        except md.PackageNotFoundError:
            out[n] = {"name": n, "version": None, "licence": "NOT INSTALLED", "requires": []}
            continue
        reqs = sorted({_name(r) for r in (d.requires or []) if _applies(r)})
        out[n] = {"name": d.metadata["Name"], "version": d.version, "licence": licence(d), "requires": reqs}
        todo += reqs
    return out


if __name__ == "__main__":
    for k, v in sorted(closure(direct()).items()):
        print(f"{v['name']}=={v['version']}  [{v['licence']}]")
    sys.exit(0)
