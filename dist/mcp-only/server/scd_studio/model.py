"""Design model logic shared by every tool: the SCD ontology, spec.json in the cartridge generator's
format, its validation report, version comparison and input-package manifests.

Deterministic and dependency-free. Mirrors web/src/model.ts; tests/test_parity.py runs both on the
same rooms and fails if they disagree.
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import re

HERE = pathlib.Path(__file__).parent
ONTOLOGY = json.loads((HERE / "ontology" / "scd-ontology.json").read_text())
SPEC_SCHEMA = json.loads((HERE / "schemas" / "studio-model-spec.v2.schema.json").read_text())
CLASSES = {c["id"]: c for c in ONTOLOGY["classes"]}
RELATIONS = {r["id"]: r for r in ONTOLOGY["relations"]}
GOVERNANCE = {"requirement", "decision", "assumption"}
SPEC_FORMAT = "oracle-communications-studio-model-spec/v2"
STUDIO_KEYS = ["domains", "targetSystems", "productSpecifications", "productSpecAttributes", "customerFacingServices", "cfsAttributes",
               "fulfillmentFunctions", "fulfillmentPatterns", "granularityLevels", "routingRules", "functionalAreas", "providerFunctions",
               "actionTypes", "relationshipTypes", "productSpecFulfillmentPatternMappings", "productSpecCfsMappings",
               "productSpecAttributeCfsAttributeMappings", "orderTypes", "orderItemSpecifications", "orderComponentSpecifications",
               "orchestrationProcesses", "orchestrationSequences", "orchestrationStages", "manualTasks", "automationTasks", "subprocesses",
               "decompositionRules", "mappingRules", "parameterBindings", "transformationSequences", "hostedSpecifications", "recognitionRules",
               "xqueries", "eventHandlers", "controlDataStructures", "fulfillmentStateMaps", "lifecyclePolicies", "pointOfNoReturnPolicies",
               "roles", "workgroups", "permissions", "integrationContracts", "concurrencyModels", "targetSystemsDisplayNames",
               "fulfillmentFunctionsDisplayNames"]
OK = ("approved", "approved_conditions")
DEAD = ("rejected", "not_applicable")


def _h(obj) -> str:
    return hashlib.sha256(json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


# ---------------------------------------------------------------- links
def resolve_relation(text: str, frm: str, to: str) -> tuple[str | None, str | None]:
    """Map a link type (canonical id or an alias, with an optional '(qualifier)') to an ontology relation
    whose source and target types fit. 'step 3' means has_step with order 3."""
    t = str(text or "").strip()
    q = None
    m = re.match(r"^(.*?)\s*\((.+)\)\s*$", t)
    if m:
        t, q = m.group(1), m.group(2).strip()
    low = t.lower()
    fits = [r for r in ONTOLOGY["relations"] if frm in r["from"] and to in r["to"]]

    def match(word: str) -> str | None:
        for r in fits:
            if word == r["id"] or word == r["label"].lower() or word.replace("_", " ") == r["id"].replace("_", " "):
                return r["id"]
        for r in fits:
            if word in (a.lower() for a in r["aliases"]):
                return r["id"]
        return None
    m = re.match(r"^(.*\S)\s+(\d+)$", low)  # "step 3", "stage 2", "task 1": an ordered relation and its position
    if m:
        rel = match(m.group(1))
        if rel and RELATIONS[rel].get("qualifier", {}).get("type") == "integer":
            return rel, m.group(2)
    return match(low), q


def allowed_relations(frm: str, to: str) -> list[str]:
    return [r["id"] for r in ONTOLOGY["relations"] if frm in r["from"] and to in r["to"]]


def normalize_edges(r: dict) -> None:
    """Give every link its ontology relation (rel) and qualifier; keep the original wording in type."""
    types = {n["id"]: n["type"] for n in r["nodes"]}
    for e in r["edges"]:
        if "rel" in e:
            continue
        rel, q = resolve_relation(e.get("type", ""), types.get(e["from"], ""), types.get(e["to"], ""))
        e["rel"] = rel
        if q is not None and "qualifier" not in e:
            e["qualifier"] = q


# ---------------------------------------------------------------- names
def pascal(label: str) -> str:
    words = re.findall(r"[A-Za-z0-9]+", label or "")
    s = "".join(w[0].upper() + w[1:] for w in words)
    return s if not s[:1].isdigit() else "N" + s


def name_of(n: dict) -> str:
    return (n.get("props") or {}).get("name") or pascal(n["label"])


DATA_TYPES = {d.lower(): d for d in CLASSES["attribute"]["attributes"]["dataType"]["enum"]} | {"string": "String", "integer": "Number", "decimal": "Number",
              "number": "Number", "boolean": "Boolean", "date": "Date", "datetime": "DateTime", "enumeration": "String (LOV)", "lov": "String (LOV)"}


def data_type(n: dict) -> str:
    """The generator's data-type word for a characteristic (String, Number, String (LOV) ...)."""
    return DATA_TYPES.get(str((n.get("props") or {}).get("dataType", "")).lower(), "")


