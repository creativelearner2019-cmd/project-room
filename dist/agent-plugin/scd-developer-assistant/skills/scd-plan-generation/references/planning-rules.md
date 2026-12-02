# Planning rules

Standard plan for an OSM cartridge preparation:

| Task | Capability | Depends on | Typical blockers |
|---|---|---|---|
| Apply approved input adjustments | `scd-preparation` | — | Plan-blocking findings |
| Check preparation inputs | `scd-validate-inputs` | adjustments | — |
| Map service and resource model | `scd-service-modelling` | adjustments | Incomplete-mapping findings |
| Assemble preparation package | `scd-package` | checks, mapping | — |
| Build and validate spec.json | `scd-spec-handoff` | package | Handoff-blocking findings |

- Tasks with the same predecessors and no dependency on each other run in parallel.
- A finding blocks the earliest task that would consume the item it affects.
- Keep plans small: one task per capability unless sources need separate scopes
  (for example separate COM and SOM cartridges).
- A new plan version is created when the current one is approved, needs re-review or has
  started running. A draft is replaced in place.
