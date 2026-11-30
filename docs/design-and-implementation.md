# Telecom Design Studio — Design & Implementation Guide

As of 30 November 2026 · version 0.1.4 · live version: [Claude Doc](https://claude.ai/artifact/K4yd7ZU5pUb9M5TdVxg4kY)

## Overview

Telecom Design Studio turns a telecom project's documents into a reviewed, validated `spec.json` that Oracle SCD Design Studio uses to generate cartridges. People stay in charge at every gate: the AI proposes, and named reviewers and approvers decide.

It is a governed, human-in-the-loop workspace called a **project room**. A room holds the project's sources (BRDs, Visio fulfillment patterns, spreadsheets, PDFs), the items extracted from them, the gaps and conflicts found, an execution plan and the final handoff. It embeds no AI model of its own. It uses the AI in whatever app you run it in (Claude, Codex, VS Code, Cursor, GitHub Copilot and others).

**Who it is for:** solution designers, OSM/UIM architects, reviewers and approvers on Oracle Communications fulfillment projects (OSM COM/SOM, UIM, ASAP, Network Inventory).

**The problem it solves:** requirements for a product order cartridge are spread across many documents that disagree. Turning them into a correct Design Studio model by hand is slow, and decisions get lost. The studio extracts every requirement with its exact evidence location, raises each conflict as a finding with an owner, plans the work as an approved task graph and hands off only a validated spec.

### The four building blocks

| Building block | What it is | What it gives you | Where it lives |
| --- | --- | --- | --- |
| Skills | Six instruction packs in the Agent Skills format (`SKILL.md` + references) | Teach the host AI how to extract, find gaps, model services, plan and triage failures | `plugin/skills/` |
| Plugin | The installable package: manifest, server definitions and skills | One install gives any Agent Plugins client the whole studio | `plugin/` (`plugin.json`, `mcp.json`) |
| MCP servers | Three local Python servers over stdio: `scd-studio`, `scd-docparse`, `scd-workspace` | The tools: rooms, sources, items, findings, plans, validation, audit, document parsing, workspace reading | `plugin/server/scd_studio/` |
| MCP Apps | Eight interactive screens served by `scd-studio` as `ui://` resources | Where people review, answer, approve and release, inside the chat | Source in `web/src`, built into `plugin/server/scd_studio/ui/` |

## Architecture

Everything runs on your computer: the host app's AI calls three local MCP servers over stdio, and the servers keep each room as plain files in a folder you choose. Nothing is sent to an outside service except the AI conversation itself.

```mermaid
flowchart TB
    people["People<br/>reviewers, approvers, release authority"]
    subgraph host["Host app (Claude, Codex, VS Code, Cursor…)"]
        skills["Skills (6)<br/>SKILL.md + references"]
        ai["AI model<br/>reads, extracts, models, plans, runs tasks<br/><i>cannot approve or release</i>"]
        screens["MCP App screens (8)<br/>sandboxed HTML from ui://"]
    end
    subgraph servers["Local MCP servers (Python, stdio)"]
        studio["scd-studio<br/>rooms, rules, validation, audit, screens"]
        docparse["scd-docparse<br/>document sections"]
        workspace["scd-workspace<br/>reads Design Studio workspaces"]
    end
    rooms["Rooms folder (SCD_ROOMS_DIR)<br/>room.json · roles.json · audit.jsonl<br/>sources/ · specs/vN.json · handoff/"]
    git["Git remote<br/>team sharing (sync_room)"]
    ds["Oracle Design Studio<br/>spec.json in, cartridges out"]

    people --> screens
    skills --> ai
    ai -- "model tools" --> studio
    ai --> docparse
    ai --> workspace
    screens -- "app-only tools, via the host" --> studio
    studio -- "reads and writes" --> rooms
    rooms <--> git
    workspace -- "reads" --> ds
    rooms -- "released spec.json bundle" --> ds
```

The key design choice is the split of tools. The AI reaches `scd-studio` through model-visible tools: it can read, propose and run tasks. People reach it through app-only tools on the screens: only they can answer, approve, release or rework. `scd-studio` checks every gate on every call and writes each change to the append-only audit log, so the rules hold no matter which AI or app is used. `scd-docparse` and `scd-workspace` are read-only helpers the AI can call directly.

### Repository layout

| Path | What it holds |
| --- | --- |
| `plugin/` | The Agent Plugin: `plugin.json`, `mcp.json`, `skills/`, `ontology/`, `server/scd_studio/` (the only thing you edit, with `web/src`) |
| `web/` | TypeScript source of the screens, built into `plugin/server/scd_studio/ui/` |
| `adapters/` | Client-specific commands and hooks, outside the portable core |
| `data/` | Demo rooms (Northstar Systems, a pilot room) and a sample workspace inventory |
| `docs/` | Build plan, build roadmap and this guide |
| `tests/` | Python and Playwright tests |
| `tools/` | Validators, exporters, contract generators, governance checks |
| `dist/` | Generated packages for each kind of app |
| `build.py` | Builds the screens into the plugin |

## Skills

Six skills teach the host AI how to do the studio's judgment work; the MCP server enforces the rules. A skill only advises: anything that changes a room goes through a server tool, and the server checks every gate.

Each skill is a folder with a `SKILL.md` (YAML front matter + instructions) and a `references/` folder of longer guides. The AI reads only the short `description` until a task matches, then loads the full skill. This is the [Agent Skills](https://agentskills.io) format: `name` matches the folder, the description says what the skill does and when to use it, and `compatibility` names the tools it needs.

| Skill | What it does | Use it when | Server tools it calls | References |
| --- | --- | --- | --- | --- |
| `scd-project-room-workflow` | Runs a room end to end: intake, extraction, gap review, interpretation, planning, governed execution, spec.json handoff | Starting or continuing a project, asking what to do next, opening a screen, checking status or readiness | All `open_*` screens, `get_room`, `next_task`, `start_processing` | `lifecycle.md` (gates, roles, rework, room states), `view-spec.md` |
| `scd-source-extraction` | Reads PDF, Word, Excel, CSV, PowerPoint, draw.io, Visio, images, Markdown and JSON/YAML/XML; extracts requirements, decisions, assumptions, dependencies and SCD entities with exact evidence locations | Sources are added, or you ask to analyse or re-process documents | `register_source`, `extract_sections`, `add_source_sections`, `propose_items`; optionally `parse_document` | `extraction-guide.md`, `supported-inputs.md` |
| `scd-gap-analysis` | Finds gaps, conflicts, ambiguity, missing mandatory configuration, incomplete service-to-resource mappings and ownership gaps; raises each as a finding with owner, severity, blocking stage and a suggested answer | After extraction, after a source changes, when validation fails, or when you ask why the room is not ready | `get_room`, `propose_items` | `gap-rules.md` |
| `scd-service-modelling` | Builds the model Product Specification → CFS → RFS → logical and physical resources → network entities and systems, plus the order fulfillment pattern including exception paths | Modelling services, mapping the catalog, tracing a resource to its service | `get_room`, `get_ontology`, `propose_items`, `check_model`, `submit_task_output` | `modelling-patterns.md`, `ontology.md` |
| `scd-plan-generation` | Turns the reviewed knowledge graph into a versioned task graph (dependencies, parallel paths, blockers), each task mapped to a catalog capability; submits it as a draft | The interpretation is confirmed, or a material change sends the plan back | `get_room`, `get_capability_catalog`, `propose_plan` | `planning-rules.md` |
| `scd-failure-triage` | Explains a failed or rejected output or a spec.json validation failure: the failed check, the component, the probable cause, downstream impact, the narrowest safe fix and the earliest stage to rerun | A task fails, a reviewer rejects an output, or validation does not pass | `get_room`, `propose_items` | `triage-guide.md` |

The workflow skill is the entry point; it hands off to the other five as the room moves through its stages. Images and scanned PDFs are read with the host AI's vision, so no OCR engine ships with the plugin.

## Plugin

The plugin is the one folder people install: `plugin/` holds the manifest, the server definitions, the skills and the ontology, and every other package is generated from it. It follows the [Agent Plugins 1.0.0](https://agent-plugins.org/) standard, so one install works in any compatible client.

### What is inside

| File or folder | Purpose |
| --- | --- |
| `plugin.json` | Manifest with only standard fields: `$schema` 1.0.0, `name` telecom-design-studio, `version` 0.1.4, description, `license` Apache-2.0, keywords, author |
| `mcp.json` | Declares the three stdio MCP servers. Each starts with `uvx --from ${PLUGIN_ROOT}/server <server-name>`; `scd-studio` stores rooms in `${PLUGIN_DATA}/rooms` |
| `skills/` | The six skills described above |
| `ontology/` | The SCD domain ontology as Turtle (`scd-ontology.ttl`), SHACL shapes (`scd-shapes.ttl`) and a JSON-LD context |
| `server/` | The Python package `scd_studio` that the three servers run from, with its `pyproject.toml` |
| `assets/` | The icon |

Commands, hooks and agents are not Agent Plugins 1.0.0 component types. They live in `adapters/`, outside the portable core, until each client's namespace is confirmed. The plugin is safe without them because the MCP server enforces every approval gate.

### One source, five packages

```mermaid
flowchart LR
    src["plugin/ (the only source)<br/>plugin.json · mcp.json · skills/<br/>ontology/ · server/scd_studio/<br/><i>web/src builds the screens: python3 build.py</i>"]
    src -- "python3 tools/export_targets.py" --> t1["Agent Plugins clients<br/>dist/agent-plugin/ · Codex, VS Code, Cursor"]
    src --> t2["Claude Code and Cowork<br/>dist/claude/ marketplace · commands + hook"]
    src --> t3["Claude Desktop extension<br/>dist/claude-desktop/*.mcpb · brings its own uv"]
    src --> t4["Any other MCP client<br/>dist/mcp-only/ · mcp-servers.json + AGENTS.md"]
    src --> t5["Apps without MCP<br/>dist/no-mcp/ · instructions.md + dashboard.html"]
```

You edit only `plugin/` (and `web/src` for the screens). `tools/export_targets.py` writes each package in `dist/`. The Claude export adds what Claude supports beyond the standard: `.claude-plugin/plugin.json`, a `.mcp.json` using `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}`, seven slash commands (`/room-new`, `/ingest`, `/review-queue`, `/graph`, `/readiness`, `/plan`, `/handoff`) and a `PreToolUse` hook that blocks direct edits to room files. It passes `claude plugin validate`.

The Claude Desktop extension (`.mcpb`, manifest version 0.4) runs `uv run main.py` and asks for two settings: the project rooms folder (default `Documents/scd-rooms`) and your name. When both the extension and the Claude plugin are installed, the plugin's `scd-studio` server steps aside inside Claude Desktop, so the app has one copy of the tools and one rooms folder (`coexist.py`). Set `SCD_PLUGIN_SERVER=on` or `off` to override.

## MCP servers

Three local Python servers do the work, all from one package (`scd_studio`, Python 3.11+, MCP Python SDK, stdio only). `scd-studio` is the core and owns every room; `scd-docparse` and `scd-workspace` are read-only helpers.

| Server | Entry point | Role | Tools |
| --- | --- | --- | --- |
| `scd-studio` | `scd_studio.server:main` | Project rooms, governance, validation, the eight screens | 33 the AI can call, 25 only people can call from a screen |
| `scd-docparse` | `scd_studio.server_docparse:main` | Turns a document into anchored sections | `parse_document` |
| `scd-workspace` | `scd_studio.server_workspace:main` | Reads an existing Oracle Design Studio workspace (OSM, UIM, Network Inventory, ASAP), maps its entities to ontology classes and checks its structure | `read_workspace`, `check_workspace` |

### Two kinds of tools: the AI proposes, people decide

Every `scd-studio` tool carries an MCP Apps `visibility` marker. Tools marked `model` are visible to the AI. Tools marked `app` only can be called by the screens, so only a person clicking a button can approve, release or answer. This split is the core of the governance model.

| Who calls them | Tools |
| --- | --- |
| The AI (model-visible) | Rooms: `create_room`, `list_rooms`, `select_room`, `get_room`, `search_room`, `room_history`, `room_stamp` · Sources: `register_source`, `extract_sections`, `add_source_sections`, `add_evidence`, `import_workspace` · Proposals: `propose_items`, `propose_interpretation`, `propose_plan`, `propose_view` · Execution: `start_processing`, `report_progress`, `finish_progress`, `next_task`, `submit_task_output` · Model: `get_ontology`, `check_model`, `get_capability_catalog`, `compare_versions` · Screens: eight `open_*` tools |
| People, from a screen (app-only) | `upload_source`, `withdraw_source`, `answer_question`, `disposition_finding`, `review_item`, `correct_interpretation`, `confirm_interpretation`, `start_plan`, `request_plan_change`, `approve_plan`, `approve_input_package`, `run_task`, `review_output`, `retry_task`, `approve_baseline`, `release_bundle`, `open_rework`, `close_rework`, `update_room`, `update_roles`, `delete_room`, `sync_room`, `regenerate_report`, `validate_view`, `save_view` |

Each tool returns a one-line status for the AI ("OK: Opened room. (room status: needs_review)"), the facts it needs as JSON text, and the full room as structured content for the screens. Text from documents classified Restricted is never sent to the AI.

### Inside scd-studio

| Module | Responsibility |
| --- | --- |
| `server.py` | Registers tools and the eight `ui://scd-studio/<screen>` resources; shapes results |
| `room.py` | The `Room` class: loads and saves a room, applies every tool, writes the audit log, enforces gates |
| `rules.py` | Readiness, gate checks, impact of a material change |
| `validation.py` | spec.json validation: generator schema, cross-references, mandatory content, ontology blocking rules, incremental-update rules |
| `model.py` | Builds the SCD service and resource model and the spec.json |
| `docparse.py` | PDF, Word, Excel, PowerPoint, Visio, draw.io, text parsing into sections (max 2,000 sections of 1,500 characters) |
| `workspace.py` | Design Studio workspace inventory and structure checks |
| `index.py` | SQLite full-text search index (`.index.sqlite`, rebuilt, never committed) |
| `roles.py` | People and roles: viewer, reviewer, approver, release authority, technical lead |
| `gitsync.py` | Team sharing through git: commit, pull, push, union merge of the audit log |
| `coexist.py` | Decides which copy of the server runs when the plugin and the Desktop extension are both installed |
| `catalog.json` | The capability catalog that plan tasks map to |
| `schemas/`, `contracts/` | JSON Schema 2020-12 contracts and the Pydantic models generated from them |
| `ontology/` | The SCD ontology as JSON |

### The capability catalog

A plan is a graph of tasks, and each task uses one capability. Every output needs a person's review before it can flow downstream.

| Capability | Skill used | Output | Gate |
| --- | --- | --- | --- |
| `scd-preparation` | scd-service-modelling | `adjusted-inputs.json` | Output review |
| `scd-validate-inputs` | scd-gap-analysis | `input-review.json` | Output review |
| `scd-service-modelling` | scd-service-modelling | `service-model.json` | Output review |
| `scd-package` | scd-project-room-workflow | `preparation-package.json` | Output review |
| `scd-spec-handoff` | scd-project-room-workflow | `spec.json` | Output review, then baseline approval |

### What a room looks like on disk

A room is a plain folder, so it can live in a git repository and be shared with a team.

| Path | Contents |
| --- | --- |
| `room.json` | Sources, sections, items, edges, findings, interpretation, plan, tasks, status |
| `roles.json` | Approved people, logins and roles; an edit outside the app suspends all roles until an approver restores it |
| `audit.jsonl` | Append-only log of every change with a digest; merges as a union in git |
| `sources/` | Uploaded documents; never committed, so documents stay on the computer they were uploaded on |
| `specs/vN.json` | An exact copy of spec.json at every baseline approval |
| `handoff/` | The released bundle: spec.json, evidence manifest, `validation-report.json`, generation summary, `changes-since-previous.json` |

### Settings

| Environment variable | Effect |
| --- | --- |
| `SCD_ROOMS_DIR` | Folder that holds the rooms |
| `SCD_USER_NAME` | Your name in new rooms and on git commits |
| `SCD_GIT_AUTOCOMMIT=1` | Commit after every change |
| `SCD_GIT_SIGN=1` | Sign commits |
| `SCD_PLUGIN_SERVER=on/off` | Force the plugin's server on or off inside Claude Desktop |

## MCP Apps (the screens)

Eight interactive screens let people see the room and take every decision inside the chat. They are MCP Apps: HTML resources the `scd-studio` server publishes at `ui://scd-studio/<screen>`, which a host with MCP Apps support shows in a sandboxed frame when the AI calls the matching `open_*` tool.

| Screen | Open with | What people do there | Diagram library |
| --- | --- | --- | --- |
| Project room | `open_project_room` | Readiness, gaps and findings, documents, activity; upload sources; the Next step banner | All (carries every view, about 1.5 MB) |
| Review queue | `open_review_queue` | Review the interpretation and proposed items with their evidence; approve, reject, add conditions | React Flow + dagre |
| Knowledge graph | `open_knowledge_graph` | Explore items and their links | Cytoscape.js |
| Service Fulfillment | `open_service_fulfillment` | The order fulfillment flow and the product-to-CFS catalog mapping | React Flow + dagre |
| Network & Resource | `open_network_resources` | The resource model, the missing-information list and the reverse trace to a service | Cytoscape.js |
| Plan board | `open_plan_board` | The task graph, input packages and outputs; approve the plan, run tasks, review outputs | React Flow + dagre |
| Handoff | `open_handoff` | The gates, baseline approval, spec.json, release and rework | None (about 0.75 MB) |
| Explore | `open_explore` | Custom read-only views the AI proposes as a JSON view spec (table, chart, graph, matrix, flow, compare) | All |

### How a screen talks to the server

```mermaid
sequenceDiagram
    participant S as Screen (MCP App)
    participant H as Host app
    participant A as AI model
    participant V as scd-studio server
    Note over S,V: Open a screen
    A->>H: open_project_room
    H->>V: tools/call
    V-->>H: room JSON + ui:// resource
    H->>S: load iframe + handshake (ui/initialize)
    H->>S: room snapshot
    Note over S,V: A person decides
    S->>H: approve_plan (app-only)
    H->>V: tools/call
    V-->>H: gate checked, audit written
    H->>S: updated room
    Note over S,V: Ask the assistant
    S->>H: ui/message
    H->>A: request in chat
```

The screen never reaches the server directly. It uses the official MCP Apps SDK (`@modelcontextprotocol/ext-apps`): after the `ui/initialize` handshake, the host forwards each `tools/call` to `scd-studio` and returns the result. Because approval tools are app-only, the AI cannot call them; only a person's click can. An **Ask the assistant…** button sends a `ui/message`, which puts a short request in the chat for the AI to act on.

### How the screens are built

- **Source:** TypeScript and Preact 11 in `web/src` (about 3,500 lines): `bridge.ts` (backends), `rules.ts` (demo-mode rules), `model.ts`, `validation.ts`, `screens-*.ts`, `styles.css`.
- **Bundling:** Vite with `vite-plugin-singlefile` makes each screen one self-contained HTML file, as MCP App resources must be, with no network access (`connectDomains` and `resourceDomains` are empty). Each screen carries only the diagram library it draws.
- **Build:** `python3 build.py` builds four bundles (core, graph, flow, full), adds each screen's title, start screen and seed room, embeds the ontology, spec schema and sample workspace, and copies the pages into `plugin/server/scd_studio/ui/`.
- **Two backends:** `HostBackend` runs inside an MCP Apps host. `DemoBackend` runs when you open `dashboard.html` as a plain file: the same tool names, simulated locally with the same rules, clearly labelled as demo.
- **Layout:** the screens fit the window they are shown in, including a narrow chat column; long text wraps and grids reflow below 1100 px and 760 px.
- **Quality:** every screen passes axe-core (WCAG 2.2 A/AA) in light and dark themes, a keyboard-only walk-through runs in CI, and Playwright walk-throughs fail on any console error.

## End-to-end flow

A room moves through seven states, and the server lets it move only when the gate for that step has passed. The AI does the reading, extracting, modelling and planning; people answer, review, approve and release.

```mermaid
flowchart LR
    s1["1 Intake<br/><i>capturing</i><br/>upload or register sources;<br/>AI extracts"]
    s2["2 Review<br/><i>needs_review</i><br/>AI raises findings;<br/>people review items"]
    s3["3 Interpretation<br/><i>confirm_interpretation</i><br/>reviewer confirms<br/>the fulfillment flow"]
    s4["4 Plan<br/><i>awaiting_approval</i><br/>AI proposes tasks;<br/>approver approves"]
    s5["5 Execute<br/><i>executing</i><br/>packages approved;<br/>AI runs, people review"]
    s6["6 Baseline<br/><i>awaiting_baseline</i><br/>spec.json validated;<br/>approver signs off"]
    s7["7 Release<br/><i>completed</i><br/>release authority<br/>releases the bundle"]
    ds["Oracle Design Studio<br/>spec.json in;<br/>OSM, UIM cartridges out"]
    s1 --> s2 --> s3 --> s4 --> s5 --> s6 --> s7 --> ds
    s6 -. "a material change sends it back to review" .-> s2
```

A new source version, an answer, or a change to an approved item sends an approved plan and baseline back to re-review, and items that used a superseded source are marked impacted.

### Step by step

1. **Create the room.** The AI calls `create_room` with the initiative's name and scope (for example OSM COM). The room folder can be a git repository for team sharing.
2. **Add sources.** A person uploads documents on the project room screen, or the AI calls `register_source` with a path. Text is read into anchored sections automatically, with no AI involved.
3. **Process.** After an upload the screen asks the AI to process everything in one go. The AI calls `start_processing`, then uses `scd-source-extraction` to propose items with exact evidence, `scd-service-modelling` to build the model, and `scd-gap-analysis` to raise findings. Progress shows live on the screens.
4. **Review.** People answer findings, review items and dispose of gaps on the review queue. Each decision that is not a plain approval needs a rationale.
5. **Confirm the interpretation.** A reviewer confirms (or corrects) how the fulfillment flow was understood.
6. **Plan.** The AI uses `scd-plan-generation` to propose a task graph mapped to the capability catalog. An approver approves it on the plan board.
7. **Execute.** For each task a reviewer approves its input package (the server freezes its inputs with a digest). A person starts the task; the AI does the work and calls `submit_task_output`; a reviewer approves or rejects the output. Rejected or failed outputs never flow downstream; `scd-failure-triage` explains failures.
8. **Baseline.** The `scd-spec-handoff` task writes spec.json, which must pass validation. An approver approves the baseline; an exact copy is kept as `specs/vN.json`.
9. **Release.** A release authority, who must not be the baseline approver, releases the bundle into `handoff/`. Oracle SCD Design Studio then generates the cartridges from spec.json.

### Gates

| Gate | Passes when | Who unblocks |
| --- | --- | --- |
| Approve an item | No open finding affects it; rationale given for reject, conditions, rework or not applicable | Reviewer or approver |
| Confirm interpretation | No open finding affects a fulfillment step | Reviewer |
| Approve plan | No open plan-blocking findings; interpretation confirmed | Approver |
| Task ready | Plan approved; predecessors done; blocker findings closed; input package approved and unchanged since (digest matches) | Reviewer approves the package |
| Handoff task succeeds | spec.json passes the generator schema, cross-references, mandatory content, ontology blocking rules and incremental-update rules | Fix the model; the task fails with reasons |
| Use a task output | A person approved it | Reviewer |
| Approve baseline | No open findings; every requirement and design item reviewed; plan and all outputs approved; validation passed; no open rework | Approver |
| Release bundle | Baseline approved; validation passed; releaser is not the baseline approver; no open rework | Release authority |
| Open or close rework | Baseline approved; accepting needs every reworked task done | Approver |

### Roles

Roles live in the room's `roles.json`: viewer, reviewer, approver, release authority and technical lead. Nobody changes their own roles. Every saved change is recorded in `audit.jsonl` with a digest, and a git sync first checks that the audit log only grew.

### What the handoff contains

spec.json uses the cartridge generator's format, `oracle-communications-studio-model-spec/v2`: domains, product specifications, CFS, characteristics, fulfillment patterns and functions, and the product-to-CFS and product-to-pattern mappings. Governance data (label, baseline, traceability, the service and resource model, incremental changes) sits under `x-scd`, which the generator ignores. The released bundle adds the evidence manifest, `validation-report.json`, a generation summary and, from the second version, `changes-since-previous.json`.

**Existing workspaces:** `import_workspace` reads an existing Design Studio workspace and registers it as a source. The project then becomes an incremental update: spec.json lists new, changed and unchanged entities.

## Installation and running

Pick the package for your app: Claude Desktop users install one `.mcpb` file; every other app installs a folder from `dist/`. All packages start the same three servers.

### Prerequisites

Install these before the skills, plugin, MCP servers and screens; the Claude Desktop extension is the exception, because it brings its own uv and Python. Every item below installs without access to GitHub.

| Prerequisite | Why it is needed | Check it works |
| --- | --- | --- |
| Python 3.11 to 3.14 | The three MCP servers are Python. Install it yourself: if uv finds no suitable Python it tries to download one, and that download may come from GitHub | `python3 --version` (Windows: `py --version`) |
| pip | Installs uv | `python3 -m pip --version` (Windows: `py -m pip --version`) |
| uv | Starts the servers and installs their Python packages | `uv --version` |
| Access to PyPI on first start (`pypi.org`, `files.pythonhosted.org`) | uv downloads the `mcp` package and the document parsers once, about a minute; after that the servers run offline | The first `codex mcp list` shows all three servers |
| An AI app | Codex CLI or app, Claude Code, VS Code, Cursor, GitHub Copilot or another MCP client | The app starts |
| An app that shows MCP Apps screens | Approvals, answers and releases are made only on the screens | "Open the project room" shows the screen |
| git (optional) | Sharing rooms with your team | `git --version` |

#### Install Python and uv

| Computer | Python 3.11+ | uv |
| --- | --- | --- |
| macOS | `brew install python@3.12`, or the installer from python.org; if `python3` is "not found", accept the offer to install the Command Line Tools | `python3 -m pip install uv`, or `brew install uv` |
| Windows | The installer from python.org (tick "Add python.exe to PATH") or the Microsoft Store | `py -m pip install uv`, or `winget install --id=astral-sh.uv -e` |
| Linux (Debian, Ubuntu) | `sudo apt install python3 python3-pip` | `python3 -m pip install --user uv` |

After installing, open a new terminal so it picks up the new PATH, then run `uv --version`.

#### If a command is not found

- **`pip: command not found`:** pip has a different name on that computer. Use `pip3`, `python3 -m pip` or, on Windows, `py -m pip`.
- **`python3: command not found`:** Python is not installed; install it as in the table above.
- **`uv: command not found` right after installing:** open a new terminal. If it is still missing, run `python3 -m uv --version`; pip may have put uv in a folder that is not on your PATH (pip prints that folder as a warning).
- **Avoid uv's one-line installer script** (`curl … astral.sh/uv/install.sh`) where GitHub is blocked: it may download uv from GitHub.

#### Computers with no internet

If PyPI is also blocked, prepare an offline package on a computer that has access: the uv program and a folder of every Python package the servers need (wheels for the target operating system and chip), copied next to the plugin. The servers then start with no network at all.

### Claude Desktop (recommended for the screens)

1. Download `dist/claude-desktop/telecom-design-studio-0.1.4.mcpb` from the repository.
2. Open the file; Claude Desktop shows the install dialog.
3. Choose the **Project rooms folder** (default `Documents/scd-rooms`; use a git repository to share with your team) and, optionally, **Your name**.
4. Start a chat and ask: "Create a project room for Product Order Cartridge with scope OSM COM", then "Open the project room".
5. Optional: also add the Claude plugin for its slash commands and skills. Its `scd-studio` server steps aside inside Claude Desktop, so there is still one copy of the tools.

### Claude Code and Cowork

```bash
claude plugin marketplace add <path-or-repo>/dist/claude/telecom-design-studio-marketplace
claude plugin install telecom-design-studio@telecom-design-studio-marketplace
```

This adds the seven slash commands (`/room-new`, `/ingest`, `/review-queue`, `/graph`, `/readiness`, `/plan`, `/handoff`) and the hook that blocks direct edits to room files.

### claude.ai (chat)

Upload `dist/claude/telecom-design-studio-0.1.4-claude-upload.zip` under Customize > Plugins > Add > Upload plugin. Chat loads the skills and commands; local MCP servers run only in Cowork on your computer and in Claude Code.

### Codex (CLI or app)

1. Unzip `dist/agent-plugin/` somewhere permanent, for example `~/plugins/telecom-design-studio/`, keeping `.agents/` next to it.
2. `codex plugin marketplace add ~/plugins/telecom-design-studio`
3. `codex plugin add telecom-design-studio@telecom-design-studio-marketplace`
4. `codex mcp list` should show `scd-studio`, `scd-docparse` and `scd-workspace`.
5. Start a new session and ask "Open the project room".

### Other Agent Plugins clients (VS Code, Cursor, GitHub Copilot)

Install `dist/agent-plugin/telecom-design-studio/` (or `plugin/`) with the client's plugin installer. The client starts the servers and keeps rooms in its plugin data folder.

### Any other MCP client

Paste `dist/mcp-only/mcp-servers.json` into the client's MCP configuration and fill in the two paths (the folder's absolute path and a folder for rooms). Point the client's skills setting at `dist/mcp-only/skills/`, or keep `AGENTS.md` in the project.

```json
{ "mcpServers": { "scd-studio": { "command": "uvx",
  "args": ["--from", "<ABSOLUTE PATH TO THIS FOLDER>/server", "scd-studio"],
  "env": { "SCD_ROOMS_DIR": "<ABSOLUTE PATH FOR PROJECT ROOMS>" } } } }
```

### Apps without MCP

Attach `dist/no-mcp/instructions.md` (all six skills in one file) and open `dashboard.html` for the screens in demo mode. There are no room tools, so keep findings and approvals in your own tracker.

### Who you are in a room

The server acts as the operating-system login the app runs under (or `SCD_USER`). New rooms use your "Your name" setting (`SCD_USER_NAME`), else your account's full name. People not in a room's people list can view but not decide. Add a release authority before the first release. When a room is in a git repository, **Sync with team** appears next to Edit project.

### Approvals need a screen

Approval tools are app-only by design. In an app that does not show MCP Apps, the AI can propose, read and search, but people approve on the screens (Claude Desktop or another MCP Apps host).

## Standards and supported platforms

The studio is built on open standards so it is not tied to one AI app: Agent Plugins for packaging, Agent Skills for instructions, MCP and MCP Apps for tools and screens, and JSON Schema for every contract.

### Standards followed

| Standard | How it is used |
| --- | --- |
| [Agent Plugins 1.0.0](https://agent-plugins.org/) | `plugin.json` (standard fields only) and `mcp.json` with stdio servers; checked by `tools/validate_plugin.py` |
| Agent Skills | Six skills, each `skills/<name>/SKILL.md` with `name` matching the folder and a what-and-when description; checked by the same validator |
| Model Context Protocol (MCP) | Three stdio servers built with the MCP Python SDK; tool results carry text and structured content |
| MCP Apps | Screens as `ui://` HTML resources with tool `visibility` (`model`, `app`), an empty content security policy (no network), the official `@modelcontextprotocol/ext-apps` SDK |
| Claude Desktop Extensions (MCPB) | `.mcpb` bundle, manifest version 0.4, `uv` server type, `user_config` for the rooms folder and your name |
| JSON Schema 2020-12 | spec.json, room.json, roles.json, audit entries, manifests and view specs; Pydantic models and TypeScript types are generated from them |
| Oracle cartridge generator format | spec.json in `oracle-communications-studio-model-spec/v2`; governance kept under `x-scd` |
| W3C RDF, SHACL, JSON-LD | The SCD ontology as Turtle, SHACL shapes and a JSON-LD context |
| TM Forum Open APIs | The ontology maps an order-contract interface to the TMF Open API specification it matches (a SKOS relatedMatch) |
| WCAG 2.2 A/AA | Every screen scanned with axe-core in light and dark themes; keyboard-only walk-through |
| CycloneDX | Software bill of materials for Python and npm dependencies |

### Supported AI apps

| App | Skills | MCP servers | Screens (MCP Apps) | Package |
| --- | --- | --- | --- | --- |
| Claude Desktop | Yes (with the plugin) | Yes | Yes | `.mcpb` (+ optional Claude plugin) |
| Claude Code, Cowork | Yes | Yes | Where the host shows MCP Apps | `dist/claude/` marketplace |
| claude.ai chat | Yes | No (local servers do not run there) | No | `dist/claude/` upload zip |
| Codex CLI and app | Yes | Yes | Where the host shows MCP Apps | `dist/agent-plugin/` |
| VS Code, Cursor, GitHub Copilot and other Agent Plugins clients | Yes | Yes | Where the host shows MCP Apps | `dist/agent-plugin/` |
| Any MCP client | Via `AGENTS.md` or skills folder | Yes | Where the host shows MCP Apps | `dist/mcp-only/` |
| Apps without MCP | `instructions.md` | No | Demo dashboard only | `dist/no-mcp/` |

### Supported computers

| Operating system | Architectures | Python |
| --- | --- | --- |
| macOS | Intel and Apple silicon | 3.11 to 3.14 |
| Windows | x64 and Arm | 3.11 to 3.14 |
| Linux | x64 and Arm | 3.11 to 3.14 |

CI installs the Claude Desktop bundle and the three console commands and creates a room on macOS Intel, macOS Apple silicon, Windows and Linux, with Python 3.11 and 3.14. Rooms, the audit log and roles are written as UTF-8 with LF line endings, so mixed teams share rooms through git without changing a byte.

## Build, test and contribute

You change only `plugin/` and `web/src`; two commands regenerate everything else, and CI checks every pull request on four operating systems.

### Build

```bash
npm ci --prefix web                    # once: Vite, Preact, diagram libraries, test and governance tools
pip install ./plugin/server playwright datamodel-code-generator pip-licenses cyclonedx-bom
python3 build.py                       # screens -> plugin/server/scd_studio/ui (one self-contained HTML each)
python3 tools/export_targets.py        # every package in dist/
```

Open `web/dist/dashboard.html` for the demo-mode dashboard, with no host needed.

### Test

```bash
npm test --prefix web                                                    # Vitest: model, rules, Ajv validation, components
for t in tests/test_*.py tests/browser/test_*.py; do python3 "$t"; done  # server, parity, contracts, Playwright
python3 tools/validate_plugin.py plugin                                  # Agent Plugins + Agent Skills conformance
python3 tools/governance/licenses.py && python3 tools/governance/sbom.py # licence policy and SBOM
```

| Test area | What it checks |
| --- | --- |
| `tests/test_server.py` | The full workflow through the MCP server |
| `tests/test_parity.py` | `web/src/rules.ts` (demo mode) stays in step with `rules.py` (authoritative) |
| `tests/test_contracts.py` | Schemas, Pydantic models and TypeScript types match |
| `tests/test_team_git.py` | Sharing rooms through git, audit union merge |
| `tests/test_uploads_not_shared.py` | Uploaded documents are never committed |
| `tests/browser/` | Playwright walk-throughs of every screen with zero console errors; axe-core accessibility; host bridge |
| `tests/smoke_install.py` | Installs and starts the servers on each OS and Python version |

### Continuous integration

The `ci` workflow runs on every push and pull request:

1. **build-and-test:** contracts up to date, type check and Vitest, build screens, Python and browser tests, plugin conformance, export targets, `claude plugin validate`.
2. **install-matrix:** macOS Intel, macOS Apple silicon, Windows and Linux, each with Python 3.11 and 3.14; dependencies must come from wheels.
3. **governance:** wheels for every platform, licence policy (copyleft refused), CycloneDX SBOM, gitleaks and offline secret scans, append-only audit check.

### Contributing a change

1. Branch from `main`.
2. Edit `plugin/` (skills, server, ontology) or `web/src` (screens).
3. Run `python3 build.py` and `python3 tools/export_targets.py`, then the tests.
4. Open a pull request; CI runs the checks above.
5. After merge, install the rebuilt `.mcpb` or plugin package.

### Technology stack

| Layer | Technology |
| --- | --- |
| MCP server | Python 3.11+, MCP Python SDK, stdio, local files and git |
| Contracts | JSON Schema 2020-12; jsonschema on the server, precompiled Ajv in the screens |
| Graphs and documents | NetworkX; pdfplumber, python-docx, openpyxl, python-pptx, lxml with standard-library fallbacks; SQLite FTS search |
| Screens | Preact 11, TypeScript, Vite + vite-plugin-singlefile, MCP Apps SDK |
| Diagrams | Cytoscape.js; React Flow on preact/compat with dagre |
| Tests | Vitest, Playwright, axe-core, Python tests |
| Governance | pip-licenses, license-checker, cyclonedx-bom, cyclonedx-npm, gitleaks |

## Known gaps

- Claude is not yet on the Agent Plugins compatible-clients list; Codex, VS Code, Cursor, GitHub Copilot and others are.
- `tools/validate_plugin.py` uses a transcribed `mcp.schema.json` and a rebuilt `plugin.schema.json`; also run the official schemas.
- `web/src/rules.ts` (demo mode) and `rules.py` (authoritative) must be kept in step by hand; `tests/test_parity.py` catches drift.
- Each screen is one self-contained file (0.75 to 1.5 MB) because MCP App resources must be; the project room carries every view so one screen gives the whole room.
- Accessibility scans cover every screen, but dialogs and drawers are not scanned yet.
- Commands and hooks for clients other than Claude stay in `adapters/` until each client's namespace is published.

## Glossary

| Term | Meaning |
| --- | --- |
| Project room | One telecom design initiative: its sources, items, findings, plan, outputs and handoff, stored as a folder |
| Item | Something extracted from a source with its evidence: a requirement, decision, assumption, dependency or SCD entity |
| Finding | A gap, conflict or open question with an owner, severity and blocking stage |
| Interpretation | The AI's reading of the fulfillment flow, which a reviewer confirms or corrects |
| Input package | The frozen, approved inputs of a plan task; a digest detects later changes |
| Baseline | An approved, validated version of spec.json, kept as `specs/vN.json` |
| Bundle | The released handoff: spec.json, evidence manifest, validation report, generation summary, change list |
| Rework | Reopening approved tasks after a baseline, with the approved baseline kept until a new one is approved |
| SCD | Oracle Communications Service Catalog and Design |
| PS, CFS, RFS | Product Specification, Customer Facing Service, Resource Facing Service |
| OSM COM / SOM | Order and Service Management, customer order and service order layers |
| UIM | Unified Inventory Management |
| ASAP | Automated Service Activation Program |
| MCP | Model Context Protocol: how an AI app calls tools on a server |
| MCP App | An HTML screen a server provides, which the host shows inside the chat |
| Host | The AI app that runs the plugin: Claude Desktop, Claude Code, Codex, VS Code and others |

## Sources

- This repository: `README.md`, `plugin/`, `web/src`, `adapters/README.md`, `dist/agent-plugin/INSTALL-codex.md`, `.github/workflows/ci.yml` (read on 30 November 2026)
- [Agent Plugins 1.0.0](https://agent-plugins.org/)
- [uv](https://github.com/astral-sh/uv)