def display_of(n: dict) -> str:
    return (n.get("props") or {}).get("displayName") or n["label"]


class Graph:
    """Read-only view of a room's items and links, optionally only approved content."""

    def __init__(self, r: dict, settled: bool = False):
        self.r = r
        keep = (lambda n: n["status"] in OK) if settled else (lambda n: n["status"] not in DEAD)
        self.nodes = {n["id"]: n for n in r["nodes"] if keep(n)}
        self.edges = []
        for e in r["edges"]:
            if e["from"] not in self.nodes or e["to"] not in self.nodes or e.get("status") in ("rejected", "conflict"):
                continue
            if settled and e.get("status") != "approved":
                continue
            if "rel" not in e:
                rel, q = resolve_relation(e.get("type", ""), self.nodes[e["from"]]["type"], self.nodes[e["to"]]["type"])
                e = {**e, "rel": rel, **({"qualifier": q} if q is not None and "qualifier" not in e else {})}
            self.edges.append(e)

    def of(self, t: str) -> list[dict]:
        return sorted((n for n in self.nodes.values() if n["type"] == t), key=lambda n: n["id"])

    def out(self, nid: str, rels: str) -> list[dict]:
        want = set(rels.split("|"))
        return [e for e in self.edges if e["from"] == nid and e.get("rel") in want]

    def inn(self, nid: str, rels: str) -> list[dict]:
        want = set(rels.split("|"))
        return [e for e in self.edges if e["to"] == nid and e.get("rel") in want]

    def targets(self, nid: str, path: str) -> list[str]:
        """path: 'a|b' alternatives, 'a/b' composition."""
        found: list[str] = []
        for alt in path.split("|"):
            frontier = [nid]
            for step in alt.split("/"):
                frontier = [e["to"] for f in frontier for e in self.out(f, step)]
            found += frontier
        return sorted(set(found))

    def domain_of(self, n: dict) -> str | None:
        d = (n.get("props") or {}).get("domain")
        if d:
            return pascal(d) if " " in d else d
        for e in self.inn(n["id"], "contains"):
            return name_of(self.nodes[e["from"]])
        if n["type"] == "product_spec":
            for e in self.out(n["id"], "selects_pattern"):
                if e.get("qualifier"):
                    return pascal(e["qualifier"])
        if n["type"] == "cfs":
            for e in self.inn(n["id"], "realizes"):
                d = self.domain_of(self.nodes[e["from"]])
                if d:
                    return d
        return None

    def steps_of(self, pid: str, rel: str = "has_step") -> list[dict]:
        es = self.out(pid, rel)
        def order(e):
            try:
                return int(e.get("qualifier") or 0)
            except ValueError:
                return 0
        return [self.nodes[e["to"]] for e in sorted(es, key=lambda e: (order(e), e["to"]))]


# ---------------------------------------------------------------- ontology check
def _in_scope(r: dict, shape: dict) -> bool:
    sc = shape.get("scope")
    return not sc or bool(set(sc) & set(r["room"].get("scope", [])))


