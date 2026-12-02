# Modelling patterns

## Catalog chain

Product Specification → (decomposes to) CFS → (realised by) RFS → (assigns / configures)
resources → (located on) network entities; RFS → (fulfilled by) system.

Rules:
- Every Product Specification has at least one CFS.
- Every CFS has at least one RFS.
- Every RFS has at least one resource or a documented reason it needs none.
- Every physical resource has a network entity or location.
- Systems come from sources; a system added by convention is `inferred`.

## Fulfillment stages (OSM)

| Stage | Typical system | Notes |
|---|---|---|
| intake | OSM COM | Capture product order |
| validation | OSM COM | Mark inferred unless sources describe checks |
| decomposition | OSM COM → SOM | Product to CFS/RFS |
| orchestration | OSM SOM | Ordering rules come from requirements (`constrains`) |
| activation | ASAP / network | Each prerequisite needs a precise completion condition |
| completion | OSM | Status back to the order |
| exception | OSM | Every activation step needs an `on failure` path |

## Resource management (UIM / Network Inventory)

Model assignment (logical resources), configuration (physical), and — only when sources
describe them — discovery, reconciliation and discrepancy handling.
