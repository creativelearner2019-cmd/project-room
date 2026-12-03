"""Generate every distribution format from the one Agent Plugins 1.0.0 source in plugin/.

Usage: python3 tools/export_targets.py            (writes dist/)

The Agent Plugin is the only thing you edit. Everything below is generated, so skills, the
server and the screens are never maintained twice.

dist/
  agent-plugin/        Agent Plugins 1.0.0 clients (Codex, VS Code, Cursor, Copilot, ...)
  claude/              Claude Code, Cowork and claude.ai: a marketplace plus an upload zip
  claude-desktop/      Claude Desktop chat: an .mcpb bundle (shows the MCP App screens)
  mcp-only/            Any MCP client without plugin support: server config + skills + AGENTS.md
  no-mcp/              Apps without MCP: the static dashboard and the skills as plain instructions
"""
import json
import pathlib
import re
import shutil
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = ROOT / "plugin"
DIST = ROOT / "dist"
IGNORE = shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store", "build", "*.egg-info")

COMMANDS = {
    "room-new": ("Create a project room for a telecom design initiative", "Create a project room for: $ARGUMENTS. Ask for the purpose and scope (OSM COM, SOM, UIM, Network Inventory, ASAP) if missing."),
    "ingest": ("Register and extract source documents into the project room", "Register and extract these sources into the active project room: $ARGUMENTS"),
    "review-queue": ("Open the review queue", "Open the review queue for the active project room."),
    "graph": ("Open the knowledge graph", "Open the knowledge graph explorer for the active project room."),
    "readiness": ("Explain what blocks the project room and who can unblock it", "What blocks the active project room, and who can unblock each item? Open the project room screen."),
    "plan": ("Propose the execution plan", "Propose the execution plan for the active project room and open the plan board."),
    "handoff": ("Open the handoff and explain the remaining gates", "Open the handoff screen and explain the remaining gates for the active project room."),
}
GUARD = '''"""Claude hook: stop direct edits to governed room files. Only the scd-studio server writes them."""
import json, pathlib, sys
data = json.load(sys.stdin)
path = str((data.get("tool_input") or {}).get("file_path") or (data.get("tool_input") or {}).get("path") or "")
norm = path.replace("\\\\", "/")
p = pathlib.Path(norm)
in_room = any(a.name in ("handoff", "manifests", "specs", "rework") and (a.parent / "room.json").exists() for a in p.parents)
if path.endswith(("audit.jsonl", "room.json", "roles.json")) or in_room or (p.name == ".gitattributes" and (p.parent / "room.json").exists()):
    print("Blocked: project-room files change only through the scd-studio tools, so every change is audited.", file=sys.stderr)
    sys.exit(2)
sys.exit(0)
'''


def manifest() -> dict:
    return json.loads((SRC / "plugin.json").read_text())


def server_cfg(name: str = "scd-studio") -> dict:
    return json.loads((SRC / "mcp.json").read_text())["mcpServers"][name]


def servers() -> dict:
    return json.loads((SRC / "mcp.json").read_text())["mcpServers"]


def skills() -> list[tuple[str, str, str]]:
    out = []
    for d in sorted((SRC / "skills").iterdir()):
        text = (d / "SKILL.md").read_text()
        desc = re.search(r"^description: (.*)$", text, re.M).group(1)
        out.append((d.name, desc, re.sub(r"^---\n.*?\n---\n", "", text, flags=re.S).strip()))
    return out


def zipdir(folder: pathlib.Path, dest: pathlib.Path, inner: str = "") -> None:
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(folder.rglob("*")):
            if f.is_file():
                z.write(f, str(pathlib.Path(inner) / f.relative_to(folder)))


CODEX_INSTALL = """# Install in Codex (CLI or app)

Tested with codex-cli 0.172.0. The plugin is a portable Agent Plugins package (`{name}/plugin.json`, `mcp.json`, `skills/`);
this folder is also a local marketplace (`.agents/plugins/marketplace.json`).

1. Install the prerequisites: [uv](https://github.com/astral-sh/uv) on the PATH (it starts the MCP servers and, on first
   start, installs their Python dependencies into its cache; after that they run offline), and the Codex CLI
   (`npm i -g @openai/codex`) or the Codex app.
2. Copy or unzip this folder somewhere permanent, for example `~/plugins/scd-developer-assistant/`
   (`{name}-{version}.zip` holds the plugin folder; keep `.agents/` next to it).
3. Register the folder as a marketplace:

       codex plugin marketplace add ~/plugins/scd-developer-assistant

4. Install and enable the plugin:

       codex plugin add {name}@{name}-marketplace

   Codex copies it to `~/.codex/plugins/cache/{name}-marketplace/{name}/{version}/` and enables it in `~/.codex/config.toml`.
   In the CLI, `/plugins` shows it under the marketplace's tab.
5. Check the MCP servers: `codex mcp list` shows `scd-studio`, `scd-docparse` and `scd-workspace` started with
   `uvx --from <plugin cache>/server …`. Rooms are kept in Codex's plugin data folder (`SCD_ROOMS_DIR`).
6. Start a new Codex session and ask, for example, "Open the project room". The first start of each server takes a
   minute while uv installs its dependencies.

Notes
- Approvals (answer, review, approve plan, baseline, release …) are app-only tools: they appear only on the MCP App
  screens. A client that does not render MCP Apps can propose, read and search, but people approve on the screens
  (Claude Desktop, or another MCP Apps host) — this is deliberate.
- Identity: the servers act as the OS login (or `SCD_USER`). Add your login to a room's people list to decide.
- Update: `codex plugin marketplace upgrade {name}-marketplace` after replacing the folder; remove with
  `codex plugin remove {name}@{name}-marketplace`.
"""


