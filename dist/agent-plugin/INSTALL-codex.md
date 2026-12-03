# Install in Codex (CLI or app)

Tested with codex-cli 0.172.0. The plugin is a portable Agent Plugins package (`scd-developer-assistant/plugin.json`, `mcp.json`, `skills/`);
this folder is also a local marketplace (`.agents/plugins/marketplace.json`).

1. Install the prerequisites: [uv](https://github.com/astral-sh/uv) on the PATH (it starts the MCP servers and, on first
   start, installs their Python dependencies into its cache; after that they run offline), and the Codex CLI
   (`npm i -g @openai/codex`) or the Codex app.
2. Copy or unzip this folder somewhere permanent, for example `~/plugins/scd-developer-assistant/`
   (`scd-developer-assistant-0.3.10.zip` holds the plugin folder; keep `.agents/` next to it).
3. Register the folder as a marketplace:

       codex plugin marketplace add ~/plugins/scd-developer-assistant

4. Install and enable the plugin:

       codex plugin add scd-developer-assistant@scd-developer-assistant-marketplace

   Codex copies it to `~/.codex/plugins/cache/scd-developer-assistant-marketplace/scd-developer-assistant/0.3.10/` and enables it in `~/.codex/config.toml`.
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
- Update: `codex plugin marketplace upgrade scd-developer-assistant-marketplace` after replacing the folder; remove with
  `codex plugin remove scd-developer-assistant@scd-developer-assistant-marketplace`.
