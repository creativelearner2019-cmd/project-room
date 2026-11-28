"""Generate the ontology's interchange files from its single source, plugin/server/scd_studio/ontology/scd-ontology.json:

  plugin/ontology/scd-ontology.ttl      OWL classes and object properties (domain/range), SKOS mappings to TM Forum SID
  plugin/ontology/scd-shapes.ttl        SHACL shapes for the completeness rules
  plugin/ontology/scd-context.jsonld    JSON-LD context for room items and links
  plugin/skills/scd-service-modelling/references/ontology.md   the reference the modelling skill reads

Run: python3 tools/export_ontology.py   (also run by build.py). Standard library only.
"""
from __future__ import annotations

import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = ROOT / "plugin" / "server" / "scd_studio" / "ontology" / "scd-ontology.json"
OUT = ROOT / "plugin" / "ontology"
NS = "https://telecom-design-studio.dev/ontology/scd#"
SID = "https://tmforum.org/sid#"


def camel(s: str, upper: bool) -> str:
    parts = s.split("_")
    x = "".join(p[:1].upper() + p[1:] for p in parts)
    return x if upper else x[:1].lower() + x[1:]


def lit(s: str) -> str:
    return json.dumps(s, ensure_ascii=False)


def main() -> None:
    o = json.loads(SRC.read_text())
    OUT.mkdir(parents=True, exist_ok=True)
    cls = {c["id"]: camel(c["id"], True) for c in o["classes"]}
    rel = {r["id"]: camel(r["id"], False) for r in o["relations"]}
    ttl = [f"@prefix scd: <{NS}> .", "@prefix owl: <http://www.w3.org/2002/07/owl#> .", "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
           "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .", "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .", f"@prefix sid: <{SID}> .", "",
           f"<{NS[:-1]}> a owl:Ontology ; owl:versionInfo {lit(o['version'])} ; rdfs:label {lit(o['title'])} ;",
           f"  rdfs:comment {lit(o['description'])} .", ""]
    for c in o["classes"]:
        s = c.get("sid", {})
        m = s.get("match", "noMatch")
        ttl.append(f"scd:{cls[c['id']]} a owl:Class ; rdfs:label {lit(c['label'])} ; rdfs:comment {lit(c['description'])} ;")
        ttl.append(f"  scd:layer {lit(c['layer'])} ; skos:altLabel {', '.join(lit(a) for a in c.get('aliases', [])) or lit(c['label'])}"
                   + (f" ;\n  skos:{m} sid:{s['entity'].split(' ')[0].split('|')[0].strip()}" if m != "noMatch" and s.get("entity") else "")
                   + (f" ;\n  scd:openApi {lit(s['openApi'])}" if s.get("openApi") else "") + (f" ;\n  scd:nativeType {', '.join(lit(x) for x in c['native'])}" if c.get("native") else "") + " .")
        for a, spec in c.get("attributes", {}).items():
            ttl.append(f"scd:{camel(c['id'], False)}{a[:1].upper() + a[1:]} a owl:DatatypeProperty ; rdfs:domain scd:{cls[c['id']]} ; rdfs:range xsd:string ; rdfs:label {lit(a)} .")
    ttl.append("")
    for r in o["relations"]:
        dom = r["from"][0] if len(r["from"]) == 1 else None
        rng = r["to"][0] if len(r["to"]) == 1 else None
        u = lambda xs: f"[ owl:unionOf ( {' '.join('scd:' + cls[x] for x in xs)} ) ]"  # noqa: E731
        s = r.get("sid", {})
        ttl.append(f"scd:{rel[r['id']]} a owl:ObjectProperty ; rdfs:label {lit(r['label'])} ; rdfs:comment {lit(r['description'])} ;")
        ttl.append(f"  rdfs:domain {('scd:' + cls[dom]) if dom else u(r['from'])} ; rdfs:range {('scd:' + cls[rng]) if rng else u(r['to'])}"
                   + (f" ;\n  skos:altLabel {', '.join(lit(a) for a in r['aliases'])}" if r.get("aliases") else "")
                   + (f" ;\n  skos:{s['match']} sid:{s['association'].split(' ')[0]}" if s.get("match") not in (None, "noMatch") and s.get("association") else "") + " .")
    (OUT / "scd-ontology.ttl").write_text("\n".join(ttl) + "\n")

    sh = [f"@prefix scd: <{NS}> .", "@prefix sh: <http://www.w3.org/ns/shacl#> .", ""]
    for s in o["shapes"]:
        sev = "sh:Violation" if s["severity"] == "blocking" else "sh:Warning"
        lines = [f"scd:{s['id'].replace('-', '_')} a sh:NodeShape ; sh:targetClass scd:{cls[s['class']]} ; sh:severity {sev} ;", f"  sh:message {lit(s['description'])}"]
        if "path" in s and "/" not in s["path"]:
            alts = s["path"].split("|")
            path = f"scd:{rel[alts[0]]}" if len(alts) == 1 else f"[ sh:alternativePath ( {' '.join('scd:' + rel[a] for a in alts)} ) ]"
            lines.append(f"  ; sh:property [ sh:path {path} ; sh:minCount {s.get('minCount', 1)} ]")
        elif "path" in s:
            lines.append(f"  ; rdfs:comment {lit('Path ' + s['path'] + ' (composition) is checked by the scd-studio server.')}")
        if "property" in s:
            lines.append(f"  ; sh:property [ sh:path scd:{camel(s['class'], False)}{s['property'][:1].upper() + s['property'][1:]} ; sh:minCount 1 ]")
        if "inverse" in s:
            lines.append(f"  ; sh:property [ sh:path [ sh:inversePath scd:{rel[s['inverse']]} ] ; sh:minCount {s.get('minCount', 1)} ]")
        if "exclusive" in s or "acyclic" in s or "uniqueQualifier" in s:
            lines.append(f"  ; rdfs:comment {lit('Checked by the scd-studio server (' + ', '.join(k for k in ('exclusive', 'acyclic', 'uniqueQualifier') if k in s) + ').')}")
        if s.get("scope"):
            lines.append(f"  ; rdfs:comment {lit('Applies when the project scope includes ' + ' or '.join(s['scope']) + '.')}")
        sh.append("\n".join(lines) + " .\n")
    (OUT / "scd-shapes.ttl").write_text("\n".join(sh))

    ctx = {"@context": {"scd": NS, "sid": SID, "id": "@id", "type": "@type", "label": "http://www.w3.org/2000/01/rdf-schema#label",
                        **{c: f"scd:{cls[c]}" for c in cls}, **{r: {"@id": f"scd:{rel[r]}", "@type": "@id"} for r in rel}}}
    (OUT / "scd-context.jsonld").write_text(json.dumps(ctx, indent=2) + "\n")

    md = [f"# SCD ontology {o['version']} (generated — edit scd-ontology.json, not this file)", "",
          "Item types and link types the server accepts. A link whose type is not a relation allowed between its two item types is refused.",
          "Use the canonical id or any alias as the link `type`; put a qualifier in brackets, for example `uses pattern (Mobile)`, `step 3`, `maps to (auxiliary)`.", "",
          "## Classes", "", "| type | Meaning | SID | Properties | Design Studio |", "|---|---|---|---|---|"]
    for c in o["classes"]:
        s = c.get("sid", {})
        md.append(f"| `{c['id']}` | {c['description']} | {s.get('match', '')}{(' ' + s['entity']) if s.get('entity') else ''} | "
                  f"{', '.join(f'`{k}`' + ('*' if v.get('required') else '') for k, v in c.get('attributes', {}).items()) or '—'} | {', '.join(c.get('native', [])) or '—'} |")
    md += ["", "\\* required when the item reaches spec.json (`name` defaults to the label in PascalCase).", "", "## Relations", "",
           "| type | From | To | Aliases | Qualifier | SID |", "|---|---|---|---|---|---|"]
    for r in o["relations"]:
        s = r.get("sid", {}); q = r.get("qualifier", {})
        md.append(f"| `{r['id']}` | {', '.join(r['from']) if len(r['from']) < 6 else 'requirement, decision, assumption'} | {', '.join(r['to']) if len(r['to']) < 6 else 'any item'} | "
                  f"{', '.join(r['aliases'])} | {q.get('name', '—')}{(' (' + '/'.join(q['enum']) + ')') if q.get('enum') else ''} | {s.get('match', '')}{(' ' + s['association']) if s.get('association') else ''} |")
    md += ["", "## Completeness rules", "", "| Rule | Applies to | Severity | Scope |", "|---|---|---|---|"]
    md += [f"| {s['description']} | `{s['class']}` | {s['severity']} | {', '.join(s.get('scope', [])) or 'always'} |" for s in o["shapes"]]
    md += ["", "Blocking rules on approved content stop baseline approval and fail the handoff validation; warnings are reported in the validation report.",
           "", f"SID alignment notes: {o['alignments']['sid']['notes']}", ""]
    (ROOT / "plugin" / "skills" / "scd-service-modelling" / "references" / "ontology.md").write_text("\n".join(md))
    print(f"ontology {o['version']}: {len(o['classes'])} classes, {len(o['relations'])} relations, {len(o['shapes'])} rules -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