def agent_plugin(m: dict) -> None:
    out = DIST / "agent-plugin" / m["name"]
    shutil.copytree(SRC, out, ignore=IGNORE)
    zipdir(out, DIST / "agent-plugin" / f"{m['name']}-{m['version']}.zip", m["name"])
    # a local marketplace around the plugin, for clients that install from marketplaces (Codex: codex plugin marketplace add)
    mk = DIST / "agent-plugin" / ".agents" / "plugins"; mk.mkdir(parents=True, exist_ok=True)
    (mk / "marketplace.json").write_text(json.dumps({"name": f"{m['name']}-marketplace", "interface": {"displayName": "SCD Developer Assistant"},
        "plugins": [{"name": m["name"], "displayName": "SCD Developer Assistant", "source": {"source": "local", "path": f"./{m['name']}"}, "description": m["description"],
                     "policy": {"installation": "AVAILABLE", "authentication": "ON_INSTALL"}, "category": "Productivity"}]}, indent=2) + "\n")
    (DIST / "agent-plugin" / "INSTALL-codex.md").write_text(CODEX_INSTALL.format(name=m["name"], version=m["version"]))


def claude(m: dict) -> None:
    """Claude plugin: .claude-plugin/plugin.json, .mcp.json, skills/, commands/, hooks/."""
    mk = DIST / "claude" / f"{m['name']}-marketplace"
    p = mk / "plugins" / m["name"]
    shutil.copytree(SRC / "skills", p / "skills", ignore=IGNORE)
    shutil.copytree(SRC / "server", p / "server", ignore=IGNORE)
    shutil.copytree(SRC / "assets", p / "assets", ignore=IGNORE)
    shutil.copy(SRC / "README.md", p / "README.md")
    (p / ".claude-plugin").mkdir(parents=True)
    keep = {k: m[k] for k in ("name", "version", "description", "license", "keywords", "homepage", "repository", "author") if k in m}
    # claude.ai shows the slug title-cased ("Scd developer assistant") unless displayName is set
    keep = {"name": keep["name"], "displayName": "SCD Developer Assistant", **keep}
    (p / ".claude-plugin" / "plugin.json").write_text(json.dumps(keep, indent=2))
    sub = lambda v: v.replace("${PLUGIN_ROOT}", "${CLAUDE_PLUGIN_ROOT}").replace("${PLUGIN_DATA}", "${CLAUDE_PLUGIN_DATA}")  # noqa: E731
    # SCD_LAUNCHER marks the Claude plugin's scd-studio, which steps aside inside Claude Desktop when the
    # SCD Developer Assistant extension is installed (scd_studio/coexist.py), so the app has one copy of the tools
    claude_env = {"scd-studio": {"SCD_LAUNCHER": "claude-plugin"}}
    (p / ".mcp.json").write_text(json.dumps({"mcpServers": {n: {"command": s["command"], "args": [sub(a) for a in s.get("args", [])],
        **({"env": {**{k: sub(v) for k, v in s.get("env", {}).items()}, **claude_env.get(n, {})}} if s.get("env") or n in claude_env else {})}
        for n, s in servers().items()}}, indent=2))
    (p / "commands").mkdir()
    for name, (desc, body) in COMMANDS.items():
        (p / "commands" / f"{name}.md").write_text(f"---\ndescription: {desc}\n---\n\n{body}\n")
    (p / "scripts").mkdir()
    (p / "scripts" / "guard.py").write_text(GUARD)
    (p / "hooks").mkdir()
    (p / "hooks" / "hooks.json").write_text(json.dumps({"hooks": {"PreToolUse": [{"matcher": "Write|Edit|MultiEdit",
        "hooks": [{"type": "command", "command": "python3 \"${CLAUDE_PLUGIN_ROOT}/scripts/guard.py\""}]}]}}, indent=2))
    (mk / ".claude-plugin").mkdir(parents=True)
    (mk / ".claude-plugin" / "marketplace.json").write_text(json.dumps({
        "name": f"{m['name']}-marketplace", "description": "Telecom design workspace plugins", "owner": {"name": "SCD Developer Assistant maintainers"},
        "plugins": [{"name": m["name"], "displayName": "SCD Developer Assistant", "source": f"./plugins/{m['name']}", "description": m["description"][:160]}]}, indent=2))
    zipdir(p, DIST / "claude" / f"{m['name']}-{m['version']}-claude-upload.zip")


