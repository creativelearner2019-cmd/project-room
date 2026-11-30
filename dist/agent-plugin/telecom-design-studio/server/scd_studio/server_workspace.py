"""scd-workspace MCP server: reads an existing Oracle Communications Design Studio workspace. Optional companion to scd-studio.

Read-only. Inventories projects and native entities, maps them to SCD ontology classes, and checks the
workspace structure (flat layout, root files, builder order, descriptor dependencies, schema bundles).
"""
from __future__ import annotations

import json

from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult, TextContent

from . import __version__
from . import model as M
from . import workspace as WS

server = MCPServer(name="scd-workspace", version=__version__,
                   instructions="Reads Design Studio workspaces (OSM, UIM, Network Inventory, ASAP). To use one as a project's baseline, call scd-studio import_workspace with the same path.")


def _out(d: dict) -> CallToolResult:
    return CallToolResult(content=[TextContent(type="text", text=json.dumps(d)[:200000])], structured_content=d)


@server.tool(description="Inventory a Design Studio workspace: projects (family, descriptor, dependencies), native entities (products, CFS, fulfillment patterns, functions, systems, service specs, orchestration and task entities) "
                         "with their SCD ontology class, and structural problems. path: the output root, the workspace folder, or one project.",
             meta={"ui": {"visibility": ["model"]}})
def read_workspace(path: str, entity_class: str = "", limit: int = 500) -> CallToolResult:
    try:
        inv = WS.read_workspace(path)
    except (FileNotFoundError, ValueError, PermissionError) as e:
        return _out({"ok": False, "message": str(e)})
    ents = [e for e in inv["entities"] if not entity_class or e["class"] == entity_class or e["native"] == entity_class]
    inv["entities"] = ents[:max(1, limit)]
    by_class = ", ".join(f"{v} {M.CLASSES[k]['label'].lower()}" for k, v in inv["counts"]["byClass"].items())  # Python 3.11: no nested same quotes
    return _out({"ok": True, "message": f"{inv['counts']['projects']} projects, {inv['counts']['entities']} entities ({by_class})"
                 + (f"; {len(inv['problems'])} structural problem(s)." if inv["problems"] else "; structure is valid."), **inv})


@server.tool(description="Check only the workspace structure against the Design Studio workspace contract (flat layout, required root files, builder order, descriptor dependencies, schema bundles).",
             meta={"ui": {"visibility": ["model"]}})
def check_workspace(path: str) -> CallToolResult:
    try:
        inv = WS.read_workspace(path)
    except (FileNotFoundError, ValueError, PermissionError) as e:
        return _out({"ok": False, "message": str(e)})
    return _out({"ok": not inv["problems"], "message": "Structure is valid." if not inv["problems"] else f"{len(inv['problems'])} problem(s).", "problems": inv["problems"], "counts": inv["counts"]})


def main() -> None:
    server.run("stdio")


if __name__ == "__main__":
    main()
