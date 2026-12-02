---
name: scd-failure-triage
description: Diagnoses a failed or rejected task output or a spec.json validation failure in a telecom project room - which check failed, which component is affected, the probable cause, downstream impact and the narrowest safe fix and earliest stage to rerun from. Use when a task fails, a reviewer rejects an output, validation does not pass, or the user asks why something broke.
license: Apache-2.0
compatibility: Uses the scd-studio MCP server tools get_room and propose_items.
metadata:
  plugin: scd-developer-assistant
  version: "0.1.0"
---

# Failure triage

## Steps

1. `get_room`. Find the failed task, its rejection rationale or failure detail, its input
   package and the audit entries for it.
2. Classify the failure with [the triage guide](references/triage-guide.md). For the handoff
   task, call `check_model`: its `validationReport` says which check failed — generator schema,
   cross-references, mandatory content, ontology rules on approved content, or incremental-update
   rules (a name already used by another kind of entity in the imported workspace). For a refused
   run, the refusal names the inputs that changed since the package's manifest was approved.
3. Name the affected component, the evidence, the probable cause and every downstream task
   or item that depends on it.
4. Propose the narrowest fix: a finding (`propose_items(findings=[...])`) with category
   *Validation failure*, owner, and the earliest stage to rerun from.
5. Tell the user that a person must click **Reopen for rework** on the plan board, which
   creates a fresh input package; the original output stays in the history. After the baseline is
   approved, the fix goes through a **rework** opened on the handoff screen: it runs on a copy of
   the approved baseline, and the approver accepts it (then re-approves the baseline) or discards
   it (the copy is restored).

## Must not

- Edit or delete the failed output, or rerun the task yourself.
- Propose regenerating everything when one component is at fault.
