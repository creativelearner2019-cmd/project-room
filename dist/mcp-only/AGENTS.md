# scd-developer-assistant — instructions for AI agents

This project uses the scd-studio MCP server (see mcp-servers.json; scd-docparse and scd-workspace are optional read-only companions) and the skills in `skills/`.
Read the skill whose description matches the task before acting.

| Skill | Use when |
|---|---|
| [`scd-failure-triage`](skills/scd-failure-triage/SKILL.md) | Diagnoses a failed or rejected task output or a spec.json validation failure in a telecom project room - which check failed, which component is affected, the probable cause, downstream impact and the narrowest safe fix and earliest stage to rerun from. Use when a task fails, a reviewer rejects an output, validation does not pass, or the user asks why something broke. |
| [`scd-gap-analysis`](skills/scd-gap-analysis/SKILL.md) | Finds gaps, conflicts, ambiguity, missing mandatory configuration, incomplete service-to-resource mappings and ownership gaps in a telecom project room, and raises each as a finding with a plain-language explanation, owner, severity, blocking stage and a suggested answer. Use after extraction, after a source changes, when a task fails validation, or when the user asks what is missing or why the room is not ready. |
| [`scd-plan-generation`](skills/scd-plan-generation/SKILL.md) | Turns the reviewed knowledge graph of a telecom project room into a versioned execution plan - a task graph with dependencies, parallel paths and blockers, each task mapped to a capability in the catalog - and submits it as a draft for human approval. Use when the interpretation is confirmed and the user asks for a plan, or when a material change sends the plan back for re-review. |
| [`scd-project-room-workflow`](skills/scd-project-room-workflow/SKILL.md) | Runs a telecom design project room end to end with the scd-studio MCP server - intake, extraction, gap review, interpretation, planning, governed execution and the approved spec.json handoff for Oracle SCD Design Studio cartridge generation. Use when the user starts or continues a telecom design initiative, asks what to do next in a project room, wants a screen opened, or asks about status, readiness, approvals or the handoff. |
| [`scd-service-modelling`](skills/scd-service-modelling/SKILL.md) | Builds the Oracle SCD service and resource model for a telecom project room - Product Specification to CFS to RFS to logical and physical resources, network entities and systems - and the order fulfillment pattern from intake through orchestration, activation, completion and exception paths. Use when the user asks to model services, map the catalog, trace a resource back to its service, or when a plan task uses the scd-service-modelling or scd-preparation capability. |
| [`scd-source-extraction`](skills/scd-source-extraction/SKILL.md) | Reads telecom project sources (PDF, Word, Excel, CSV, PowerPoint, draw.io, Visio, images, Markdown, JSON/YAML/XML specs) and extracts requirements, decisions, assumptions, dependencies and Oracle SCD domain entities (Product Specification, CFS, RFS, resources, network entities, systems, fulfillment steps) with exact evidence locations. Use when sources are added to a project room or the user asks to analyse, extract from or re-process documents. |

## Rules

- You propose; people decide. Approval, release and risk-acceptance tools exist only on the app screens.
- Call `get_room` before stating status. Never present proposed or draft content as approved.
- Every proposed item needs evidence (`SOURCE_ID#loc`) or a rationale.
