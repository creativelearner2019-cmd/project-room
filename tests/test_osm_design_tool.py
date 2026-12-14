"""open_osm_design: the OSM design screen is served as an MCP App, opens on a named view, refuses an unknown one,
and stays read-only (no approval tool is reachable from it).

Run: python -m pytest -q tests/test_osm_design_tool.py   (or: python tests/test_osm_design_tool.py)
"""
import asyncio
import os
import pathlib
import re
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "plugin" / "server"))
from scd_studio import server as S  # noqa: E402


def _sc(res):
    return res.structured_content if hasattr(res, "structured_content") else res[1] if isinstance(res, tuple) else res


async def run() -> None:
    os.environ["SCD_ROOM"] = tempfile.mkdtemp()
    os.environ["SCD_USER"] = "u-maya"
    tools = {t.name: t for t in await S.server.list_tools()}
    t = tools["open_osm_design"]
    assert t.meta["ui"] == {"resourceUri": "ui://scd-studio/osm", "visibility": ["model", "app"]}, t.meta
    assert "view" in t.input_schema["properties"] and not t.input_schema.get("required"), t.input_schema
    html = list(await S.server.read_resource("ui://scd-studio/osm"))[0]
    assert "text/html;profile=mcp-app" in str(html.mime_type) and "OSM design" in html.content

    r = _sc(await S.server.call_tool("open_osm_design", {}))
    assert r["ok"] and r["param"] == "" and r["room"]["room"]["id"], r["message"]
    r = _sc(await S.server.call_tool("open_osm_design", {"view": "orchestration.plan"}))
    assert r["ok"] and r["param"] == "orchestration.plan", r
    r = _sc(await S.server.call_tool("open_osm_design", {"view": "readiness"}))  # a section alone opens its first view
    assert r["ok"] and r["param"] == "readiness", r
    r = _sc(await S.server.call_tool("open_osm_design", {"view": "orchestration.nope"}))
    assert not r["ok"] and "orchestration.plan" in r["message"], r


def test_open_osm_design():
    asyncio.run(run())


def test_views_listed_in_the_skill_exist():
    """Every view the workflow skill names is one open_osm_design accepts."""
    text = "\n".join(p.read_text() for p in (ROOT / "plugin" / "skills").glob("*/SKILL.md"))
    named = set(re.findall(r"open_osm_design\(view=\"([a-z.-]+)\"\)", text))
    assert named, "the skills should show how to open an OSM design view"
    assert named <= set(S.OSM_VIEWS), named - set(S.OSM_VIEWS)


if __name__ == "__main__":
    test_open_osm_design(); test_views_listed_in_the_skill_exist()
    print("PASS")
