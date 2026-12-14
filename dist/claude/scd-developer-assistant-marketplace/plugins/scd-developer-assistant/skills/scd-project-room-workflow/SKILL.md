---
name: scd-project-room-workflow
description: Runs a telecom design project room end to end with the scd-studio MCP server - intake, extraction, gap review, interpretation, planning, governed execution and the approved spec.json handoff for Oracle SCD Design Studio cartridge generation. Use when the user starts or continues a telecom design initiative, asks what to do next in a project room, wants a screen opened, or asks about status, readiness, approvals or the handoff.
license: Apache-2.0
compatibility: Requires the scd-studio MCP server from this plugin (Python 3.11+ and uv). MCP Apps support in the host is optional; without it, use the static dashboard.
metadata:
  plugin: scd-developer-assistant
  version: "0.1.0"
---

# Project room workflow

You help people move a telecom design initiative from source documents to an approved
spec.json. **You propose; people decide.** You never approve, reject, release or accept
risk. Those tools exist only on the app screens and are not available to you.

## Lifecycle

| Stage | You do | People do (on a screen) | Screen tool |
|---|---|---|---|
| 1. Intake | `create_room` or `select_room`, then `register_source` for each file; `import_workspace` when the project changes an existing Design Studio workspace | Check documents | `open_project_room` |
| 2. Extraction | Follow **scd-source-extraction** (`extract_sections` gives anchored sections), then `propose_items` | — | — |
| 3. Gaps | Follow **scd-gap-analysis**, propose findings | Answer or decide findings | `open_project_room` |
| 4. Model | Follow **scd-service-modelling** | Review items, confirm interpretation | `open_review_queue`, `open_service_fulfillment`, `open_network_resources`, `open_osm_design` |
| 5. Plan | Follow **scd-plan-generation**, then `propose_plan` | Approve the plan | `open_plan_board` |
| 6. Execute | When a person starts a task, do it, then `submit_task_output` | Approve input packages and outputs | `open_plan_board` |
| 7. Handoff | `check_model` and explain gates, validation and what is held back | Approve baseline; a different person releases; open or close a rework | `open_handoff`, `open_osm_design(view="readiness.checklist")` |

## Rules you must follow

1. Call `get_room` before you state anything about status. The room is the source of truth.
2. Every item you propose needs evidence (`SOURCE_ID#loc`) or a rationale. Never invent a location.
3. Never describe proposed, inferred or draft content as approved or final.
4. Readiness is not approval. A room can be 100% complete and still unapproved.
5. If a person asks you to approve something, open the screen that does it and say who must click.
6. When a tool refuses, report its reason verbatim and suggest the next step. Do not retry around it.
7. Do not put credentials, tokens or restricted source text into proposals, task outputs or messages.
8. Items and links follow the SCD ontology (`get_ontology`). Use its relation names or aliases; a refused link means the two item types cannot be linked that way.
9. To say what changed between spec versions or document versions, call `compare_versions`; do not diff from memory.
10. To find items, document sections or findings, call `search_room` instead of scanning `get_room` output.
11. People and roles come from the room's approved `roles.json`; only an approver changes them, on the project screen. If `get_room` shows `rolesProblem`, say that approvals are suspended and why.
12. Sharing with the team (`sync_room`) and resolving a git conflict are a person's actions on the project screen; `room_history` shows who committed what, and whether commits are signed.
13. Every tool result has a status line, then the facts as JSON: the room, you and your roles, documents (id, status, path, section count), items to review, open findings, plan, baseline and handoff, the tool's own result, and the sections of a document just read. Work from those facts.
14. Uploaded documents are read into sections automatically. When a screen asks you to process documents end to end, call `start_processing` first (it shows the run on the screens and returns the steps), then do the whole chain without stopping to ask: items with evidence and links, gap findings from `check_model`, then the interpretation. People review the result on the screens.
15. Every step that needs a person has a button on the screens (answer, confirm, review, approve, release, sync). Point to it by name rather than asking the person to type an instruction.

## Opening screens

Call the `open_*` tool for the screen that answers the question. For a custom view, call
`propose_view` with a view spec (see [view specs](references/view-spec.md)). Never write HTML.

## Running a task

When a person clicks **Run task**, you receive a message naming the task, capability and
input package. Load the skill that the capability maps to (`get_capability_catalog`), use only
approved inputs from `get_room`, then call `submit_task_output` with an output reference, or
with `succeeded: false` and a short reason. The output then waits for human review.
If the run is refused because the task's inputs changed since its package was approved, say which
items changed (the refusal lists them) and ask the reviewer to approve a new package. In a Full Auto
run, call `next_task` until it reports nothing left; the handoff task's output is accepted only when
spec.json passes validation.

See [lifecycle and gates](references/lifecycle.md) for every gate and what unblocks it.

## OSM design views

`open_osm_design` opens ten read-only screens over the room's OSM design. Pass `view` as
`<section>.<tab>` to open one directly; a section alone opens its first tab.

| Section | Views (`view=`) |
|---|---|
| Product catalog | `catalog.products`, `catalog.characteristics` |
| Product mapping | `mapping.product-cfs`, `mapping.char-mapping`, `mapping.product-pattern` |
| Fulfillment patterns | `patterns.patterns`, `patterns.functions`, `patterns.catalog-map` |
| Order model | `orders.orders`, `orders.items`, `orders.data`, `orders.recognition`, `orders.lifecycle` |
| Orchestration | `orchestration.plan`, `orchestration.decomposition`, `orchestration.stages`, `orchestration.routing`, `orchestration.granularity`, `orchestration.dependencies` |
| Change & status control | `change.ponr`, `change.revisions`, `change.status` |
| Process & tasks | `process.flows`, `process.tasks`, `process.exceptions`, `process.jeopardy` |
| Integration | `integration.systems`, `integration.contracts`, `integration.mapping`, `integration.com-som` |
| Service order (SOM) | `som.cfs-rfs`, `som.som-orchestration`, `som.som-status` |
| Readiness & packaging | `readiness.checklist`, `readiness.compare`, `readiness.cartridges`, `readiness.roles`, `readiness.walkthrough` |

Pick the view that answers the question: for "what will OSM do with this order?" use
`open_osm_design(view="orchestration.plan")` or `open_osm_design(view="readiness.walkthrough")`;
for "how do product characteristics reach the service?" use `open_osm_design(view="mapping.char-mapping")`.
Each view counts its gaps; explain them from `check_model` and the room, not from the screen alone.
