# Telecom Design Workspace — Skills, Plugin & MCP Build Plan

> Snapshot of the Claude Doc (https://claude.ai/artifact/WDyaSCxroUkwGqDgyqa8ME), revision 28. The live document is the source of truth. Companion: [build roadmap](build-roadmap.md).

2026-11-27 · @Creative Learner

## Design principle

The AI proposes; code decides. The only external system assumed is the Oracle SCD Design Studio cartridge generator, which the requirement names as the consumer of spec.json.

- **Skills** hold the judgment work and run on the host's AI: reading sources, spotting gaps, proposing models and plans.
- **MCP servers** hold all state and enforce every gate in deterministic code: approvals, readiness, invalidation, validation.
- **MCP Apps** give people a screen inside the AI host to review and approve.

SKILL.md and MCP are both supported across hosts, which meets the portability requirement in epic 1.1.

## Skills

Six skills cover the judgment work. Each ships with its reference material: the SCD vocabulary, extraction schemas, the gap rules catalog, the capability catalog and examples.

| Skill | What it does | Epics |
| --- | --- | --- |
| scd-source-extraction | Reads sources and pulls out requirements, decisions, assumptions, gaps, dependencies and domain entities. Each item gets an exact evidence pointer and a confidence score, is matched to the SCD vocabulary and saved as Proposed. | 1.3 |
| scd-gap-analysis | Finds conflicts, ambiguity, missing mandatory settings and ownership gaps. Writes a plain-language explanation and suggested fix for each, plus the earliest stage where it must be fixed. | 1.4 |
| scd-service-modelling | Proposes links from Product Spec to CFS, RFS, resources and network entities, plus fulfillment patterns, decomposition and orchestration, and downstream systems. | 2.1–2.3 |
| scd-plan-generation | Turns the approved graph into a proposed task graph, mapping each task to a capability in the catalog. | 2.4 |
| scd-failure-triage | Works out why a run or validation failed, which component is affected, and the narrowest safe fix. | 1.5 |
| scd-project-room-workflow | The guide skill: explains the room's lifecycle and which tool to call at each stage, so every host follows the same process. | All |

## Plugin: scd-developer-assistant

One plugin, packaged to the [Agent Plugins 1.0.0](https://agent-plugins.org/specification) standard, which defines two portable component types: skills and MCP servers.

- **`plugin.json`****:** the manifest, using only the standard's fields (name `scd-developer-assistant`, version, description, licence Apache-2.0, keywords).
- **`skills/`****:** the six skills, each a folder with `SKILL.md` and `references/`, following the Agent Skills format.
- **`mcp.json`****:** one stdio server, `scd-studio`, started with `uvx --from ${PLUGIN_ROOT}/server scd-studio`; room data lives in `${PLUGIN_DATA}/rooms`.
- **MCP App screens:** served by the MCP server as `ui://` resources, so they travel with the standard MCP component.
- **Commands and hooks:** not v1 component types. They sit in an `adapters/` folder outside the plugin until each client's namespace is confirmed; every gate is already enforced by the server.

Per epic 1.1, client-specific additions (commands, hooks, settings) go in reverse-domain extension folders, which clients that don't recognise them ignore. The skills, schemas and MCP contract stay the same everywhere.

## MCP servers

As built, the three roles below live in one core server, scd-studio, so a host needs to start only one process. Two optional read-only companions, scd-docparse and scd-workspace, ship beside it. None contains an AI model.

1. **scd-project-room (core)**
   - **Rooms and sources:** register sources with checksum, version, classification and permission context; compare versions.
   - **Item lifecycle:** one shared status model, with rationale required where the rules demand it.
   - **Knowledge graph:** nodes and links, traversal and impact analysis. A change automatically sends affected items back for review.
   - **Reviews and audit:** role checks, separation of duties, and an append-only, hash-chained audit log stored as git-versioned JSON, with no managed database.
   - **Readiness:** technical readiness kept separate from formal approval.
2. **scd-execution**
   - Plan versions and plan approval.
   - Decides when a task can run.
   - Builds input packages with a manifest that can't be changed afterwards.
   - Keeps run records and output status, so failed or unapproved outputs can't be used downstream.
   - Supports targeted rework on a copy of the baseline.
3. **scd-spec-handoff**
   - Builds spec.json from the approved baseline only.
   - Checks it against the schema, cross-references, mandatory fields and incremental-update rules.
   - Produces the bundle: spec.json, evidence manifest, validation report, summary and checksum.
   - Compares versions and stamps Draft exports.

**Optional connectors** (declared as optional dependencies under epic 1.1):

- **Document parser:** text from PDF, Word, Excel, draw.io or Visio with location anchors.
- **Design Studio workspace reader:** reads an existing workspace as the starting baseline for incremental updates.

Jira: use an existing Jira connector rather than building one.

**As built, the optional connectors are two companion servers, and scd-studio also offers both functions itself:**

- **scd-docparse:** `parse_document` returns sections with location anchors (`p.4 §6.1`, `§2 Router ownership`, `Slide 3 · shape 2`, `Mapping!R12`, `Flow · connector 7`) and diagram links from PDF, Word, Excel, PowerPoint, Visio, draw.io, Markdown, HTML, CSV, JSON and YAML. Office and Visio files are read with the standard library. PDF uses pypdf or pdftotext when present. Images and scanned PDFs stay with the host AI's vision. In scd-studio the same parser is the `extract_sections` tool.
- **scd-workspace:** `read_workspace` and `check_workspace` read an existing Design Studio workspace (OSM COM/SOM, UIM, Network Inventory, ASAP). They inventory projects and native entities (`.cmnProduct`, `.custSrvc`, `.productSpec`, `.orderComponentSpec` under FUNCTION/SYSTEM, `.srvcSpec` …), map them to ontology classes and check the workspace contract (flat layout, root files, builder order, descriptor dependencies, schema bundles). In scd-studio, `import_workspace` makes such a workspace the project's baseline: spec.json then records new, changed, unchanged and untouched entities, and a name clash with another kind of existing entity fails validation.

## Ontology and rules

One machine-readable file, `scd-ontology.json`, is the single source for item types, link types and completeness rules. The server enforces it, the screens preview it, and the skills read a generated reference. OWL/Turtle, SHACL and JSON-LD copies are generated from it for standard RDF tools.

- **Classes (47):** every entity of the Design Studio cartridge ontology, in layers:
   - governance: requirement, decision, assumption;
   - catalog: domain, product specification, CFS, characteristic;
   - fulfillment: fulfillment pattern, function, downstream system, granularity, routing rule;
   - PSR: functional area, provider function, action type, relationship type, mapping rule, parameter binding, transformation sequence;
   - OSM orchestration: order, order item, orchestration process, sequence and stage, subprocess, manual and automation task, decomposition rule, hosted specification, fulfillment mode, composite view;
   - runtime: recognition rule, XQuery, event handler, control data, integration contract, concurrency model;
   - lifecycle: fulfillment state map, state composition rule, lifecycle policy, point of no return;
   - security: role, workgroup;
   - service and resource: RFS, logical and physical resource, network entity.
  Each class carries its Design Studio native type (which the workspace reader uses to classify files), its allowed properties, and the spec.json section and fields it fills.
- **Relations (**62): each lists the item types it may link and its aliases. Ordered links take a position (step 3, stage 2, task 1). The server refuses a link whose type is not allowed between its two item types, and names the relations that are.
- **Completeness rules (****45****):** examples:
   - every product specification is realized by a CFS or a resource specification, but not both;
   - every product selects a fulfillment pattern and has a domain;
   - every pattern orders at least one function, with unique positions;
   - every CFS needs an RFS when UIM is in scope;
   - every characteristic has a data type and an owner;
   - no cycles in the function sequence.
   - every order item represents a product or service, and every order has items;
   - every sequence belongs to a process, every stage to a sequence, every task to a subprocess, with unique positions;
   - every automation task invokes a system (and should use an XQuery);
   - every manual task should be permitted to a role;
   - decomposition, routing, mapping, binding and transformation rules name what they act on;
   - every point of no return names what it limits and after which function.
  Blocking rules on approved content stop baseline approval and fail the handoff.
- **TM Forum SID alignment:** SKOS-style matches to SID v22.
   - Exact matches: ProductSpecification, CustomerFacingServiceSpec, ResourceFacingServiceSpec, LogicalResourceSpec and PhysicalResourceSpec.
   - Link associations: ProductSpecRealizedAsCFSSpec, ProductSpecRealizedAs and RequiresResourceFacingServiceSpec.
   - Each mapping also names the TMF620, TMF633 or TMF634 Open API field.
   - Entities SID does not cover keep the same checks; only their SID field differs. They are anchored to Design Studio native types, and SID gets a mapping only where one honestly exists:
      - close matches: order (ProductOrder/ServiceOrder, TMF622/641), order item, action type (ItemActionType), relationship type;
      - related matches: process, sequence and stage, subprocess and tasks (TMF701 process and task flows), hosted specification (TMF Open API), state map and lifecycle policy (TMF622 order state), roles and workgroups (TMF669 PartyRole), integration contracts (ODA Component API);
      - no match: the OSM- and PSR-specific rules and resources; the generated OWL file writes no SID mapping triple for these.

**spec.json format:** the handoff now writes the cartridge generator's own input format, `oracle-communications-studio-model-spec/v2` (the `studioModel` sections). Governance goes under `x-scd`, which the generator ignores. A round-trip test confirmed the format end to end: it released Northstar's spec.json, ran the generator skill on it, then read the generated workspace back with scd-workspace and imported it, with the released product and CFS matched as unchanged.

**Handoff validation (validation-report.json):** five checks:

- the generator schema (JSON Schema 2020-12, checked against the generator's own example spec);
- cross-references between mappings and entities;
- mandatory content;
- the ontology's blocking rules on approved content;
- incremental-update rules.

The handoff task fails with the reasons when any check fails.

**Execution and versions:**

- Approving an input package writes its manifest once with a SHA-256 digest. A later change to those inputs blocks the run until a new package is approved.
- Each baseline approval keeps an exact copy of spec.json; any two versions, or a version and the draft, can be compared.
- After approval, a rework runs on a copy of the baseline. Accepting it needs a new baseline approval; discarding it restores the copy exactly.

**Stack as built:** the code now runs on the planned stack, shown in the Technology stack table above. The move kept MCP tool names, arguments, visibility and results, the ontology (1.2.0), spec.json and its fingerprints, the validation report, the audit chain and roles digests. The knowledge graph keeps its original curved links and left-aligned labels. Visible differences: status colours were darkened slightly to meet WCAG 2.2 AA contrast, and each screen page carries only the diagram library it draws (about 0.75 MB for Project room and Handoff, up to 1.5 MB for Explore and the static dashboard). Inside a host, a tab for a screen that isn't on the page asks the assistant to open that screen.

## MCP Apps

Eight interactive screens run inside the AI host: seven fixed screens for review and approval, and one flexible exploration view.

| App | Purpose | Epics |
| --- | --- | --- |
| Review queue | The derived item next to its source evidence. Approve, approve with conditions, reject, edit, delegate or mark not applicable, with impact shown. | 1.2, 1.3 |
| Knowledge graph explorer | Move between connected items, filter by status, and see items affected by a change. | 2.1 |
| Service Fulfillment viewer | Order flow from intake to completion, catalog mapping, and an existing-vs-proposed comparison. | 2.2 |
| Network & Resource viewer | Links from CFS to RFS to resources, tracing back from a resource to its service requirements, and missing mappings. | 2.3 |
| Plan board | The task graph with parallel and sequential paths, blockers, approval of input packages, and run status. | 2.4, 1.5 |
| Readiness & gaps dashboard | Readiness shown separately for requirements, design, validation and approval; owners; blockers. | 1.4 |
| Handoff cockpit | Baseline approval, spec.json preview with Draft labelling, version comparison and bundle release. | 1.6 |
| Exploration view (flexible) | Custom views the AI proposes on request: a filtered graph, a comparison, a chart, a matrix. Read-only; views can be saved to the room. | 2.1–2.3 |

**Approval safeguard:** make the approve, reject and release tools callable only from the app's screen, never by the AI, so an approval always comes from a person clicking. Confirm that each target host supports this.

**How the exploration view stays safe**

- The AI proposes a view as a small JSON view spec, never as HTML or code. Our TypeScript code draws it.
- View types come from a fixed list: graph, flow, table, chart, matrix and version comparison. A `view` JSON Schema defines each one's options.
- scd-project-room validates every view spec against that schema before the screen draws it. An invalid spec is refused with a reason.
- The spec says which data to show (filters, item types, statuses), and the server fetches that data itself, so the AI cannot put invented numbers or items on screen.
- The view is read-only, with no approve or release controls. A change started from it goes to the review queue, as epic 2.2 requires.
- Restricted content stays hidden, because the server applies the same access rules as the fixed screens.
- Useful views can be saved by name to the room and reopened by anyone on the project.

For hosts without MCP Apps support, ship the same views as a static HTML dashboard that reads the room's JSON files, so portability still holds.

## Suggested build order

1. Schemas and the shared status model, then **scd-project-room**.
2. The extraction and gap skills, then the review queue and readiness apps.
3. The service modelling skill, then the graph, Service Fulfillment and Network & Resource apps.
4. **scd-spec-handoff** connected to the cartridge generator. This closes the loop from source to cartridge.
5. **scd-execution**, the plan board and the triage skill.
6. Package everything as the plugin and write the host compatibility matrix.

## Architecture

Four layers: the AI host runs the skills and screens, MCP servers enforce the rules, a git folder holds the state, and only an approved bundle reaches the cartridge generator.

*[Embedded diagram: see the live document]*

The host's AI only proposes through MCP tool calls; approvals come from people on the App screens, and the handoff server releases spec.json only from the approved baseline.

## Technology stack

Python runs the MCP servers and every deterministic rule; TypeScript builds the MCP App screens and the static dashboard. The two meet only at the JSON Schemas. Version 1 is local-only: everything runs on the user's machine over stdio, with no server to host. Everything is open-source and needs no database, hosted service or AI model of its own.

| Layer | As built | Why |
| --- | --- | --- |
| Server language | Python 3.11+ (CI on 3.12) | Deterministic rules, validation, spec assembly, parsing and git live here. |
| UI language and build | TypeScript, bundled by Vite with vite-plugin-singlefile into one self-contained HTML file per screen; `build.py` adds the seed room and the ontology, spec-schema and sample-workspace embeds | As planned. Each screen page carries only the diagram library it draws: about 0.75 MB with none, 1.05–1.2 MB with one, 1.5 MB for Explore and the dashboard. |
| MCP servers | Official MCP Python SDK, stdio only: scd-studio (core) plus scd-docparse and scd-workspace | Local-only: the host starts each as a process. No hosting, no network listener. |
| MCP App bridge | Official MCP Apps TypeScript SDK (`@modelcontextprotocol/ext-apps`): handshake, `tools/call`, `ui/message`, host theme and automatic size reports; a demo backend for the static dashboard; polling while an agent works | As planned. Approvals stay app-only tools. |
| Contracts | JSON Schema 2020-12 for spec.json, room.json, roles.json, audit entries, manifests and view specs; Pydantic models generated with datamodel-code-generator and TypeScript types with json-schema-to-typescript; a parity test that requires identical Python and TypeScript answers, including spec fingerprints | As planned. |
| Validation | jsonschema on the server, Ajv in the screens (validators precompiled, so no eval under a host's content policy); the earlier built-in validator kept only as a test cross-check | As planned. Messages keep their wording, checked on hundreds of broken specs. |
| Storage | Room folder of JSON and JSONL in git; sources stored by SHA-256; manifests, spec versions and rework copies as files | As planned. |
| Audit | Append-only JSONL, hash-chained; checked before every commit and in CI; merged as a union in git; signed commits with `SCD_GIT_SIGN=1` | As planned. |
| Index | SQLite with FTS5 full-text search (standard library), rebuilt from room.json when it changes; git-ignored | As planned. |
| Graph logic | NetworkX for graph queries, cycle checks and rework impact | As planned; results identical to before. |
| Document parsing | pdfplumber, python-docx, openpyxl, python-pptx and hardened lxml, with the standard-library readers as the fallback; images and scanned PDFs via the host AI | As planned; same section anchors, richer tables. |
| Screens | Preact 11 | As planned; screens pixel-identical to the earlier ones. |
| Diagrams | Cytoscape.js for the knowledge graph (including the OSM orchestration layer); React Flow on preact/compat with dagre for the service flow, interpretation flow and plan task graph | As planned. |
| Identity and roles | Host sign-in (SCD_USER or OS login) mapped to people in an approved `roles.json` with a digest recorded in the audit log; tampering suspends all roles; nobody changes their own roles | As planned. |
| Team working | Git: `sync_room` commits, pulls and pushes; audit.jsonl merges as a union; room.json and roles.json conflicts are resolved by a person; commits authored as the acting person; optional auto-commit | As planned. |
| Packaging | Python package run with uvx (three console commands); Agent Plugin (with a local Codex marketplace), Claude plugin, Claude Desktop .mcpb, MCP-only and no-MCP exports | As planned. |
| Quality | Vitest for the model, rules, validation and Preact components; Playwright walk-throughs with zero console errors; an axe-core accessibility scan (WCAG 2.2 AA) of every screen and a keyboard-only walk-through; Python tests for the server, parity, contracts, graphs, documents, governance, team git and the generator round trip; Agent Plugins and `claude plugin validate` checks | As planned. |
| Governance | pip-licenses and license-checker under one licence policy that refuses copyleft (GPL, AGPL, SSPL, BUSL); CycloneDX SBOM from cyclonedx-bom and cyclonedx-npm, including the npm runtime libraries; gitleaks; append-only audit check; GitHub Actions CI | As planned. |

**Later, not in version 1:** a shared HTTP server with OAuth, for teams that want one live room instead of git sync. It would be an optional, documented dependency under epic 1.1.

**Deliberately excluded:** embedded AI models, model API keys, LangChain-style frameworks, cloud databases, message queues, workflow engines and paid UI or graph libraries. Each would break the portability or cost rules.

## Packaging

The repository's `plugin/` folder is the Agent Plugin that clients install; everything else supports building and testing it.

```text
scd-developer-assistant/
├── plugin/                          # the Agent Plugin (installed by clients)
│   ├── plugin.json                  # manifest, $schema agent-plugins 1.0.0
│   ├── mcp.json                     # stdio server scd-studio (uvx, PLUGIN_ROOT / PLUGIN_DATA)
│   ├── skills/
│   │   ├── scd-project-room-workflow/   # SKILL.md + references/ (lifecycle, view specs)
│   │   ├── scd-source-extraction/       # supported inputs incl. PowerPoint, extraction guide
│   │   ├── scd-gap-analysis/            # gap rules
│   │   ├── scd-service-modelling/       # catalog and fulfillment patterns
│   │   ├── scd-plan-generation/         # planning rules
│   │   └── scd-failure-triage/          # triage guide
│   └── server/                      # Python package (pyproject.toml)
│       └── scd_studio/              # rules, room store, MCP server, catalog, ui/ (8 screens), seed/
├── web/                             # TypeScript screens, built into plugin/server/scd_studio/ui
├── adapters/                        # client-specific commands and hooks
├── tests/                           # workflow test through the MCP server
├── tools/validate_plugin.py         # Agent Plugins 1.0.0 + Agent Skills conformance check
└── build.py
```

**Release artefacts**

| Artefact | Contents | Used by |
| --- | --- | --- |
| Agent Plugin (`plugin/` folder) | plugin.json, mcp.json, six skills, the Python server with its eight screens | Any Agent Plugins client: Codex, VS Code, Cursor, GitHub Copilot and others |
| Static dashboard (single HTML file) | The same TypeScript screens in demo mode | Hosts without MCP Apps support, reviews and demos |
| Client adapters (`adapters/`) | Command prompts and hook rules per client | Added to the plugin once a client's namespace is confirmed |

**How it installs on a host**

1. Install `uv` once (open source). On first start it installs the `mcp` Python package; afterwards the server runs offline.
2. Install the `plugin/` folder with the client's Agent Plugins installer. The client starts `scd-studio` from `mcp.json`.
3. Ask the assistant to create a project room, optionally in a git folder; the server maps your OS login to the room's reviewer and approver roles.
4. Add a release authority to the room's people list, then run `tools/validate_plugin.py` and the client's own conformance checks.

Claude is not yet on the Agent Plugins compatible-clients list; Codex, VS Code, Cursor and GitHub Copilot are. The plugin itself contains nothing client-specific.

## Compatibility with apps that don't support Agent Plugins

The Agent Plugin in `plugin/` is the only source anyone edits. One command, `python3 tools/export_targets.py`, generates every other format from it, so skills, the server and the screens are never maintained twice.

| App | Generated output | What it gets |
| --- | --- | --- |
| Agent Plugins clients (Codex, VS Code, Cursor, GitHub Copilot and others) | `dist/agent-plugin/` | Everything, as the standard defines it |
| Claude Code and Cowork | `dist/claude/` marketplace (`.claude-plugin/plugin.json`, `.mcp.json`, skills, 7 commands, a guard hook) | Everything, plus `/` commands and a hook that blocks direct edits to room files. Passes `claude plugin validate` and installs cleanly |
| claude.ai Chat | `dist/claude/` upload zip (Customize > Plugins > Upload plugin) | Skills and commands; Chat ignores local MCP servers, so screens and gates need Cowork, Claude Code or Desktop |
| Claude Desktop chat | `dist/claude-desktop/*.mcpb` bundle (manifest 0.4, uv server) | The MCP server and its eight screens, with a folder picker for project rooms |
| Other MCP clients | `dist/mcp-only/` | `mcp-servers.json` to paste, the `skills/` folder, and an `AGENTS.md` index |
| Apps without MCP | `dist/no-mcp/` | One `instructions.md` with every skill, and the static dashboard in demo mode |

In apps without the MCP server, nothing enforces approvals, so every result stays a draft until a person approves it in their own tracker.
