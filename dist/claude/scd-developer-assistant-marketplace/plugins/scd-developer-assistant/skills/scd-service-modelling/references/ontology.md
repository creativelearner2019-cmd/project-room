# SCD ontology 1.3.0 (generated — edit scd-ontology.json, not this file)

Item types and link types the server accepts. A link whose type is not a relation allowed between its two item types is refused.
Use the canonical id or any alias as the link `type`; put a qualifier in brackets, for example `uses pattern (Mobile)`, `step 3`, `maps to (auxiliary)`.

## Classes

| type | Meaning | SID | Properties | Design Studio |
|---|---|---|---|---|
| `requirement` | A normalized functional, integration, lifecycle, non-functional or delivery expectation. | noMatch | — | — |
| `decision` | A design decision accepted by an authorised person. | noMatch | — | — |
| `assumption` | A declared unresolved condition; qualifies items but never becomes an invented entity. | noMatch | — | — |
| `domain` | A line-of-business classification that contains product specifications and services. | closeMatch Category | `name`*, `displayName` | .cmnDomain |
| `product_spec` | Commercial product definition. | exactMatch ProductSpecification | `name`*, `domain`, `displayName` | .cmnProduct |
| `cfs` | Customer-visible service realization of a product. | exactMatch CustomerFacingServiceSpec | `name`*, `domain`, `displayName` | .custSrvc |
| `attribute` | A typed product, service or technical data element. | closeMatch ProductSpecCharacteristic | ServiceSpecCharacteristic | ResourceSpecCharacteristic | `name`*, `dataType`*, `enumValues`, `default` | — |
| `fulfillment_pattern` | A named, reusable execution route that orders fulfillment functions. | relatedMatch ProcessFlowSpecification | `name`*, `displayName`, `description` | .productSpec, .procPtrnType |
| `fulfillment_step` | A capability or stage such as provisioning, billing, inventory, shipping or activation. | relatedMatch TaskFlowSpecification | `name`, `stage` | .orderComponentSpec@FUNCTION |
| `system` | A named external executor or integration endpoint. | noMatch | `name` | .orderComponentSpec@SYSTEM |
| `rfs` | Technical service that supports a CFS (UIM service specification). | exactMatch ResourceFacingServiceSpec | `name` | .srvcSpec, .serviceSpec |
| `resource_logical` | Logical resource assigned to a service, such as a VLAN, IP block or number. | exactMatch LogicalResourceSpec | `name` | .resourceSpec |
| `resource_physical` | Physical resource such as a port, device or CPE. | exactMatch PhysicalResourceSpec | `name` | .deviceSpec, .equipmentSpec |
| `network_entity` | Network element or location that hosts resources. | relatedMatch ResourceSpecification | `name` | .networkSpec, .placeSpec |
| `functional_area` | Logical grouping of fulfillment behaviour in the PSR model. | noMatch | `name`, `displayName`, `description` | .funcArea |
| `provider_function` | PSR realization of a fulfillment capability; resolves to an OSM function. | noMatch | `name`, `displayName`, `description` | .provFunc |
| `action_type` | Requested operation such as add, modify, cancel or query. | closeMatch ItemActionType | `name`, `displayName`, `description` | .actionType |
| `relationship_type` | Named semantic connection, including product-to-CFS relationships. | closeMatch ProductSpecificationRelationship | `name`, `displayName`, `description` | .relType |
| `routing_rule` | Rule that selects a pattern, provider, system or execution branch. | noMatch | `name`, `displayName`, `description` | — |
| `granularity` | Operational unit of decomposition or execution. | noMatch | `name`, `displayName`, `description`, `type` | .orderComponentSpec@GRANULARITY |
| `order_type` | Native business order root (COM product order or SOM service order). | closeMatch ProductOrder | ServiceOrder | `name`, `displayName`, `description`, `scope` | .order |
| `order_item_spec` | Unit of commercial or service fulfillment inside an order. | closeMatch ProductOrderItem | ServiceOrderItem | `name`, `displayName`, `description` | .orderItemSpec |
| `orchestration_process` | Top-level flow controlling the order lifecycle. | relatedMatch ProcessFlowSpecification | `name`, `displayName`, `description` | .orchestrationProcess |
| `orchestration_sequence` | Ordered part of an orchestration process. | relatedMatch ProcessFlowSpecification | `name`, `displayName`, `description` | .orchestrationSequence |
| `orchestration_stage` | Execution checkpoint that runs fulfillment functions. | relatedMatch TaskFlowSpecification | `name`, `displayName`, `description` | .orchestrationStage |
| `subprocess` | Downstream or reusable local execution flow used by a fulfillment function. | relatedMatch ProcessFlowSpecification | `name`, `displayName`, `description` | .process |
| `manual_task` | Human or manual operational work. | relatedMatch TaskFlowSpecification | `name`, `displayName`, `description` | .manualTask |
| `automation_task` | System-driven work that calls a downstream system. | relatedMatch TaskFlowSpecification | `name`, `displayName`, `description` | .automationTask |
| `decomposition_rule` | Rule that derives lower-level order items or components. | noMatch | `name`, `displayName`, `description` | .decompositionRule |
| `mapping_rule` | Rule that links and maps logical entities, including Product-to-CFS realization. | noMatch | `name`, `displayName`, `description` | .mappingRule |
| `parameter_binding` | Binds order-item data into a transformation or downstream request. | noMatch | `name`, `displayName`, `description` | .orderItemParameterBinding |
| `transformation_sequence` | Ordered conversion of data between conceptual and runtime forms. | noMatch | `name`, `displayName`, `description` | .transformationSequence |
| `hosted_specification` | TMF or other hosted API specification that exposes an order contract. | relatedMatch TMF Open API specification | `name`, `displayName`, `description`, `api` | .hostedSpecification |
| `fulfillment_mode` | Mode a pattern supports, such as deliver, modify, cancel, suspend or resume. | noMatch | `name`, `displayName`, `description` | .fulfillmentMode |
| `composite_view` | Groups execution entities of a downstream cartridge for the composite solution. | noMatch | `name`, `displayName`, `description` | .compositeCartridgeView |
| `recognition_rule` | Determines how an incoming message becomes an OSM order. | noMatch | `name`, `displayName`, `description` | .orderRecognitionRule |
| `xquery` | Transformation or handler resource that builds requests and processes responses or events. | noMatch | `name`, `displayName`, `description` | .xquery |
| `event_handler` | Receives state or attribute updates from a downstream system. | noMatch | `name`, `displayName`, `description` | — |
| `data_structure` | Shared runtime control and mapping schema (ControlData, data structure definitions). | noMatch | `name`, `displayName`, `description` | .dataStructDef |
| `integration_contract` | Payload, endpoint, message, event or API contract with a downstream system. | relatedMatch ODA Component exposed API | `name`, `displayName`, `description` | — |
| `concurrency_model` | Runtime coordination of parallel automation. | noMatch | `name`, `displayName`, `description` | — |
| `fulfillment_state_map` | Maps technical execution state to business order state. | relatedMatch ProductOrder state | `name`, `displayName`, `description` | .fulfillmentStateMap |
| `state_rule` | Order, order-item or transformed-item composition rule used by a state map. | noMatch | `name`, `displayName`, `description` | .orderCompositionRuleSet, .orderItemCompositionRuleSet, .transformedCompositionRuleSet |
| `lifecycle_policy` | Valid order-state transitions. | relatedMatch ProductOrder state lifecycle | `name`, `displayName`, `description` | .orderPolicy |
| `ponr_policy` | Boundary after which cancellation or amendment is limited. | noMatch | `name`, `displayName`, `description` | — |
| `role` | Operational role whose permissions authorise tasks and actions. | relatedMatch PartyRole | `name`, `displayName`, `description` | .rolePermissions |
| `workgroup` | Group of users that receives roles. | relatedMatch PartyRole | `name`, `displayName`, `description` | — |

