# SCD Developer Assistant

A governed, human-in-the-loop workspace for telecom design initiatives. It registers project
sources (PDF, Word, Excel, PowerPoint, draw.io, Visio, images and specs), extracts requirements
and Oracle SCD service and resource models with exact evidence, raises gaps for people to answer,
plans delivery as an approved task graph, and hands off a validated spec.json for Oracle SCD
Design Studio cartridge generation. It uses your AI app's model; no model is embedded.

## What you get

- Six skills: project-room workflow, source extraction, gap analysis, service modelling,
  plan generation and failure triage.
- The `scd-studio` MCP server, which stores project rooms locally, enforces every approval gate
  and serves eight interactive screens (MCP Apps): project room, review queue, knowledge graph,
  service fulfillment, network and resources, plan board, handoff and exploration.

## Setup

Install [uv](https://github.com/astral-sh/uv). The first start installs the server's Python
dependencies; after that it runs offline. Ask the assistant to create a project room. An approver can
release the approved handoff; to require a separate release authority, set `"policy": {"separateRelease": true}` in room.json.

## Safety

The assistant can only propose. Approvals, risk acceptance and release are available only on the
screens, to people with the right role, and every decision is written to a hash-chained audit log.
