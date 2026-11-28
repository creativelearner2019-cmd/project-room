# View specs for the exploration screen

Call `propose_view` with a JSON object. Only these fields are allowed:

| Field | Values |
|---|---|
| `type` | `table`, `chart`, `graph`, `matrix` |
| `title` | Text, up to 80 characters |
| `filter.types` | `requirement`, `decision`, `assumption`, `product_spec`, `fulfillment_pattern`, `cfs`, `rfs`, `resource_logical`, `resource_physical`, `network_entity`, `system`, `fulfillment_step` |
| `filter.statuses` | `approved`, `approved_conditions`, `proposed`, `inferred`, `conflict`, `incomplete`, `impacted`, `rejected`, `not_applicable`, `rework` |
| `groupBy` | `type` or `status` (chart, matrix) |
| `columns` | `status` (matrix) |

The screen fetches the data itself. You choose *what* to show, never the numbers.

```json
{ "type": "chart", "title": "Items by review status", "groupBy": "status" }
{ "type": "table", "title": "Conflicts and incomplete items", "filter": { "statuses": ["conflict", "incomplete"] } }
```