\* required when the item reaches spec.json (`name` defaults to the label in PascalCase).

## Relations

| type | From | To | Aliases | Qualifier | SID |
|---|---|---|---|---|---|
| `contains` | domain | product_spec, cfs | contains, owns, in domain | — | closeMatch Category membership |
| `realizes` | product_spec | cfs | realizes, realises, maps to, decomposes to, maps to cfs | relationship (Primary/Auxiliary) | exactMatch ProductSpecRealizedAsCFSSpec |
| `realized_as_resource` | product_spec | resource_logical, resource_physical | realized as resource, ships as, realised as resource | — | exactMatch ProductSpecRealizedAs |
| `selects_pattern` | product_spec | fulfillment_pattern | selects pattern, uses pattern, uses | domain | noMatch |
| `uses_pattern` | cfs | fulfillment_pattern | uses pattern, fulfilled through, uses | — | noMatch |
| `has_step` | fulfillment_pattern | fulfillment_step | step, has step, orders, has function | order | relatedMatch TaskFlowSpecification within ProcessFlowSpecification |
| `next` | fulfillment_step | fulfillment_step | next, then, followed by, precedes | — | noMatch |
| `on_failure` | fulfillment_step | fulfillment_step | on failure, on error, fallout | — | noMatch |
| `executes_on` | fulfillment_step | system | executes on, fulfilled by, calls, invokes, integrates with | api | noMatch |
| `publishes_to` | fulfillment_step | system | publishes events, publishes to, notifies | — | noMatch |
| `fulfils` | fulfillment_step | cfs, rfs | fulfils, fulfills | — | noMatch |
| `realized_by` | cfs | rfs | realised by, realized by, decomposes to, supported by | — | exactMatch RequiresResourceFacingServiceSpec |
| `fulfilled_by` | rfs | system | fulfilled by, managed by, activated by | — | noMatch |
| `assigns` | rfs | resource_logical, resource_physical | assigns, uses resource, consumes | — | closeMatch RFServiceConfiguredUsing (instance level) |
| `configures` | rfs | resource_logical, resource_physical | configures | — | closeMatch RFServiceConfiguredUsing (instance level) |
| `located_on` | resource_logical, resource_physical | network_entity | located on, hosted on, terminates on | — | noMatch |
| `managed_by` | resource_logical, resource_physical, network_entity | system | managed by, inventoried in | — | noMatch |
| `has_attribute` | product_spec, cfs, rfs | attribute | has attribute, has characteristic, has | — | closeMatch ProductSpecCharacteristic / ServiceSpecCharacteristic |
| `maps_attribute` | attribute | attribute | maps to, maps attribute | — | noMatch |
| `constrains` | requirement | any item | constrains, applies to, requires | — | noMatch |
| `governs` | decision | any item | governs, decides, settles | — | noMatch |
| `resolves` | assumption | any item | resolves, qualifies, assumes | — | noMatch |
| `depends_on` | requirement, decision, assumption | requirement, decision, assumption | depends on, refines | — | noMatch |
| `has_order_item` | order_type | order_item_spec | contains, has item, has order item | — | closeMatch ProductOrder contains ProductOrderItem |
| `represents` | order_item_spec | product_spec, cfs | represents, is for, specifies | — | closeMatch ProductOrderItem involves ProductSpecification |
| `orchestrated_by` | order_item_spec, order_type | orchestration_process | orchestrated by, executed through | — | noMatch |
| `decomposes` | decomposition_rule | order_item_spec | decomposes, applies to item | — | noMatch |
| `decomposes_into` | decomposition_rule | fulfillment_step, system, granularity | decomposes into, produces, targets | — | noMatch |
| `transforms` | transformation_sequence | order_item_spec | transforms | — | noMatch |
| `binds` | parameter_binding | order_item_spec | binds | — | noMatch |
| `has_sequence` | orchestration_process | orchestration_sequence | has sequence, sequence | order | noMatch |
| `has_stage` | orchestration_sequence | orchestration_stage | has stage, stage | order | noMatch |
| `runs_function` | orchestration_stage | fulfillment_step | runs, runs function, invokes function | — | noMatch |
| `executed_by_process` | fulfillment_step | subprocess | executed by, realized by process, implemented by | — | noMatch |
| `has_task` | subprocess | manual_task, automation_task | has task, task | order | noMatch |
| `invokes` | manual_task, automation_task | system | invokes, calls, sends to | — | noMatch |
| `uses_xquery` | manual_task, automation_task, recognition_rule, event_handler | xquery | uses xquery, uses | — | noMatch |
| `updates_state` | manual_task, automation_task, event_handler | fulfillment_state_map | updates state, updates | — | noMatch |
| `permits` | role | manual_task, automation_task | permits, can work, authorises | — | relatedMatch PartyRole permission |
| `member_of` | role | workgroup | member of, granted to | — | noMatch |
| `recognizes` | recognition_rule | order_type | recognizes, creates order | — | noMatch |
| `exposes` | hosted_specification | order_type | exposes, hosts | — | noMatch |
| `handles_events_from` | event_handler | system | handles events from, listens to | — | noMatch |
| `implements_contract` | xquery | integration_contract | implements | — | noMatch |
| `contract_with` | integration_contract | system | contract with, interface to | — | noMatch |
| `constrains_concurrency` | concurrency_model | automation_task | constrains concurrency of | — | noMatch |
| `has_state_rule` | fulfillment_state_map | state_rule | has rule, uses rule | — | noMatch |
| `governs_order` | lifecycle_policy | order_type | governs order, governs | — | noMatch |
| `limits` | ponr_policy | order_type, order_item_spec | limits, applies to | — | noMatch |
| `after_function` | ponr_policy | fulfillment_step | after, reached after | — | noMatch |
| `classifies` | functional_area | provider_function | classifies, contains | — | noMatch |
| `realizes_function` | provider_function | fulfillment_step | realizes function, resolves to | — | noMatch |
| `qualified_by` | provider_function | action_type | qualified by, for action | — | noMatch |
| `realized_through` | cfs, product_spec | provider_function | realized through, realised through | — | noMatch |
| `maps_entity` | mapping_rule | product_spec, cfs | maps, maps entity | — | noMatch |
| `uses_relationship` | mapping_rule | relationship_type | uses relationship, relationship | — | noMatch |
| `selects_route` | routing_rule | fulfillment_pattern, system, fulfillment_step, granularity | selects, routes to | — | noMatch |
| `applies_to` | routing_rule | product_spec, cfs, order_item_spec | applies to, for | — | noMatch |
| `scopes` | granularity | fulfillment_step, order_item_spec | scopes | — | noMatch |
| `carried_by` | data_structure | order_type, order_item_spec | carried by, used by | — | noMatch |
| `supports_mode` | fulfillment_pattern | fulfillment_mode | supports, supports mode, supported fulfillment mode | — | noMatch |
| `groups` | composite_view | fulfillment_step, system, subprocess, manual_task, automation_task | groups, includes | — | noMatch |