def check_model(r: dict, settled: bool = False) -> list[dict]:
    """Ontology shapes over the room's items. settled=True checks only approved content (what spec.json gets)."""
    g = Graph(r, settled)
    out: list[dict] = []
    def v(shape, sev, n, msg):
        out.append({"shape": shape, "severity": sev, "item": n["id"] if n else None, "label": n["label"] if n else None, "message": msg})
    for e in g.edges:
        a, b = g.nodes[e["from"]], g.nodes[e["to"]]
        if not e.get("rel"):
            ok = allowed_relations(a["type"], b["type"])
            v("SH-LINK-TYPE", "blocking", a, f'Link "{e.get("type")}" from {a["label"]} to {b["label"]} is not an ontology relation'
              + (f" (allowed: {', '.join(ok)})." if ok else f"; no relation links a {CLASSES[a['type']]['label']} to a {CLASSES[b['type']]['label']}."))
    for s in ONTOLOGY["shapes"]:
        if not _in_scope(r, s):
            continue
        for n in g.of(s["class"]):
            if "when" in s and not g.inn(n["id"], s["when"]):
                continue
            if "path" in s and len(g.targets(n["id"], s["path"])) < s.get("minCount", 1):
                v(s["id"], s["severity"], n, f"{n['label']}: {s['description']}")
            if "property" in s:
                val = g.domain_of(n) if s["property"] == "domain" else data_type(n) if s["property"] == "dataType" else (n.get("props") or {}).get(s["property"])
                if not val:
                    v(s["id"], s["severity"], n, f"{n['label']}: {s['description']}")
            if "exclusive" in s and all(g.out(n["id"], x) for x in s["exclusive"]):
                v(s["id"], s["severity"], n, f"{n['label']}: {s['description']}")
            if "inverse" in s and len(g.inn(n["id"], s["inverse"])) < s.get("minCount", 1):
                v(s["id"], s["severity"], n, f"{n['label']}: {s['description']}")
            if "uniqueQualifier" in s:
                qs = [e.get("qualifier") for e in g.out(n["id"], s["uniqueQualifier"])]
                if len(qs) != len(set(qs)) or None in qs:
                    v(s["id"], s["severity"], n, f"{n['label']}: {s['description']}")
        if "acyclic" in s:
            seen: dict[str, int] = {}
            def visit(nid, stack):
                seen[nid] = 1
                for e in g.out(nid, s["acyclic"]):
                    if seen.get(e["to"]) == 1:
                        return stack + [e["to"]]
                    if not seen.get(e["to"]):
                        c = visit(e["to"], stack + [e["to"]])
                        if c:
                            return c
                seen[nid] = 2
                return None
            for n in g.of(s["class"]):
                if not seen.get(n["id"]):
                    cyc = visit(n["id"], [n["id"]])
                    if cyc:
                        v(s["id"], s["severity"], g.nodes[cyc[-1]], f"Cycle: {' → '.join(g.nodes[x]['label'] for x in cyc)}.")
                        break
    return out


