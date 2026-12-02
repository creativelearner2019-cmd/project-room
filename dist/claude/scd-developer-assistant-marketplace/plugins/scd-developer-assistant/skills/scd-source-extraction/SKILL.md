---
name: scd-source-extraction
description: Reads telecom project sources (PDF, Word, Excel, CSV, PowerPoint, draw.io, Visio, images, Markdown, JSON/YAML/XML specs) and extracts requirements, decisions, assumptions, dependencies and Oracle SCD domain entities (Product Specification, CFS, RFS, resources, network entities, systems, fulfillment steps) with exact evidence locations. Use when sources are added to a project room or the user asks to analyse, extract from or re-process documents.
license: Apache-2.0
compatibility: Uses the scd-studio MCP server tools register_source, extract_sections, add_source_sections and propose_items (optionally the scd-docparse server's parse_document). Images and scanned PDFs use the host's vision.
metadata:
  plugin: scd-developer-assistant
  version: "0.1.0"
---

# Source extraction

## Steps

1. **Check the type** against [supported inputs](references/supported-inputs.md). Ask for a
   conversion (`.doc` → `.docx`, `.ppt` → `.pptx`, `.vsd` → `.vsdx`) instead of guessing.
2. **Register it**: `register_source(path, title, classification)` (or it is already registered
   because a person uploaded it). Use the returned source id. If the server says the file is a new
   version, tell the user which items are now impacted, and use `compare_versions(kind="source",
   a=<old id>, b=<new id>)` to say exactly which sections changed.
3. **Get sections with anchors**: call `extract_sections(source_id)`. The local parser reads PDF,
   Word, Excel, PowerPoint, Visio, draw.io, Markdown, HTML, CSV, JSON and YAML and returns
   locations such as `p.4 §6.1 …`, `§2 Router ownership`, `Slide 3 · shape 2`, `Mapping!R12`,
   `Flow · connector 7`. Diagram links (from → to) come back too. For images, scanned PDFs, or
   when the parser warns, read the file with the host's own tools and call
   `add_source_sections(source_id, sections)` with your own precise locations.
4. **Extract** using [the extraction guide](references/extraction-guide.md). For every item give
   `type`, `label`, `ev` (list of `SOURCE_ID#loc` exactly matching a registered section),
   `rationale` and `confidence` (0–1).
5. **Propose**: `propose_items(items, edges)`; if the source describes an order flow, also
   `propose_interpretation` with its steps and the fields that still need a decision. Read the `refused` list and fix or drop each one.
   Never resubmit with a made-up location.
6. **Corroborate**: when the source confirms an item that already exists (for example a Visio
   page that matches a pattern from a PDF), call `add_evidence` instead of proposing a duplicate.
   When it disagrees, propose nothing new and let gap analysis raise the conflict.
7. Hand over to **scd-gap-analysis**.

## Must not

- Mark anything approved, or describe it as final.
- Silently resolve a conflict between sources. Propose both items and let gap analysis raise it.
- Propose an item with no evidence unless you also give a clear rationale; the server stores it
  as *inferred* so reviewers can see it did not come from a source.
- Copy secrets, credentials or personal data into section text.
