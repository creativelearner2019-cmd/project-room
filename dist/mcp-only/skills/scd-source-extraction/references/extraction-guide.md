# Extraction guide (Oracle SCD vocabulary)

| `type` | Extract when the source… | Example label |
|---|---|---|
| `requirement` | States a must/shall, a constraint or an ordering rule | Provision access before router configuration |
| `decision` | Records a choice already made | Architecture governs flow; specification governs activation |
| `assumption` | Relies on something not stated as fact | Customer-managed routers skip configuration |
| `product_spec` | Names a sellable offer | Business Connectivity |
| `fulfillment_pattern` | Names a reusable sequence of fulfillment functions (Simple Service, Shipped & Provisioned…) | Shipped Service |
| `cfs` | Names a customer-visible service that realises a product | Connectivity Service |
| `rfs` | Names a technical service that realises a CFS | Access RFS |
| `resource_logical` | Names an assignable logical resource (VLAN, IP block, number) | Access line (VLAN + IP block) |
| `resource_physical` | Names equipment or ports | CPE router |
| `network_entity` | Names a network element or location | Aggregation PE router |
| `system` | Names a system that performs fulfillment (OSM, UIM, ASAP, NI) | UIM inventory |
| `fulfillment_step` | Describes an order step; set `stage` to intake, validation, decomposition, orchestration, activation, completion or exception | Activate service |

## Links (`edges`)

Use these types: `decomposes to` (Product Spec → CFS), `realised by` (CFS → RFS), `assigns`
(RFS → logical/physical resource), `configures`, `located on` (resource → network entity),
`fulfilled by` (RFS → system), `constrains` (requirement → step or service), `governs`
(decision → requirement), `resolves` (assumption → requirement), `next` and `on failure`
(step → step), `fulfils` (step → RFS), `uses pattern (<LOB>)` (Product Spec → pattern), `step 1`, `step 2`… (pattern → fulfillment function, in order).

## Confidence

0.9+ stated explicitly; 0.7–0.9 clearly implied; 0.5–0.7 inferred from convention; below 0.5,
raise a finding instead of proposing the item.
