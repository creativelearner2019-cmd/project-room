---
name: scd-gap-analysis
description: Finds gaps, conflicts, ambiguity, missing mandatory configuration, incomplete service-to-resource mappings and ownership gaps in a telecom project room, and raises each as a finding with a plain-language explanation, owner, severity, blocking stage and a suggested answer. Use after extraction, after a source changes, when a task fails validation, or when the user asks what is missing or why the room is not ready.
license: Apache-2.0
compatibility: Uses the scd-studio MCP server tools get_room and propose_items.
metadata:
  plugin: scd-developer-assistant
  version: "0.1.0"
---

# Gap analysis

## Steps

1. `get_room`. Work only from the room's items, links, sources and existing findings.
2. Check every rule in [gap rules](references/gap-rules.md). Skip anything already raised.
3. For each gap, propose a finding through `propose_items(findings=[...])` with:
   `title`, `category`, `severity` (high/medium/low), `explanation` (one or two sentences a
   business reader understands), `owner` (a named person from the room), `blocks`
   (`plan` or `handoff`), `question` (what a person must answer), `sample` (a suggested
   answer, clearly a suggestion), `ev` (source sections) and `affects` (item ids).
4. Tell the user how many findings block the plan and how many block the handoff, and open
   the project room screen with `open_project_room`.

## Must not

- Answer your own questions or mark a finding resolved. Answers come from people.
- Downgrade severity to make the room look ready.
- Raise a finding without an owner. If nobody fits, use the room owner and say so.
- Raise a finding for something the SCD ontology allows. Rules with severity `warning` in
  `check_model` (for example a product specification with no CFS and no fulfillment pattern) are
  accepted design choices, not gaps; they stay visible under Model completeness. This holds even when
  a source document asks to "confirm" such a choice.