# ---------------------------------------------------------------- spec.json (generator format)
def build_spec(r: dict) -> tuple[dict, list[dict]]:
    """spec.json for the cartridge generator, from approved content only. Same room, same output."""
    g = Graph(r, settled=True)
    model_types = set(CLASSES) - GOVERNANCE
    excluded = sorted((n for n in r["nodes"] if n["status"] not in OK and n["type"] in CLASSES), key=lambda n: n["id"])
    sm: dict = {k: [] for k in STUDIO_KEYS}
    doms: dict[str, str] = {}
    for d in g.of("domain"):
        doms[name_of(d)] = display_of(d)
    def dom(n):
        d = g.domain_of(n)
        if d and d not in doms:
            doms[d] = d
        return d or ""
    owners = {}
    for t, key, akey, owner_key in (("product_spec", "productSpecifications", "productSpecAttributes", "productSpecification"),
                                    ("cfs", "customerFacingServices", "cfsAttributes", "customerFacingService")):
        for n in g.of(t):
            d = dom(n)
            sm[key].append({"name": name_of(n), "domain": d, "displayName": display_of(n), "domainDisplayName": doms.get(d, d)})
            for e in g.out(n["id"], "has_attribute"):
                a = g.nodes[e["to"]]; owners[a["id"]] = (t, n)
                sm[akey].append({owner_key: name_of(n), "name": name_of(a), "dataType": data_type(a),
                                 "displayName": display_of(a), f"{owner_key}DisplayName": display_of(n)})
    steps = {}
    for p in g.of("fulfillment_pattern"):
        seq = g.steps_of(p["id"])
        for s in seq:
            steps[name_of(s)] = display_of(s)
        sm["fulfillmentPatterns"].append({"name": name_of(p), "description": (p.get("props") or {}).get("description", p.get("rationale", "")),
                                          "functionSequence": [name_of(s) for s in seq], "displayName": display_of(p),
                                          "functionSequenceDisplayNames": [display_of(s) for s in seq]})
    sm["fulfillmentFunctions"] = [{"name": k, "displayName": steps[k]} for k in sorted(steps)]
    sm["fulfillmentFunctionsDisplayNames"] = [steps[k] for k in sorted(steps)]
    sm["targetSystems"] = [{"name": name_of(s), "displayName": display_of(s)} for s in g.of("system")]
    sm["targetSystemsDisplayNames"] = [display_of(s) for s in g.of("system")]
    pat_of = {}
    for ps in g.of("product_spec"):
        for e in g.out(ps["id"], "selects_pattern"):
            p = g.nodes[e["to"]]; pat_of.setdefault(ps["id"], p)
            seq = g.steps_of(p["id"]); d = dom(ps)
            sm["productSpecFulfillmentPatternMappings"].append({"domain": d, "productSpecification": name_of(ps), "fulfillmentPattern": name_of(p),
                "functionSequence": [name_of(s) for s in seq], "domainDisplayName": doms.get(d, d), "productSpecificationDisplayName": display_of(ps),
                "fulfillmentPatternDisplayName": display_of(p), "functionSequenceDisplayNames": [display_of(s) for s in seq]})
    for ps in g.of("product_spec"):
        for e in g.out(ps["id"], "realizes"):
            c = g.nodes[e["to"]]; d = dom(ps)
            p = pat_of.get(ps["id"]) or next((g.nodes[x["to"]] for x in g.out(c["id"], "uses_pattern")), None)
            sm["productSpecCfsMappings"].append({"domain": d, "productSpecification": name_of(ps), "customerFacingService": name_of(c),
                "relationship": (e.get("qualifier") or "Primary").capitalize() if (e.get("qualifier") or "primary").lower() in ("primary", "auxiliary") else "Primary",
                "fulfillmentPattern": name_of(p) if p else "", "domainDisplayName": doms.get(d, d), "productSpecificationDisplayName": display_of(ps),
                "customerFacingServiceDisplayName": display_of(c), "fulfillmentPatternDisplayName": display_of(p) if p else ""})
    for a in g.of("attribute"):
        for e in g.out(a["id"], "maps_attribute"):
            b = g.nodes[e["to"]]
            (ta, oa), (tb, ob) = owners.get(a["id"], (None, None)), owners.get(b["id"], (None, None))
            if ta == "product_spec" and tb == "cfs":
                sm["productSpecAttributeCfsAttributeMappings"].append({"productSpecification": name_of(oa), "productSpecAttribute": name_of(a),
                    "customerFacingService": name_of(ob), "cfsAttribute": name_of(b), "dataType": data_type(a),
                    "description": e.get("type", ""), "productSpecificationDisplayName": display_of(oa), "productSpecAttributeDisplayName": display_of(a),
                    "customerFacingServiceDisplayName": display_of(ob), "cfsAttributeDisplayName": display_of(b)})
    sm["domains"] = [{"name": k, "displayName": doms[k]} for k in sorted(doms)]
    generic_sections(g, sm)
    entity = {c["id"]: c["spec"][0]["section"] for c in ONTOLOGY["classes"] if c.get("spec")} | {"product_spec": "productSpecifications", "cfs": "customerFacingServices", "fulfillment_pattern": "fulfillmentPatterns",
              "fulfillment_step": "fulfillmentFunctions", "system": "targetSystems", "domain": "domains", "attribute": "attributes",
              "rfs": "serviceModel.resourceFacingServices", "resource_logical": "serviceModel.resources", "resource_physical": "serviceModel.resources",
              "network_entity": "serviceModel.networkEntities", "requirement": "requirements", "decision": "decisions", "assumption": "assumptions"}
    ws = r.get("workspace")
    spec = {
        "schema": SPEC_FORMAT,
        "generatedAt": r["baseline"].get("approvedAt") or "DRAFT",
        "studioModel": sm,
        "x-scd": {
            "format": "scd-handoff/1.0", "ontology": ONTOLOGY["version"],
            "label": "APPROVED" if r["baseline"]["status"] == "approved" else "DRAFT — NOT APPROVED",
            "baseline": {"version": r["baseline"]["version"], "status": r["baseline"]["status"], "approver": r["baseline"]["approvedBy"], "approvedAt": r["baseline"]["approvedAt"]},
            "initiative": {"name": r["room"]["name"], "purpose": r["room"].get("purpose", ""), "scope": r["room"].get("scope", []),
                           "workspaceMode": "incremental" if ws else "net-new", **({"baselineWorkspace": {"path": ws["path"], "fingerprint": ws["fingerprint"]}} if ws else {})},
            "serviceModel": {
                "resourceFacingServices": [{"name": name_of(n), "displayName": display_of(n), "realizes": [name_of(g.nodes[e["from"]]) for e in g.inn(n["id"], "realized_by")],
                                            "resources": [name_of(g.nodes[x]) for x in g.targets(n["id"], "assigns|configures")],
                                            "systems": [name_of(g.nodes[x]) for x in g.targets(n["id"], "fulfilled_by")]} for n in g.of("rfs")],
                "resources": [{"name": name_of(n), "displayName": display_of(n), "kind": "logical" if n["type"] == "resource_logical" else "physical",
                               "locatedOn": [name_of(g.nodes[x]) for x in g.targets(n["id"], "located_on")]} for n in g.of("resource_logical") + g.of("resource_physical")],
                "networkEntities": [{"name": name_of(n), "displayName": display_of(n)} for n in g.of("network_entity")]},
            "requirements": [{"id": n["id"], "text": n["label"]} for n in g.of("requirement")],
            "decisions": [{"id": n["id"], "text": n["label"]} for n in g.of("decision")],
            "assumptions": [{"id": n["id"], "text": n["label"]} for n in g.of("assumption")],
            "acceptedFindings": [{"id": f["id"], "status": f["status"], "resolution": f.get("answer") or f.get("rationale")} for f in r["findings"]
                                 if f["status"] in ("resolved", "accepted_risk", "not_applicable", "rejected", "deferred")],
            "traceability": [{"item": n["id"], "entity": f"{entity.get(n['type'], n['type'])}/{name_of(n)}", "evidence": n["ev"], "status": n["status"],
                              **({"conditions": n["conditions"]} if n.get("conditions") else {})} for n in sorted(g.nodes.values(), key=lambda n: n["id"])
                             if n["type"] in model_types | GOVERNANCE],
            **({"incremental": incremental(r, g)} if ws else {}),
        },
    }
    return spec, excluded


