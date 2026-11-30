# Telecom Design Studio — Agent Plugin

A governed, human-in-the-loop telecom design workspace packaged to the
[Agent Plugins 1.0.0](https://agent-plugins.org/) standard. It analyses project evidence,
raises gaps, plans delivery as an approved task graph and hands off a validated spec.json for
Oracle SCD Design Studio cartridge generation. It uses the host's AI and embeds no model.

Planning documents (snapshots; the linked Claude Doc and Whiteboard are the live versions):

- [Build plan](docs/build-plan.md): skills, plugin, MCP servers, MCP Apps, ontology, technology stack and packaging.
- [Build roadmap](docs/build-roadmap.md): the six build phases, their workstreams, exit criteria and decisions.
- [Design and implementation guide](docs/design-and-implementation.md): what the skills, plugin, MCP servers and
  MCP Apps do, how they are built, the end-to-end flow, installation, standards and supported platforms.

## Layout

```text
telecom-design-studio/
├── plugin/                          ← the Agent Plugin (this folder is what clients install)
│   ├── plugin.json                  manifest ($schema 1.0.0, name, version, licence, keywords)
│   ├── mcp.json                     one stdio server: scd-studio
│   ├── skills/                      six skills in the Agent Skills format
│   │   ├── scd-project-room-workflow/   lifecycle, gates, view specs
│   │   ├── scd-source-extraction/       supported inputs incl. PowerPoint, extraction guide
│   │   ├── scd-gap-analysis/            gap rules
│   │   ├── scd-service-modelling/       catalog and fulfillment patterns
│   │   ├── scd-plan-generation/         planning rules
│   │   └── scd-failure-triage/          triage guide
│   └── server/                      Python package started by mcp.json
│       └── scd_studio/              rules, room store, MCP server, catalog, ui/ (8 MCP App screens), seed/
├── web/                             TypeScript source for the screens (built into plugin/server/scd_studio/ui)
├── adapters/                        client-specific commands and hooks (outside the portable core)
├── data/                            demo room (Northstar Systems)
├── tests/test_server.py             full workflow through the MCP server
├── tools/validate_plugin.py         Agent Plugins 1.0.0 + Agent Skills conformance check
└── build.py                         builds the screens into the plugin
```

## How it maps to the standard

| Standard | This plugin |
|---|---|
| `plugin.json` (closed schema) | Only standard fields; no extensions yet |
| `skills/<name>/SKILL.md` | Six skills; names match folders; descriptions say what and when |
| `mcp.json` stdio server | `uvx --from ${PLUGIN_ROOT}/server scd-studio`, data in `${PLUGIN_DATA}/rooms` |
| Client extensions | None in the core. Commands and hooks are in `adapters/` until each client's namespace is confirmed |
| Commands, hooks, agents, apps | Not v1 component types. MCP App screens travel inside the MCP server as `ui://` resources, so any client with MCP Apps support shows them |

## Apps that don't support Agent Plugins

`plugin/` is the only thing you edit. One command generates every other format from it:

```bash
python3 tools/export_targets.py      # writes dist/
```

| App | Use | How to install |
|---|---|---|
| Agent Plugins clients (Codex, VS Code, Cursor, GitHub Copilot, …) | `dist/agent-plugin/` | The client's plugin installer; Codex: `codex plugin marketplace add <folder>` then `codex plugin add telecom-design-studio@telecom-design-studio-marketplace` (see `INSTALL-codex.md`) |
| Claude Code, Cowork | `dist/claude/telecom-design-studio-marketplace/` | `claude plugin marketplace add <path or repo>` then `claude plugin install telecom-design-studio@telecom-design-studio-marketplace` |
| claude.ai (Chat) | `dist/claude/…-claude-upload.zip` | Customize > Plugins > Add > Upload plugin. Chat loads the skills and commands; local MCP servers run only in Cowork (on your computer) and Claude Code |
| Claude Desktop chat, with the screens | `dist/claude-desktop/….mcpb` | Open the file in Claude Desktop; choose the rooms folder |
| Any other MCP client | `dist/mcp-only/` | Paste `mcp-servers.json` into the client's MCP config (fill in the two paths); point its skills setting at `skills/`, or keep `AGENTS.md` in the project |
| Apps without MCP | `dist/no-mcp/` | Attach `instructions.md`; open `dashboard.html` for the screens in demo mode |

The Claude export adds what Claude supports beyond the standard: `.claude-plugin/plugin.json`,
`.mcp.json` with `${CLAUDE_PLUGIN_ROOT}`/`${CLAUDE_PLUGIN_DATA}`, seven `/` commands, and a
`PreToolUse` hook that blocks direct edits to room files. It passes `claude plugin validate`.

## Install

Prerequisite: [uv](https://github.com/astral-sh/uv) on the PATH (MIT/Apache-2.0). On first start,
uv installs the `mcp` Python package into its cache; after that the server runs offline.

Claude Desktop: install the extension (`dist/claude-desktop/*.mcpb`, which brings its own uv). If you
also add the Claude plugin for its skills and commands, its scd-studio server steps aside inside Claude
Desktop while the extension is installed and enabled, so the app has one copy of the tools and one rooms
folder (`scd_studio/coexist.py`). It still runs in Claude Code in a terminal, and `SCD_PLUGIN_SERVER=on`
or `=off` overrides the choice. The plugin's scd-docparse and scd-workspace are not in the extension and
always run.

Install the `plugin/` folder with your client's Agent Plugins installer. The client starts the
server; rooms are stored in the client's plugin data folder. To keep a room in a git repository,
ask the assistant to create the room with that folder.

Identity: the server acts as the OS login the client runs under (or `SCD_USER`). New rooms name you, and sign
your sync commits, with the extension's "Your name" setting (`SCD_USER_NAME`), else your computer account's
full name, else the login; the sample room's first person takes that name. Names can be edited in Edit project >
People and roles, and **⟳ Sync with team** sits next to Edit project when the room is in a git repository. Unknown people
can view but not decide. Roles are in each room's `people` list (`logins`, `roles`): reviewer,
approver, technical_lead, release_authority. Add a release authority before the first release.

## What runs automatically, and what asks you or the assistant

- **Automatic (no AI):** a document with text is read into anchored sections the moment it is uploaded or
  registered (documents registered by an older version are read once when the server starts). Validation,
  readiness, impact and the audit check are always computed by the server.
- **Uploaded documents stay on the computer they were uploaded on:** sync never commits a room's `sources/`
  folder (and stops sharing any upload committed by an earlier version). The room, with each document's
  record, checksum and extracted sections, is what the team shares.
- **After an upload** the screen asks the assistant to process the documents end to end in one go:
  requirements and the SCD model with links (review queue, graph, Service Fulfillment, Network & Resource),
  gap findings from the ontology checks (review pointers and questions), then the interpretation.
- **The assistant's steps** (judgment: proposing items, the interpretation and the plan; reading scans and
  images with vision; running plan tasks) start from an **Ask the assistant…** button: in the **Next step**
  banner at the top of the project room, and in the priority cards on the other screens. An upload sends its
  request automatically. The app embeds no AI, so these requests go to the AI in your chat. Claude decides how
  an app's request is delivered: it may send it, ask you to allow it, or place it in your message box for you
  to send with Enter. The request is one short line; the assistant's first call (`start_processing`) shows the
  run on the screens. Until then the button shows a spinner, **Waiting for the assistant to start…**, with
  **Send again**; after that the progress panel shows each step with its spinner. In the static dashboard the
  buttons are disabled.
- **Your steps** (answering questions, confirming, reviewing, approving, releasing, syncing) are buttons on
  the screens; the AI cannot call them.
- Every tool result gives the assistant a status line and the facts it needs as JSON (documents with paths,
  items, findings, and the sections of the document it just read). Text of documents classified Restricted is
  never included.

## Screen layout

The screens fit the window they are shown in, including a narrow chat column: long paths, item IDs and
titles wrap, tables and status pills wrap instead of widening the page, and the summary tiles and two-column
sections reflow to fewer columns below 1100px and 760px. The rules are at the end of `web/src/styles.css`;
after changing them, run `python3 build.py` and `python3 tools/export_targets.py` so the built screens and
every package in `dist/` pick them up.

## Supported computers

macOS on Intel and Apple silicon, Windows (x64 and Arm) and Linux (x64 and Arm), with Python 3.11 to 3.14.
Claude Desktop supplies its own `uv` and Python; elsewhere install [uv](https://docs.astral.sh/uv/) once.

- **No compiler needed:** every dependency installs from a ready-made wheel. `tools/check_wheels.py` checks
  each platform and Python version; `[tool.uv] no-build-package` stops uv from ever compiling the native
  ones, and `cryptography` stays below 49 on Intel Macs, which newer releases no longer ship wheels for.
- **Same files everywhere:** rooms, the audit log and roles are read and written as UTF-8 with LF line
  endings, so teams on mixed systems share rooms through git without changing a byte.
- **Tested for real:** CI installs the Claude Desktop bundle and the three console commands, and creates a
  room, on macOS Intel (`macos-15-intel`), macOS Apple silicon, Windows and Linux, with Python 3.11 and 3.14
  (`tests/smoke_install.py`).

## Build and check

```bash
npm ci --prefix web                    # once: Vite, Preact, the diagram libraries, the test and governance tools
pip install ./plugin/server playwright datamodel-code-generator pip-licenses cyclonedx-bom
python3 build.py                       # screens (Vite, one self-contained HTML each) → plugin/server/scd_studio/ui
npm test --prefix web                  # Vitest: model, rules, Ajv validation, Preact components
for t in tests/test_*.py tests/browser/test_*.py; do python3 "$t"; done   # server, parity, contracts, Playwright walk-throughs
python3 tools/validate_plugin.py plugin                                  # Agent Plugins 1.0.0 + Agent Skills conformance
python3 tools/governance/licenses.py && python3 tools/governance/sbom.py # licence policy and CycloneDX SBOM
```

Open `web/dist/dashboard.html` for the demo-mode dashboard (no host needed).

## Stack

| Layer | Technology |
|---|---|
| MCP server | Python 3.11+, MCP Python SDK (`mcp`), stdio only, local files (room folders, git) |
| Contracts | JSON Schema 2020-12 (`plugin/server/scd_studio/schemas/`): spec.json, room.json, roles.json, audit entries, manifests, view specs. Pydantic models and TypeScript types are generated (`tools/gen_contracts.py`); jsonschema validates on the server, precompiled Ajv in the screens |
| Graphs and documents | NetworkX (traversal, cycle checks, rework impact); pdfplumber, python-docx, openpyxl, python-pptx, lxml behind `docparse.parse()` with standard-library fallbacks; SQLite FTS search |
| Screens | Preact 11, TypeScript, Vite + vite-plugin-singlefile; MCP Apps SDK (`@modelcontextprotocol/ext-apps`) in a host, a demo backend in the static dashboard |
| Diagrams | Cytoscape.js (knowledge graph, OSM orchestration layer, network & resources); React Flow on preact/compat with dagre (service flow, interpretation flow, plan task graph) |
| Tests | Vitest (unit, components); Playwright walk-throughs (end to end, zero console errors); axe-core accessibility scan of every screen in both themes and a keyboard-only walk-through; Python tests for the server, parity, contracts and governance |
| Governance | pip-licenses and license-checker under one licence policy (copyleft refused); CycloneDX SBOM from cyclonedx-bom and cyclonedx-npm; gitleaks; append-only audit check |

## Tools

| Who | Tools |
|---|---|
| Assistant (model-visible) | `create_room`, `select_room`, `register_source`, `propose_items`, `propose_plan`, `get_capability_catalog`, `submit_task_output`, `propose_view`, `get_room`, `open_*` (8 screens) |
| People on a screen (app-only) | `answer_question`, `disposition_finding`, `review_item`, `correct_interpretation`, `confirm_interpretation`, `approve_plan`, `approve_input_package`, `run_task`, `review_output`, `retry_task`, `approve_baseline`, `release_bundle`, `validate_view`, `save_view` |

## Known gaps

- Claude is not yet on the Agent Plugins compatible-clients list; Codex, VS Code, Cursor,
  GitHub Copilot and others are.
- `tools/validate_plugin.py` uses a transcribed `mcp.schema.json` and a rebuilt
  `plugin.schema.json`; also run the official schemas.
- `web/src/rules.ts` (demo mode) and `rules.py` (authoritative) must stay in step; `tests/test_parity.py` checks the model and the validation.
- Each screen is one self-contained HTML file, as MCP App resources must be, carrying only the diagram
  libraries it draws: Handoff about 0.75 MB (none), Review, Service Fulfillment and Plan about 1.05 MB
  (React Flow + dagre), Graph and Network & Resource about 1.2 MB (Cytoscape.js). The Project room,
  Explore and the static dashboard carry every view (about 1.5 MB), so "Open the project room" gives the
  whole room in one app. Inside a host, a tab for a screen a page doesn't carry asks the assistant to open
  that screen; outside a host it opens in the static dashboard.
- Accessibility: every screen passes axe-core (WCAG 2.2 A/AA) in both themes with no issues, and a
  keyboard-only walk-through runs in CI. Dialogs and drawers are not scanned yet.