## Completeness rules

| Rule | Applies to | Severity | Scope |
|---|---|---|---|
| A product specification is usually realized by a CFS (intangible goods) or a resource specification (tangible goods), or mapped straight to a fulfillment pattern. A product with none of these (for example a commercial, bundle or catalog-only product) is allowed; this rule only points it out. | `product_spec` | warning | OSM COM, OSM SOM |
| A product specification is realized either as CFSs or as resource specifications, not both (SID: the two realizations are mutually exclusive). | `product_spec` | blocking | always |
| A product specification usually selects a fulfillment pattern, directly or through its CFS. A product without one is allowed (it is not fulfilled through an orchestration pattern); this rule only points it out. | `product_spec` | warning | OSM COM, OSM SOM |
| Every product specification belongs to a domain (a domain item, the domain property, or the qualifier on its pattern link). | `product_spec` | blocking | OSM COM, OSM SOM |
| Every fulfillment pattern orders at least one fulfillment function. | `fulfillment_pattern` | blocking | always |
| Function positions in a pattern are unique. | `fulfillment_pattern` | blocking | always |
| Every CFS is realized by at least one RFS when UIM is in scope. | `cfs` | blocking | UIM |
| Every RFS assigns or configures at least one resource. | `rfs` | warning | UIM, Network Inventory |
| Every fulfillment function says which system executes it. | `fulfillment_step` | warning | always |
| Every characteristic has a data type from the allowed list. | `attribute` | blocking | always |
| Every characteristic belongs to a product, CFS or RFS. | `attribute` | blocking | always |
| The sequence of fulfillment functions has no cycles. | `fulfillment_step` | blocking | always |
| Every order item represents a product specification or service. | `order_item_spec` | blocking | OSM COM, OSM SOM |
| Every order item belongs to an order. | `order_item_spec` | warning | always |
| Every order has at least one order item. | `order_type` | blocking | always |
| Every orchestration sequence belongs to a process. | `orchestration_sequence` | blocking | always |
| Every orchestration sequence has stages in unique positions. | `orchestration_sequence` | blocking | always |
| Every orchestration process has sequences in unique positions. | `orchestration_process` | blocking | always |
| Every orchestration stage belongs to a sequence. | `orchestration_stage` | blocking | always |
| Every orchestration stage runs at least one fulfillment function. | `orchestration_stage` | warning | always |
| Every subprocess has tasks in unique positions. | `subprocess` | blocking | always |
| Every manual task belongs to a subprocess. | `manual_task` | blocking | always |
| Every automation task belongs to a subprocess. | `automation_task` | blocking | always |
| Every automation task invokes a downstream system. | `automation_task` | blocking | always |
| Every automation task uses an XQuery to build its request. | `automation_task` | warning | always |
| Every manual task is permitted to at least one role. | `manual_task` | warning | always |
| Every decomposition rule names the order item it decomposes. | `decomposition_rule` | blocking | always |
| Every decomposition rule produces at least one function, system or granularity. | `decomposition_rule` | blocking | always |
| Every recognition rule selects an order. | `recognition_rule` | blocking | always |
| Every hosted specification exposes an order. | `hosted_specification` | blocking | always |
| Every event handler names the system it listens to. | `event_handler` | blocking | always |
| Every provider function resolves to a fulfillment function. | `provider_function` | blocking | always |
| Every provider function belongs to a functional area. | `provider_function` | warning | always |
| Every mapping rule names its relationship type. | `mapping_rule` | warning | always |
| Every mapping rule maps at least one product or service. | `mapping_rule` | blocking | always |
| Every routing rule selects a pattern, system, function or granularity. | `routing_rule` | blocking | always |
| Every parameter binding names its order item. | `parameter_binding` | blocking | always |
| Every transformation sequence names its order item. | `transformation_sequence` | blocking | always |
| Every fulfillment state map uses at least one composition rule. | `fulfillment_state_map` | warning | always |
| Every lifecycle policy governs an order. | `lifecycle_policy` | blocking | always |
| Every point of no return limits an order or order item. | `ponr_policy` | blocking | always |
| Every point of no return says after which fulfillment function it applies. | `ponr_policy` | blocking | always |
| Every integration contract names its system. | `integration_contract` | blocking | always |
| Every XQuery is used by a task, rule or handler. | `xquery` | warning | always |
| Every fulfillment function that an orchestration stage runs is executed by a subprocess. | `fulfillment_step` | warning | always |

Blocking rules on approved content stop baseline approval and fail the handoff validation; warnings are reported in the validation report.

SID alignment notes: SID defines no association between ProductSpecification and ServiceSpecification; products are realized as CustomerFacingServiceSpecs (intangible goods) or as ResourceSpecifications (tangible goods), and the two realizations are mutually exclusive. Fulfillment patterns, functions and downstream systems are Oracle OSM concepts with no SID ABE; they are related to TMF701 process flows.