HAND_BUILT = {"domains", "targetSystems", "productSpecifications", "productSpecAttributes", "customerFacingServices", "cfsAttributes", "fulfillmentFunctions",
              "fulfillmentPatterns", "productSpecFulfillmentPatternMappings", "productSpecCfsMappings", "productSpecAttributeCfsAttributeMappings",
              "targetSystemsDisplayNames", "fulfillmentFunctionsDisplayNames"}


def _field(g: "Graph", n: dict, how: str):
    """Field values declared in the ontology: out:rel / in:rel (one name), out*: / in*: (all names), ord:rel (ordered), prop:x."""
    kind, _, arg = how.partition(":")
    if kind == "prop":
        return str((n.get("props") or {}).get(arg, ""))
    if kind == "ord":
        return [name_of(x) for x in g.steps_of(n["id"], arg)]
    ends = [g.nodes[e["to"]] for e in g.out(n["id"], arg)] if kind.startswith("out") else [g.nodes[e["from"]] for e in g.inn(n["id"], arg)]
    names = [name_of(x) for x in sorted(ends, key=lambda x: x["id"])]
    return names if kind.endswith("*") else (names[0] if names else "")


def generic_sections(g: "Graph", sm: dict) -> None:
    """Fill the studioModel sections that the ontology declares per class (orchestration, PSR, runtime, lifecycle, security)."""
    for c in ONTOLOGY["classes"]:
        for spec in c.get("spec", []):
            if spec["section"] in HAND_BUILT:
                continue
            for n in g.of(c["id"]):
                entry = {"name": name_of(n), "displayName": display_of(n), "description": (n.get("props") or {}).get("description") or n.get("rationale") or ""}
                entry.update(spec.get("const", {}))
                for f, how in spec.get("fields", {}).items():
                    entry[f] = _field(g, n, how)
                sm[spec["section"]].append(entry)
    for role in g.of("role"):
        for e in g.out(role["id"], "permits"):
            task = g.nodes[e["to"]]
            sm["permissions"].append({"role": name_of(role), "task": name_of(task), "taskType": "manual" if task["type"] == "manual_task" else "automation"})


def generic_xrefs(sm: dict) -> list[str]:
    """Every relation-valued field in an ontology-declared section must name an entity present in a section of a target class."""
    section_names: dict[str, set] = {}
    for c in ONTOLOGY["classes"]:
        for spec in c.get("spec", []):
            section_names.setdefault(c["id"], set()).update(x.get("name") for x in sm.get(spec["section"], []))
    errs = []
    for c in ONTOLOGY["classes"]:
        for spec in c.get("spec", []):
            if spec["section"] in HAND_BUILT:
                continue
            for f, how in spec.get("fields", {}).items():
                kind, _, arg = how.partition(":")
                if kind == "prop":
                    continue
                r = next(x for x in ONTOLOGY["relations"] if x["id"] == arg)
                ends = r["from"] if kind.startswith("in") else r["to"]
                pool = set().union(*(section_names.get(e, set()) for e in ends))
                if not any(e in section_names for e in ends):
                    continue
                for i, x in enumerate(sm.get(spec["section"], [])):
                    if x.get("name") is None or f not in x:
                        continue
                    vals = x[f] if isinstance(x[f], list) else [x[f]] if x[f] else []
                    errs += [f"{spec['section']}[{i}].{f}: {v} is not defined in spec.json" for v in vals if v not in pool]
    for i, p in enumerate(sm.get("permissions", [])):
        if p["role"] not in section_names.get("role", set()):
            errs.append(f"permissions[{i}]: role {p['role']} is not defined")
        if p["task"] not in section_names.get("manual_task", set()) | section_names.get("automation_task", set()):
            errs.append(f"permissions[{i}]: task {p['task']} is not defined")
    return errs


