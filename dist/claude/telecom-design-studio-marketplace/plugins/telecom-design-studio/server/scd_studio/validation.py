"""JSON Schema validation (jsonschema, draft 2020-12) for spec.json, room.json, roles.json, audit entries,
manifests and view specs.

Messages keep the wording and order the project has always reported, so validation-report.json and the
screens read the same:
  spec.json   "$.studioModel.domains[0].name: must not be empty" style, in document order (the order of the
              original built-in validator, which tests/builtin_schema.py keeps as a cross-check)
  view spec   the rule sentences in the view schema (x-message, x-required), in their x-order
x-uniqueKey (no duplicate names in a studioModel section) is this project's extension keyword: jsonschema
checks the standard keywords and a small walk over the same schema checks uniqueness.
web/src/validation.ts does the same with Ajv; tests/test_parity.py compares the two.
"""
from __future__ import annotations

import json
import pathlib
import sys
from functools import lru_cache

from jsonschema import Draft202012Validator
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT202012

SCHEMAS = pathlib.Path(__file__).parent / "schemas"
FILES = {"spec": "studio-model-spec.v2.schema.json", "room": "room.schema.json", "roles": "roles.schema.json",
         "audit": "audit-entry.schema.json", "manifest": "manifest.schema.json", "view": "view.schema.json"}


@lru_cache(maxsize=None)
def schema(name: str) -> dict:
    return json.loads((SCHEMAS / FILES[name]).read_text(encoding="utf-8"))


@lru_cache(maxsize=None)
def _registry() -> Registry:
    res = [(schema(n)["$id"], Resource.from_contents(schema(n), default_specification=DRAFT202012)) for n in FILES]
    return Registry().with_resources(res)


@lru_cache(maxsize=None)
def validator(name: str) -> Draft202012Validator:
    return Draft202012Validator(schema(name), registry=_registry())


def errors(name: str, inst) -> list[str]:
    """Plain jsonschema messages with the instance path, for room.json, roles.json, audit entries and manifests."""
    out = []
    for e in sorted(validator(name).iter_errors(inst), key=lambda e: [str(x) for x in e.absolute_path]):
        out.append(f"{'/'.join(str(x) for x in e.absolute_path) or '(root)'}: {e.message}")
    return out


def warn_if_invalid(name: str, inst, where: str) -> list[str]:
    errs = errors(name, inst)
    if errs:  # stderr: the MCP channel is stdout
        print(f"scd-studio: {where} does not match {FILES[name]}: " + "; ".join(errs[:3]), file=sys.stderr)
    return errs


# ---------------------------------------------------------------- spec.json, in the original wording and order
_KINDS = {"object": dict, "array": list, "string": str, "integer": int, "boolean": bool, "number": (int, float), "null": type(None)}


def _is(t: str, v) -> bool:
    return isinstance(v, _KINDS[t]) and not (t in ("integer", "number") and isinstance(v, bool))


def _resolve(s: dict, root: dict) -> dict:
    while "$ref" in s:
        s = root["$defs"][s["$ref"].split("/")[-1]]
    return s


def _pstr(path: list) -> str:
    return "$" + "".join(f"[{p}]" if isinstance(p, int) else f".{p}" for p in path)


def _order(inst, path: list) -> list:
    """Sort key: object keys by their position in the instance, array items by index."""
    key, cur = [], inst
    for p in path:
        if isinstance(cur, dict):
            key.append((2, list(cur).index(p) if p in cur else 10**6)); cur = cur.get(p)
        elif isinstance(cur, list):
            key.append((2, p)); cur = cur[p] if isinstance(p, int) and p < len(cur) else None
        else:
            key.append((2, 0)); cur = None
    return key


