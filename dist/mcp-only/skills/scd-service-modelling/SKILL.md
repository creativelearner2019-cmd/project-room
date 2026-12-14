---
name: scd-service-modelling
description: Builds the Oracle SCD service and resource model for a telecom project room - Product Specification to CFS to RFS to logical and physical resources, network entities and systems - and the order fulfillment pattern from intake through orchestration, activation, completion and exception paths. Use when the user asks to model services, map the catalog, trace a resource back to its service, or when a plan task uses the scd-service-modelling or scd-preparation capability.
license: Apache-2.0
compatibility: Uses the scd-studio MCP server tools get_room, get_ontology, propose_items, check_model and submit_task_output.
metadata:
  plugin: scd-developer-assistant
  version: "0.1.0"
---

# Service and resource modelling

## Steps

1. `get_room`. Use approved items as the base; treat proposed items as candidates only.
2. Read the [SCD ontology](references/ontology.md) (or `get_ontology`). Item types, link types and
   the completeness rules come from it; the server refuses a link whose type is not a relation
   between those two item types. It is aligned with TM Forum SID (product → CFS is
   ProductSpecRealizedAsCFSSpec, CFS → RFS is RequiresResourceFacingServiceSpec).
3. Complete the chain for every Product Specification using
   [modelling patterns](references/modelling-patterns.md). Propose missing links and items with
   `propose_items`; give evidence or a rationale for each. Give `product_spec` and `cfs` a `domain`
   (a `domain` item with `contains`, or `props.domain`) and, when the generator name differs from
   the label, `props.name`. Characteristics are `attribute` items with `props.dataType`
   (String, Number, Boolean, Date, DateTime, String (LOV)), linked with `has_attribute` and mapped
   product → CFS with `maps_attribute`.
4. Lay out each fulfillment pattern: a `fulfillment_pattern` item with `step 1`, `step 2` … links
   to its `fulfillment_step` items (this becomes `functionSequence` in spec.json), `next` between
   steps, an `on failure` path from every activation check, `executes on (API)` to the system, and
   `fulfils` links to the RFS each step realises. Link each product with `selects pattern (Domain)`.
5. When the sources describe OSM order handling (always for an OSM COM/SOM scope that goes past
   the catalog), model the orchestration layer with the same tools — every entity of the Design
   Studio cartridge ontology is a class:
   - orders and order items: `order_type` `has order item` `order_item_spec`, which `represents` the
     product (COM) or service (SOM) and is `orchestrated by` an `orchestration_process`;
   - `sequence 1…` → `orchestration_sequence`, `stage 1…` → `orchestration_stage`, which `runs`
     fulfillment functions; a function is `executed by` a `subprocess` with `task 1…` →
     `manual_task` / `automation_task`; automation tasks `invoke` a system and `use` an `xquery`;
     a `role` `permits` manual tasks;
   - decomposition, routing, mapping and transformation rules, parameter bindings, granularity,
     PSR functional areas, provider functions, action and relationship types, recognition rules,
     hosted specifications, event handlers, control data, integration contracts, state maps,
     lifecycle policies and the point of no return.
   Each becomes its own studioModel section in spec.json. Do not invent orchestration the sources
   do not describe; propose only what has evidence, and raise the rest as findings.
6. Call `check_model`. Fix what you can from sources; report the rest.
7. Where the chain cannot be completed from sources, do not invent it. Hand the gap to
   **scd-gap-analysis**; a blocking ontology rule that stays open is a finding.
8. If the project updates an existing Design Studio workspace (`workspace` in `get_room`), reuse
   existing entity names exactly so they show as changed or unchanged, not new; never propose a new
   item whose name is taken by a different kind of entity in the workspace.
9. Show the result with `open_service_fulfillment`, `open_network_resources` and `open_osm_design`
   (for example `open_osm_design(view="mapping.char-mapping")` for characteristic mappings).

## When running as a plan task

Use only the task's approved inputs. Write the model to the output reference named in the run
message, then call `submit_task_output`. If the inputs are insufficient, call it with
`succeeded: false` and say which item is missing.