# ---------------------------------------------------------------- workspace baseline (incremental updates)
def incremental(r: dict, g: Graph | None = None) -> dict:
    """Compare the design with the imported Design Studio workspace: new, changed, unchanged and untouched entities."""
    ws = r.get("workspace") or {}
    g = g or Graph(r, settled=False)
    have = {(e["class"], e["name"].lower()): e for e in ws.get("entities", []) if e.get("class")}
    by_name = {}
    for e in ws.get("entities", []):
        by_name.setdefault(e["name"].lower(), []).append(e)
    rows, matched, collisions = [], set(), []
    for n in sorted(g.nodes.values(), key=lambda n: n["id"]):
        if n["type"] in GOVERNANCE or n["type"] == "attribute":
            continue
        key = (n["type"], name_of(n).lower())
        e = have.get(key)
        if e:
            matched.add(key)
            changed = [f for f, val in (("displayName", display_of(n)), ("domain", g.domain_of(n))) if val and e.get(f) and e[f] != val]
            rows.append({"item": n["id"], "class": n["type"], "name": name_of(n), "change": "changed" if changed else "unchanged",
                         "fields": changed, "path": e["path"], "project": e["project"]})
        else:
            other = [x for x in by_name.get(name_of(n).lower(), []) if x.get("class") and x["class"] != n["type"]]
            if other:
                collisions.append({"item": n["id"], "name": name_of(n), "class": n["type"], "existing": other[0]["class"], "path": other[0]["path"]})
            rows.append({"item": n["id"], "class": n["type"], "name": name_of(n), "change": "new"})
    untouched = [{"class": e["class"], "name": e["name"], "path": e["path"]} for k, e in sorted(have.items()) if k not in matched]
    return {"rows": rows, "untouched": untouched, "collisions": collisions,
            "counts": {c: sum(1 for x in rows if x["change"] == c) for c in ("new", "changed", "unchanged")} | {"untouched": len(untouched)}}


# ---------------------------------------------------------------- JSON Schema (2020-12 subset)
def schema_errors(inst, schema: dict, root: dict | None = None, path: str = "$") -> list[str]:
    """Validates the subset the spec schema uses: $ref/$defs, type, const, enum, required, properties,
    additionalProperties, items, minItems, minLength, pattern, uniqueItems-by-key (x-uniqueKey)."""
    root = root or schema
    if "$ref" in schema:
        ref = schema["$ref"].split("/")[-1]
        return schema_errors(inst, root["$defs"][ref], root, path)
    errs: list[str] = []
    t = schema.get("type")
    kinds = {"object": dict, "array": list, "string": str, "integer": int, "boolean": bool, "number": (int, float), "null": type(None)}
    if t:
        ts = t if isinstance(t, list) else [t]
        if not any(isinstance(inst, kinds[x]) and not (x in ("integer", "number") and isinstance(inst, bool)) for x in ts):
            return [f"{path}: expected {' or '.join(ts)}"]
    if "const" in schema and inst != schema["const"]:
        errs.append(f"{path}: must be {schema['const']!r}")
    if "enum" in schema and inst not in schema["enum"]:
        errs.append(f"{path}: must be one of {', '.join(map(str, schema['enum']))}")
    if isinstance(inst, str):
        if len(inst) < schema.get("minLength", 0):
            errs.append(f"{path}: must not be empty")
        if "pattern" in schema and not re.search(schema["pattern"], inst):
            errs.append(f"{path}: {inst!r} does not match {schema['pattern']}")
    if isinstance(inst, dict):
        for k in schema.get("required", []):
            if k not in inst:
                errs.append(f"{path}: missing required field {k}")
        props = schema.get("properties", {})
        for k, val in inst.items():
            if k in props:
                errs += schema_errors(val, props[k], root, f"{path}.{k}")
            elif schema.get("additionalProperties") is False:
                errs.append(f"{path}: field {k} is not allowed")
    if isinstance(inst, list):
        if len(inst) < schema.get("minItems", 0):
            errs.append(f"{path}: needs at least {schema['minItems']} entr{'y' if schema['minItems'] == 1 else 'ies'}")
        if "items" in schema:
            for i, x in enumerate(inst):
                errs += schema_errors(x, schema["items"], root, f"{path}[{i}]")
        key = schema.get("x-uniqueKey")
        if key:
            seen = set()
            for i, x in enumerate(inst):
                k = tuple(x.get(p) for p in key) if isinstance(x, dict) else x
                if k in seen:
                    errs.append(f"{path}[{i}]: duplicate {'/'.join(key)} {'/'.join(map(str, k))}")
                seen.add(k)
    return errs


