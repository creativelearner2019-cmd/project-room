# SCD Developer Assistant

A governed, human-in-the-loop workspace for telecom design initiatives. It registers project
sources (PDF, Word, Excel, PowerPoint, draw.io, Visio, images and specs), extracts requirements
and Oracle SCD service and resource models with exact evidence, raises gaps for people to answer,
plans delivery as an approved task graph, and hands off a validated spec.json for Oracle SCD
Design Studio cartridge generation. It uses your AI app's model; no model is embedded.

## How it works

Create a project room and add the initiative's sources: BRDs, specifications, spreadsheets, diagrams
or an existing Design Studio workspace. The assistant reads them into the Oracle SCD service model
(Product Specification, CFS, RFS and resources) and links every item to the page, slide, sheet cell
or diagram shape it came from. Gaps, conflicts and missing configuration become findings with an
owner and a suggested answer. People review and approve on the plugin's screens; the approved plan
then runs task by task and ends in a versioned, validated spec.json bundle for Design Studio.

## What you can do

- **Start from your documents.** "Create a project room for my order-to-activate initiative and
  turn the BRD and specs I upload into a reviewed SCD model."
- **See what is missing.** "Show the open gaps and conflicts in this project room, who owns each
  one, and what is blocking the plan."
- **Check the OSM design.** "Show me the orchestration plan OSM would build for the broadband
  product, and walk a sample order through it."
- **Get to a cartridge-ready handoff.** "Propose an execution plan for the approved model and
  prepare a validated spec.json for Design Studio cartridges."

## What's included

- **Skills:** `scd-project-room-workflow`, `scd-source-extraction`, `scd-gap-analysis`,
  `scd-service-modelling`, `scd-plan-generation` and `scd-failure-triage`.
- **Local MCP servers:** `scd-studio` stores project rooms on your computer and enforces every
  approval gate; `scd-docparse` and `scd-workspace` (optional, read-only) parse documents and read
  existing Design Studio workspaces.
- **MCP Apps:** project room, review queue, knowledge graph, service fulfillment, network and
  resources, OSM design, plan board, handoff and exploration. OSM design holds ten read-only views:
  product catalog, product mapping (including characteristic mapping), fulfillment patterns, order
  model, orchestration (with a plan preview), change and status control, process and tasks,
  integration, service order (SOM), and readiness and packaging (configuration checklist,
  cartridges and a sample-order walkthrough).

## Setup

Install [uv](https://github.com/astral-sh/uv). The first start installs the server's Python
dependencies; after that it runs offline. Ask the assistant to create a project room. An approver can
release the approved handoff; to require a separate release authority, set `"policy": {"separateRelease": true}` in room.json.

## Safety

The assistant can only propose. Approvals, risk acceptance and release are available only on the
screens, to people with the right role, and every decision is written to a hash-chained audit log.
