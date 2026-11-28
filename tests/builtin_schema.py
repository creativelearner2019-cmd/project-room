"""The project's original, built-in validators, kept only as a cross-check for the jsonschema/Ajv validation
(tests/test_contracts.py and web/src/validation.test.ts compare them on the same inputs)."""
from __future__ import annotations

import re

VIEW_TYPES = {"table", "chart", "graph", "matrix", "flow", "compare"}
VIEW_STATUSES = {"approved", "approved_conditions", "proposed", "inferred", "conflict", "incomplete", "impacted", "rejected", "not_applicable", "rework"}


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


def validate_view(v, item_types: set[str]) -> list[str]:
    REQ_TYPES, MODEL_TYPES = set(), item_types
    if not isinstance(v, dict):
        return ["The view must be a JSON object."]
    errs = [f'Field "{k}" is not allowed in a view spec.' for k in v if k not in {"type", "title", "filter", "groupBy", "columns", "compare", "pattern"}]
    if v.get("type") not in VIEW_TYPES:
        errs.append("type must be one of table, chart, graph, matrix, flow, compare.")
    if v.get("type") == "compare":
        c = v.get("compare")
        if not isinstance(c, dict) or c.get("kind") not in ("spec", "source") or not isinstance(c.get("a"), str) or not isinstance(c.get("b"), str):
            errs.append('compare needs {"kind": "spec" or "source", "a": ..., "b": ...}: spec versions like "v1" or "draft", or source ids.')
    elif "compare" in v:
        errs.append("compare is only for type compare.")
    if "pattern" in v and (v.get("type") != "flow" or not isinstance(v["pattern"], str)):
        errs.append("pattern is only for type flow and must be an item id.")
    if not isinstance(v.get("title"), str) or not v["title"].strip() or len(v["title"]) > 80:
        errs.append("title must be text up to 80 characters.")
    flt = v.get("filter")
    if flt is not None:
        if not isinstance(flt, dict):
            errs.append("filter must be an object.")
        else:
            errs += [f"filter.{k} is not allowed." for k in flt if k not in {"types", "statuses"}]
            errs += [f'Unknown item type "{t}".' for t in flt.get("types", []) if t not in REQ_TYPES | MODEL_TYPES | {"gap"}]
            errs += [f'Unknown status "{s}".' for s in flt.get("statuses", []) if s not in VIEW_STATUSES]
    if "groupBy" in v and v["groupBy"] not in ("type", "status"):
        errs.append("groupBy must be type or status.")
    if "columns" in v and v["columns"] != "status":
        errs.append("columns must be status.")
    return errs