def validate_spec(r: dict, spec: dict) -> dict:
    """The validation report written beside spec.json: schema, cross-references, mandatory content,
    ontology shapes over approved content, and incremental-update rules."""
    sm = spec.get("studioModel", {})
    names = lambda k: {x.get("name") for x in sm.get(k, [])}  # noqa: E731
    ps, cfs, pats, funcs, doms = names("productSpecifications"), names("customerFacingServices"), names("fulfillmentPatterns"), names("fulfillmentFunctions"), names("domains")
    xref: list[str] = []
    for i, m in enumerate(sm.get("productSpecCfsMappings", [])):
        if m["productSpecification"] not in ps: xref.append(f"productSpecCfsMappings[{i}]: unknown product specification {m['productSpecification']}")
        if m["customerFacingService"] not in cfs: xref.append(f"productSpecCfsMappings[{i}]: unknown CFS {m['customerFacingService']}")
        if m["fulfillmentPattern"] and m["fulfillmentPattern"] not in pats: xref.append(f"productSpecCfsMappings[{i}]: unknown pattern {m['fulfillmentPattern']}")
    for i, m in enumerate(sm.get("productSpecFulfillmentPatternMappings", [])):
        if m["productSpecification"] not in ps: xref.append(f"productSpecFulfillmentPatternMappings[{i}]: unknown product specification {m['productSpecification']}")
        if m["fulfillmentPattern"] not in pats: xref.append(f"productSpecFulfillmentPatternMappings[{i}]: unknown pattern {m['fulfillmentPattern']}")
    for i, p in enumerate(sm.get("fulfillmentPatterns", [])):
        xref += [f"fulfillmentPatterns[{i}]: function {f} is not in fulfillmentFunctions" for f in p["functionSequence"] if f not in funcs]
    xref += generic_xrefs(sm)
    for k, owner, pool in (("productSpecAttributes", "productSpecification", ps), ("cfsAttributes", "customerFacingService", cfs)):
        xref += [f"{k}[{i}]: owner {a[owner]} does not exist" for i, a in enumerate(sm.get(k, [])) if a[owner] not in pool]
    for k in ("productSpecifications", "customerFacingServices"):
        xref += [f"{k}[{i}]: domain {x['domain']} is not in domains" for i, x in enumerate(sm.get(k, [])) if x.get("domain") and x["domain"] not in doms]
    mandatory: list[str] = []
    scope = set(r["room"].get("scope", []))
    if scope & {"OSM COM", "OSM SOM"} and not sm.get("productSpecifications"):
        mandatory.append("At least one approved product specification is required for OSM.")
    mapped = {m["productSpecification"] for m in sm.get("productSpecFulfillmentPatternMappings", [])} | {m["productSpecification"] for m in sm.get("productSpecCfsMappings", []) if m["fulfillmentPattern"]}
    mandatory += [f"Product specification {p} has no fulfillment pattern mapping." for p in sorted(ps - mapped)] if scope & {"OSM COM", "OSM SOM"} else []
    mandatory += [f"Fulfillment pattern {p['name']} has an empty function sequence." for p in sm.get("fulfillmentPatterns", []) if not p["functionSequence"]]
    onto = check_model(r, settled=True)
    inc = (spec.get("x-scd") or {}).get("incremental")
    inc_errors = [f"{c['name']} is new as a {CLASSES[c['class']]['label']} but the workspace already has a {CLASSES[c['existing']]['label']} with that name ({c['path']})." for c in (inc or {}).get("collisions", [])]
    inc_warn = [f"Workspace: {w}" for w in (r.get("workspace") or {}).get("problems", [])]
    sch = schema_errors(spec, SPEC_SCHEMA)
    blocking = [o for o in onto if o["severity"] == "blocking"]
    passed = not (sch or xref or mandatory or blocking or inc_errors)
    return {"format": "scd-validation-report/1.0", "spec": SPEC_FORMAT, "specFingerprint": "sha256:" + _h(spec)[:16], "passed": passed,
            "checks": {"schema": {"passed": not sch, "errors": sch},
                       "crossReferences": {"passed": not xref, "errors": xref},
                       "mandatory": {"passed": not mandatory, "errors": mandatory},
                       "ontology": {"passed": not blocking, "errors": [o["message"] for o in blocking], "warnings": [o["message"] for o in onto if o["severity"] != "blocking"], "version": ONTOLOGY["version"]},
                       "incremental": {"applies": bool(inc), "passed": not inc_errors, "errors": inc_errors, "warnings": inc_warn,
                                       **({"counts": inc["counts"]} if inc else {})}},
            "counts": {k: len(sm.get(k, [])) for k in ("domains", "productSpecifications", "customerFacingServices", "fulfillmentPatterns", "fulfillmentFunctions", "productSpecCfsMappings", "productSpecFulfillmentPatternMappings")}}