def claude_desktop(m: dict) -> None:
    """MCPB bundle (manifest_version 0.4, server type uv) so Claude Desktop chat runs the server and shows the screens."""
    b = DIST / "claude-desktop" / "bundle"
    shutil.copytree(SRC / "server" / "scd_studio", b / "scd_studio", ignore=IGNORE)
    shutil.copy(SRC / "server" / "pyproject.toml", b / "pyproject.toml")
    shutil.copy(SRC / "assets" / "icon.png", b / "icon.png")
    (b / "main.py").write_text("from scd_studio.server import main\n\nmain()\n")
    (b / "manifest.json").write_text(json.dumps({
        "manifest_version": "0.4", "name": m["name"], "display_name": "SCD Developer Assistant", "version": m["version"],
        "description": "Governed telecom design project rooms with review, planning and spec.json handoff screens.",
        "author": m.get("author", {"name": "SCD Developer Assistant maintainers"}), "icon": "icon.png", "license": m.get("license", ""), "keywords": m.get("keywords", []),
        "server": {"type": "uv", "entry_point": "main.py", "mcp_config": {
            "command": "uv", "args": ["run", "--directory", "${__dirname}", "main.py"], "env": {"SCD_ROOMS_DIR": "${user_config.rooms_dir}", "SCD_USER_NAME": "${user_config.user_name}"}}},
        "user_config": {"rooms_dir": {"type": "directory", "title": "Project rooms folder",
                                      "description": "Where project rooms are stored. Use a git repository to share rooms with your team.",
                                      "required": False, "default": "${DOCUMENTS}/telecom-rooms"},
                        "user_name": {"type": "string", "title": "Your name",
                                      "description": "Your name in new project rooms and on the git commits when you sync. Leave empty to use your computer account's full name.",
                                      "required": False}},
        "compatibility": {"platforms": ["darwin", "win32", "linux"], "runtimes": {"python": ">=3.11"}}}, indent=2))
    zipdir(b, DIST / "claude-desktop" / f"{m['name']}-{m['version']}.mcpb")


def mcp_only(m: dict) -> None:
    """For MCP clients without plugin support: one config block, the skills folder, and AGENTS.md."""
    out = DIST / "mcp-only"
    shutil.copytree(SRC / "skills", out / "skills", ignore=IGNORE)
    shutil.copytree(SRC / "server", out / "server", ignore=IGNORE)
    cfg = {n: {"command": s["command"], "args": [a.replace("${PLUGIN_ROOT}", "<ABSOLUTE PATH TO THIS FOLDER>") for a in s.get("args", [])],
               **({"env": {"SCD_ROOMS_DIR": "<ABSOLUTE PATH FOR PROJECT ROOMS>"}} if s.get("env") else {})} for n, s in servers().items()}
    (out / "mcp-servers.json").write_text(json.dumps({"mcpServers": cfg}, indent=2))
    lines = [f"# {m['name']} — instructions for AI agents", "",
             "This project uses the scd-studio MCP server (see mcp-servers.json; scd-docparse and scd-workspace are optional read-only companions) and the skills in `skills/`.",
             "Read the skill whose description matches the task before acting.", "", "| Skill | Use when |", "|---|---|"]
    lines += [f"| [`{n}`](skills/{n}/SKILL.md) | {d} |" for n, d, _ in skills()]
    lines += ["", "## Rules", "", "- You propose; people decide. Approval, release and risk-acceptance tools exist only on the app screens.",
              "- Call `get_room` before stating status. Never present proposed or draft content as approved.",
              "- Every proposed item needs evidence (`SOURCE_ID#loc`) or a rationale."]
    (out / "AGENTS.md").write_text("\n".join(lines) + "\n")


def no_mcp(m: dict) -> None:
    """Apps without MCP: the static dashboard plus every skill as one instruction file to paste or attach."""
    out = DIST / "no-mcp"
    out.mkdir(parents=True)
    dash = ROOT / "web" / "dist" / "dashboard.html"
    if dash.exists():
        shutil.copy(dash, out / "dashboard.html")
    parts = [f"# {m['name']} — combined instructions", "",
             "Without the MCP server there are no project-room tools: keep findings, decisions and approvals in your own tracker,",
             "and treat every result as a draft until a person approves it.", ""]
    for n, d, body in skills():
        parts += [f"## {n}", "", f"*Use when:* {d}", "", body, ""]
    (out / "instructions.md").write_text("\n".join(parts))


def main() -> None:
    m = manifest()
    if DIST.exists():
        shutil.rmtree(DIST)
    for fn in (agent_plugin, claude, claude_desktop, mcp_only, no_mcp):
        fn(m)
    for f in sorted(DIST.rglob("*.zip")) + sorted(DIST.rglob("*.mcpb")):
        print(f.relative_to(ROOT))


if __name__ == "__main__":
    main()
