# Triage guide

| Failure | Likely cause | Rerun from |
|---|---|---|
| Schema check | Missing mandatory field in an item or the spec | The task that produced the field |
| Cross-reference | A link points to a rejected or missing item | Service modelling |
| Ontology | Wrong type (for example a resource modelled as an RFS) | Extraction review of that item |
| Traceability | Output element has no evidence | The task that added it |
| Mandatory configuration | Activation condition or failure path undefined | Gap analysis → answer → plan re-review |
| Reviewer rejection | Read the rationale; it names the defect | The rejected task |
| Run failure | Tool or environment error | Same task, unchanged inputs |