# ---------------------------------------------------------------- version comparison
def diff_spec(a: dict, b: dict) -> dict:
    """Entity-level difference between two spec.json files, section by section, matched on name (or mapping key)."""
    def key(sec, x):
        if "name" in x:
            return x["name"]
        return "|".join(str(x.get(k, "")) for k in ("productSpecification", "customerFacingService", "fulfillmentPattern", "productSpecAttribute", "cfsAttribute"))
    sa, sb = a.get("studioModel", {}), b.get("studioModel", {})
    out = {"added": [], "removed": [], "changed": [], "sections": {}}
    for sec in STUDIO_KEYS:
        xa = {key(sec, x): x for x in sa.get(sec, []) if isinstance(x, dict)}
        xb = {key(sec, x): x for x in sb.get(sec, []) if isinstance(x, dict)}
        add = sorted(set(xb) - set(xa)); rem = sorted(set(xa) - set(xb))
        chg = sorted(k for k in set(xa) & set(xb) if xa[k] != xb[k])
        if add or rem or chg:
            out["sections"][sec] = {"added": len(add), "removed": len(rem), "changed": len(chg)}
        out["added"] += [{"section": sec, "key": k} for k in add]
        out["removed"] += [{"section": sec, "key": k} for k in rem]
        out["changed"] += [{"section": sec, "key": k, "fields": sorted(f for f in set(xa[k]) | set(xb[k]) if xa[k].get(f) != xb[k].get(f))} for k in chg]
    return out


def diff_sections(a: list[dict], b: list[dict]) -> dict:
    """Difference between two versions of a source document, matched on section location."""
    xa = {s["loc"]: s["text"] for s in a}; xb = {s["loc"]: s["text"] for s in b}
    return {"added": [{"loc": k, "text": xb[k]} for k in xb if k not in xa], "removed": [{"loc": k, "text": xa[k]} for k in xa if k not in xb],
            "changed": [{"loc": k, "before": xa[k], "after": xb[k]} for k in xa if k in xb and xa[k] != xb[k]]}


# ---------------------------------------------------------------- input-package manifests
def manifest_inputs(r: dict, t: dict) -> dict:
    """What a task's input package contains right now: approved items (with content hashes), approved upstream outputs, sources."""
    items = [{"id": n["id"], "status": n["status"], "sha": _h({k: n.get(k) for k in ("type", "label", "status", "ev", "props", "conditions")})[:12]}
             for n in sorted(r["nodes"], key=lambda n: n["id"]) if n["status"] in OK]
    links = sorted(f"{e['from']}->{e['to']}:{e.get('rel') or e.get('type')}" for e in r["edges"] if e.get("status") == "approved")
    tasks = {x["id"]: x for x in r["plan"]["tasks"]}
    upstream = [{"task": d, "output": tasks.get(d, {}).get("output")} for d in t["deps"]]
    sources = [f"{s['id']}@{s['version']}:{s['checksum']}" for s in r["sources"] if s["status"] not in ("superseded", "withdrawn")]
    return {"items": items, "links": links, "upstreamOutputs": upstream, "sourceRefs": sources}


def manifest_digest(inputs: dict) -> str:
    return "sha256:" + _h(inputs)[:16]


def manifest_drift(r: dict, t: dict) -> list[str]:
    """Plain-language list of what changed since the task's manifest was approved."""
    m = t.get("manifest")
    if not m:
        return []
    now = manifest_inputs(r, t)
    if manifest_digest(now) == m["digest"]:
        return []
    before = {x["id"]: x["sha"] for x in m["inputs"]["items"]}; after = {x["id"]: x["sha"] for x in now["items"]}
    out = [f"{i} is no longer approved" for i in sorted(set(before) - set(after))]
    out += [f"{i} was approved since" for i in sorted(set(after) - set(before))]
    out += [f"{i} changed" for i in sorted(set(before) & set(after)) if before[i] != after[i]]
    if m["inputs"]["links"] != now["links"]:
        out.append("approved links changed")
    # an upstream output that was still pending when the package was approved (Full Auto approves every package
    # at Start) is expected to arrive; only replacing an output that was already there is a change
    if any(b["output"] is not None and b["output"] != a["output"] for b, a in zip(m["inputs"]["upstreamOutputs"], now["upstreamOutputs"])):
        out.append("an upstream output changed")
    if m["inputs"]["sourceRefs"] != now["sourceRefs"]:
        out.append("source documents changed")
    return out
