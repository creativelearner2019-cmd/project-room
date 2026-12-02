# Supported inputs

The **Local parser** column shows what `extract_sections` (scd-studio) and `parse_document`
(scd-docparse) produce without any AI; the rest is read by the host AI.

| Input | Extensions | Read with | Evidence location (`loc`) |
|---|---|---|---|
| Prompt | typed text | host AI | `Prompt <timestamp>` |
| Markdown / HTML | `.md` `.html` | local parser | `§<heading>` |
| Text | `.txt` | local parser | `¶<n>` |
| PDF (digital) | `.pdf` | local parser (pypdf or pdftotext) | `p.<page> §<numbered heading>` |
| PDF (scanned) | `.pdf` | host vision (the parser warns: no text layer) | `p<page> region <x,y,w,h>` |
| Word | `.docx` | local parser | `§<n> <heading>` (tables kept under their heading) |
| Spreadsheet | `.xlsx` `.csv` | local parser | `<Sheet>!R<row>` with header names, `Row <n>` |
| PowerPoint | `.pptx` | local parser + host vision for pictures | `Slide <n> · shape <k> (<name>)`, `Slide <n> · table <k>`, `Slide <n> · notes` |
| draw.io | `.drawio` `.xml` | local parser (also compressed diagrams) | `<page> · cell <id>`, `<page> · edge <id>` with from → to |
| Visio | `.vsdx` | local parser | `<page> · shape <id>`, `<page> · connector <id>` with from → to |
| Image | `.png` `.jpg` | host vision | `region <x,y,w,h>` |
| Structured spec | `.json` `.yaml` | local parser | top-level key; JSON paths inside |
| Link | URL | host connector or web tool | URL plus revision |
| Design Studio workspace | output root, workspace or project folder | `import_workspace` / scd-workspace | `<project>/model/<entity path>` |

Long sections are split into numbered parts (`… (part 2)`), never truncated.

## PowerPoint

- Titles and body text in slide order become section headings.
- Tables are read per cell. Shapes and connectors are diagram elements.
- Speaker notes are separate evidence; they often hold assumptions.
- Slide images go to host vision with a slide and region location.
- Embedded objects are flagged, not opened.

## Refused by the server

`.doc` `.xls` `.ppt` `.vsd` (convert first); `.docm` `.xlsm` `.pptm` and executables
(quarantined); files over 50 MB.
