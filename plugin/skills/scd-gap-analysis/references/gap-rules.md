# Gap rules

| Category | Raise when | Severity | Blocks |
|---|---|---|---|
| Conflict | Two items or sources state incompatible rules for the same thing | high | plan |
| Ambiguity | A flow, ordering or ownership can be read two ways | high | plan |
| Missing mandatory information | A step waits on a condition no source defines (for example "access ready"); a fulfillment pattern has no failure path | high if it affects orchestration or activation, otherwise medium | plan / handoff |
| Incomplete mapping | A CFS has no RFS; an RFS has no resource; a physical resource has no network entity or location | medium | handoff |
| Unsupported request | A source asks for something outside OSM COM/SOM, UIM, Network Inventory or ASAP scope | medium | handoff |
| Unverified assumption | An assumption with confidence below 0.7 | medium | handoff |
| Ownership gap | No team or system owns a step, resource or decision | medium | handoff |
| Inferred dependency | A system or step exists only by convention (status inferred) | low | handoff |
| Validation failure | A task output failed a check (from scd-failure-triage) | high | the failing task's stage |

Write the explanation as the effect on delivery: what cannot be configured or decided until
the question is answered.