def _unique_walk(s: dict, root: dict, inst, path: list, out: list) -> None:
    s = _resolve(s, root)
    t = s.get("type")
    if t and not any(_is(x, inst) for x in (t if isinstance(t, list) else [t])):
        return
    if isinstance(inst, dict):
        for k, v in inst.items():
            if k in s.get("properties", {}):
                _unique_walk(s["properties"][k], root, v, path + [k], out)
    if isinstance(inst, list):
        if "items" in s:
            for i, x in enumerate(inst):
                _unique_walk(s["items"], root, x, path + [i], out)
        key = s.get("x-uniqueKey")
        if key:
            seen = set()
            for i, x in enumerate(inst):
                k = tuple(x.get(p) for p in key) if isinstance(x, dict) else x
                h = json.dumps(k, sort_keys=True, default=str)  # a value of the wrong type is still compared, not a crash
                if h in seen:
                    out.append((path, (3, i), f"{_pstr(path + [i])}: duplicate {'/'.join(key)} {'/'.join(map(str, k))}"))
                seen.add(h)


def spec_errors(spec) -> list[str]:
    """spec.json against the cartridge generator's schema."""
    root = schema("spec")
    found: list[tuple[list, tuple, str]] = []  # (node path, rank, message)
    typed_bad: list[list] = []
    for e in validator("spec").iter_errors(spec):
        path, kw, s, v = list(e.absolute_path), e.validator, e.schema, e.instance
        if kw == "type":
            ts = s["type"] if isinstance(s["type"], list) else [s["type"]]
            typed_bad.append(path); found.append((path, (0, 0), f"{_pstr(path)}: expected {' or '.join(ts)}"))
        elif kw == "const":
            found.append((path, (0, 1), f"{_pstr(path)}: must be {s['const']!r}"))
        elif kw == "enum":
            found.append((path, (0, 2), f"{_pstr(path)}: must be one of {', '.join(map(str, s['enum']))}"))
        elif kw == "minLength":
            found.append((path, (0, 3), f"{_pstr(path)}: must not be empty"))
        elif kw == "pattern":
            found.append((path, (0, 4), f"{_pstr(path)}: {v!r} does not match {s['pattern']}"))
        elif kw == "required":
            for i, k in enumerate(s["required"]):
                if k not in v:
                    found.append((path, (1, i), f"{_pstr(path)}: missing required field {k}"))
        elif kw == "additionalProperties":
            for k in v:
                if k not in s.get("properties", {}):
                    found.append((path, (2, list(v).index(k)), f"{_pstr(path)}: field {k} is not allowed"))
        elif kw == "minItems":
            n = s["minItems"]
            found.append((path, (1, 0), f"{_pstr(path)}: needs at least {n} entr{'y' if n == 1 else 'ies'}"))
    _unique_walk(root, root, spec, [], found)
    # the original stops at a value of the wrong type: nothing below it is reported
    keep = [f for f in found if not any(f[0][:len(b)] == b and not (f[0] == b and f[1] == (0, 0)) for b in typed_bad)]
    seen, out = set(), []
    for path, rank, msg in sorted(keep, key=lambda f: (_order(spec, f[0]) + [f[1]])):
        if (tuple(map(str, path)), rank) not in seen:  # jsonschema reports each missing field separately; one line each
            seen.add((tuple(map(str, path)), rank)); out.append(msg)
    return out


# ---------------------------------------------------------------- view spec, in the rule sentences
def view_errors(v) -> list[str]:
    msgs: list[tuple[int, list, str]] = []
    for e in validator("view").iter_errors(v):
        path, s = list(e.absolute_path), e.schema
        if e.validator == "required":
            for k in s["required"]:
                if isinstance(v, dict) and k not in v and k in s.get("x-required", {}):
                    order = {"type": 2, "title": 5}.get(k, 3)
                    msgs.append((order, path + [k], s["x-required"][k]))
            continue
        if "x-message" not in s:
            continue
        key = path[-1] if path else ""
        msgs.append((s.get("x-order", 99), path, s["x-message"].replace("{key}", str(key)).replace("{value}", str(e.instance))))
    if not isinstance(v, dict):
        return [schema("view")["x-message"]]
    out, seen = [], set()
    for order, path, msg in sorted(msgs, key=lambda m: (m[0], _order(v, m[1]))):
        if msg in seen and order not in (7, 8, 9):
            continue
        seen.add(msg); out.append(msg)
    return out
