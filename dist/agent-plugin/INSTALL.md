# Install SCD Developer Assistant 0.3.12

This package works in Claude, Codex, GitHub Copilot, VS Code and Cursor. Claude uses the two files in `claude/`
(see the Claude section). Every other app uses the portable [Agent Plugins 1.0](https://agent-plugins.org/) folder: they all install the same
`scd-developer-assistant/` folder (`plugin.json`, `mcp.json`, `skills/`, `server/`); nothing in it is specific to one app. Two small
catalogue files let apps that install from a "marketplace" find it: `.agents/plugins/marketplace.json` (Codex) and
`.github/plugin/marketplace.json` (GitHub Copilot). Apps ignore the files that are not theirs.

## Before you start (every app)

1. Install [uv](https://github.com/astral-sh/uv) and make sure `uvx` is on the PATH. It starts the three MCP servers
   (`scd-studio`, `scd-docparse`, `scd-workspace`); the first start of each takes about a minute while it installs the
   Python packages, after that they run offline.
       macOS/Linux:  curl -LsSf https://astral.sh/uv/install.sh | sh
       Windows:      powershell -c "irm https://astral.sh/uv/install.ps1 | iex"
2. Unzip this package somewhere permanent, for example `~/plugins/scd-developer-assistant` (Windows: `%USERPROFILE%\plugins\scd-developer-assistant`).
   Below, `PKG` means that folder; it contains `scd-developer-assistant/`, `.agents/`, `.github/`, `claude/` and this file.

## Codex (CLI or app) — tested with codex-cli 0.169.1 and 0.172.0

    codex plugin marketplace add PKG
    codex plugin add scd-developer-assistant@scd-developer-assistant-marketplace
    codex mcp list          # shows scd-studio, scd-docparse, scd-workspace

Start a new session and ask "Open the project room". In the CLI, `/plugins` lists it.
Update: unzip the new version over `PKG`, then run `codex plugin add scd-developer-assistant@scd-developer-assistant-marketplace` again
(Codex keeps a copy per version, so it must re-copy the new one).
Remove: `codex plugin remove scd-developer-assistant@scd-developer-assistant-marketplace`.

## GitHub Copilot CLI — tested with Copilot CLI 1.0.119

    copilot plugin marketplace add PKG
    copilot plugin install scd-developer-assistant@scd-developer-assistant-marketplace
    copilot mcp list        # Plugin servers: scd-studio, scd-docparse, scd-workspace

Copilot loads the plugin live from `PKG/scd-developer-assistant`, so unzipping a new version over it updates it at the next session.
Remove: `copilot plugin uninstall scd-developer-assistant`.

## GitHub Copilot app

Customize → Plugins → add the marketplace from the local folder `PKG`, then install SCD Developer Assistant.
(Not tested here; the app reads the same marketplace file as the Copilot CLI.)

## VS Code (GitHub Copilot Chat)

1. Turn on agent plugins: setting `chat.plugins.enabled` = `true` (your organisation may manage this setting).
2. Command Palette → **Chat: Install Plugin from Source** → enter the folder `PKG/scd-developer-assistant`.
   Or: Agent Customizations editor → Plugins → **+** next to User or Workspace → the same folder.
3. The three servers appear in the MCP server list (Command Palette → **MCP: List Servers**); start them there if needed.
(Not tested here; steps follow the VS Code agent plugins documentation.)

## Cursor

1. Copy (do not symlink) the `scd-developer-assistant` folder to `~/.cursor/plugins/local/scd-developer-assistant`
   (Windows: `%USERPROFILE%\.cursor\plugins\local\scd-developer-assistant`).
2. Restart Cursor, or run **Developer: Reload Window**.
3. If it does not appear under Customize → Plugins, a team admin must turn on **Allow Local Plugin Imports**
   (Cursor dashboard → Marketplace and Plugins).
(Not tested here; steps follow Cursor's local plugin instructions.)

## Claude

Claude uses its own packages, in `PKG/claude/` (they also need `uv` from step 1):
- Claude Desktop: double-click `claude/scd-developer-assistant-0.3.12.mcpb` and press Install.
- claude.ai and Claude Code: upload `claude/scd-developer-assistant-0.3.12-claude-upload.zip` as a plugin.
Claude shows the plugin's screens, so approving evidence, approving the baseline and releasing the handoff happen there.

## In every app

- Projects: each app keeps project rooms in its own plugin data folder. To share projects between apps or laptops, set
  `SCD_ROOMS_DIR` for `scd-studio` to one folder (for example `~/Documents/telecom-rooms`) and use Sync with team.
- Identity: the servers act as your computer login (or `SCD_USER`). Add that login to a project's people list to decide.
- Screens: approving, releasing and other decisions happen on the plugin's screens (MCP Apps). In an app that does not
  show MCP Apps you can still process documents, propose plans, read and search; make the decisions in an app that
  shows the screens, such as Claude Desktop.
