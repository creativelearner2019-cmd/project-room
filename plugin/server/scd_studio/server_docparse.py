"""scd-docparse MCP server: local text extraction with location anchors. Optional companion to scd-studio.

Read-only; it reads files the person points at and returns sections. Nothing is uploaded anywhere.
"""
from __future__ import annotations

import json
import pathlib

from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult, TextContent

from . import __version__
from . import docparse

server = MCPServer(name="scd-docparse", version=__version__,
                   instructions="Extracts text with page, section, slide, sheet-row or diagram-element anchors from local documents. Pass the sections to scd-studio register_source or add_source_sections.")


@server.tool(description="Parse a local document (PDF, Word .docx, Excel .xlsx, PowerPoint .pptx, Visio .vsdx, draw.io, Markdown, HTML, CSV, JSON, YAML, XML) "
                         "into sections with location anchors, plus diagram links (from → to) for Visio and draw.io. Images and scanned PDFs need the host AI's vision.",
             meta={"ui": {"visibility": ["model"]}})
def parse_document(path: str, max_sections: int = 400) -> CallToolResult:
    f = pathlib.Path(path).expanduser()
    if not f.is_file():
        out = {"ok": False, "message": f"{f} is not a file."}
    else:
        res = docparse.parse(f)
        total = len(res["sections"])
        res["sections"] = res["sections"][:max(1, max_sections)]
        out = {"ok": bool(res["sections"]), "message": f"{res['type']}: {total} section(s), {len(res['links'])} diagram link(s)"
               + (f"; returned the first {len(res['sections'])}" if total > len(res["sections"]) else "") + (". " + " ".join(res["warnings"]) if res["warnings"] else "."), **res}
    return CallToolResult(content=[TextContent(type="text", text=json.dumps(out)[:200000])], structured_content=out)


def main() -> None:
    server.run("stdio")


if __name__ == "__main__":
    main()
