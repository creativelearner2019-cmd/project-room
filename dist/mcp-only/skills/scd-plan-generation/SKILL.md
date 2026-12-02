---
name: scd-plan-generation
description: Turns the reviewed knowledge graph of a telecom project room into a versioned execution plan - a task graph with dependencies, parallel paths and blockers, each task mapped to a capability in the catalog - and submits it as a draft for human approval. Use when the interpretation is confirmed and the user asks for a plan, or when a material change sends the plan back for re-review.
license: Apache-2.0
compatibility: Uses the scd-studio MCP server tools get_room, get_capability_catalog and propose_plan.
metadata:
  plugin: scd-developer-assistant
  version: "0.1.0"
---

# Plan generation

## Steps

1. `get_room` and `get_capability_catalog`.
2. Build tasks only from approved or reviewed content. For each task set `id` (T1, T2…),
   `title`, `capability` (must exist in the catalog), `deps` (task ids), `blockers` (open
   finding ids that must close first) and `detail` (one sentence).
3. Use [planning rules](references/planning-rules.md) to order tasks and find parallel paths.
4. `propose_plan(goal, tasks)`. Fix every reason the server gives for a refusal.
5. Explain the critical path, the parallel paths and what blocks the first task, then call
   `open_plan_board` so an approver can review it.

## Must not

- Approve the plan or start a run. A person does both on the plan board.
- Include a task whose capability is not in the catalog. Propose the gap instead.
