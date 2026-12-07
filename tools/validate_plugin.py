"""Check a plugin folder against Agent Plugins 1.0.0 and the Agent Skills format.

Usage: python3 tools/validate_plugin.py plugin

Schemas: mcp.schema.json is transcribed from https://agent-plugins.org/schemas/1.0.0/mcp.schema.json;
plugin.schema.json is rebuilt from the published field rules. Run the official schemas too when
you have network access.
"""
import json
import pathlib
import re
import sys

import jsonschema
import yaml

NAME_RE = re.compile(r"^(?!.*--)(?!.*\.\.)[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?$")
SKILL_NAME_RE = re.compile(r"^(?!.*--)[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$")
PLUGIN_SCHEMA = {
    "type": "object", "required": ["$schema", "name"], "additionalProperties": False,
    "properties": {
        "$schema": {"const": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"},
        "name": {"type": "string", "minLength": 1, "maxLength": 64},
        "version": {"type": "string"}, "description": {"type": "string"}, "homepage": {"type": "string"},
        "repository": {"type": "string"}, "license": {"type": "string"},
        "author": {"type": "object", "additionalProperties": False, "properties": {k: {"type": "string"} for k in ("name", "email", "url")}},
        "keywords": {"type": "array", "items": {"type": "string"}},
        "extensions": {"type": "object", "additionalProperties": {"type": "object"}},
    },
}
MCP_SCHEMA = {
    "type": "object", "required": ["$schema", "mcpServers"], "additionalProperties": False,
    "properties": {"$schema": {"const": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json"},
                   "mcpServers": {"type": "object", "additionalProperties": {"$ref": "#/$defs/server"}}},
    "$defs": {
        "server": {"oneOf": [{"$ref": "#/$defs/stdio"}, {"$ref": "#/$defs/http"}, {"$ref": "#/$defs/sse"}]},
        "stdio": {"type": "object", "required": ["type", "command"], "additionalProperties": False, "properties": {
            "type": {"const": "stdio"}, "command": {"type": "string", "minLength": 1}, "args": {"type": "array", "items": {"type": "string"}},
            "env": {"type": "object", "propertyNames": {"not": {"enum": ["PLUGIN_ROOT", "PLUGIN_DATA"]}}, "additionalProperties": {"type": "string"}},
            "cwd": {"type": "string", "pattern": r"^(?:\./|\$\{PLUGIN_ROOT\}(?:/|$)|\$\{PLUGIN_DATA\}(?:/|$))"}}},
        "http": {"type": "object", "required": ["type", "url"], "additionalProperties": False, "properties": {
            "type": {"const": "streamable-http"}, "url": {"type": "string", "minLength": 1}, "headers": {"type": "object", "additionalProperties": {"type": "string"}}}},
        "sse": {"type": "object", "required": ["type", "url"], "additionalProperties": False, "properties": {
            "type": {"const": "sse"}, "url": {"type": "string", "minLength": 1}, "headers": {"type": "object", "additionalProperties": {"type": "string"}}}},
    },
}


def inside(root: pathlib.Path, p: pathlib.Path) -> bool:
    try:
        p.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def main(root: pathlib.Path) -> int:
    errors, notes = [], []
    manifest = json.loads((root / "plugin.json").read_text())
    for e in jsonschema.Draft202012Validator(PLUGIN_SCHEMA).iter_errors(manifest):
        # the spec says unknown top-level fields and a non-object `extensions` are reported and ignored
        soft = e.validator == "additionalProperties" and not e.path or (list(e.path)[:1] == ["extensions"] and e.validator == "type" and len(e.path) == 1)
        (notes if soft else errors).append(f"{'WARNING' if soft else ''} plugin.json: {e.message}".strip())
    if not NAME_RE.match(manifest.get("name", "")):
        errors.append("plugin.json: name breaks the naming rules")
    notes.append(f"plugin {manifest['name']} {manifest.get('version', '')}")

    # listing page metadata read by Codex and ChatGPT (extensions."com.openai".interface)
    ui = ((manifest.get("extensions") or {}).get("com.openai") or {}).get("interface")
    if ui is not None:
        for k in ("displayName", "shortDescription", "longDescription", "developerName", "category"):
            if not isinstance(ui.get(k), str) or not ui[k].strip():
                errors.append(f"plugin.json listing: {k} is required")
        prompts = ui.get("defaultPrompt", [])
        if not isinstance(prompts, list) or len(prompts) > 3 or any(not isinstance(p, str) or not 0 < len(p) <= 128 for p in prompts):
            errors.append("plugin.json listing: defaultPrompt must be at most 3 prompts of 1-128 characters")
        for k in ("composerIcon", "logo"):
            if k in ui and not (str(ui[k]).startswith("./") and (root / ui[k]).is_file() and inside(root, root / ui[k])):
                errors.append(f"plugin.json listing: {k} must be a ./ path to a file in the plugin")
        for shot in ui.get("screenshots", []):
            if not (str(shot).startswith("./") and (root / shot).is_file() and inside(root, root / shot)):
                errors.append(f"plugin.json listing: screenshot {shot} must be a ./ path to a file in the plugin")
        notes.append(f"listing: {len(prompts)} example prompts, {len(ui.get('screenshots', []))} screenshots, category {ui.get('category')}")

    mcp_path = root / "mcp.json"
    if mcp_path.exists():
        mcp = json.loads(mcp_path.read_text())
        for e in jsonschema.Draft202012Validator(MCP_SCHEMA).iter_errors(mcp):
            errors.append(f"mcp.json: {e.message}")
        if mcp.get("$schema", "").split("/")[-2:-1] != manifest["$schema"].split("/")[-2:-1]:
            errors.append("mcp.json: $schema version does not match plugin.json")
        for name, s in mcp.get("mcpServers", {}).items():
            if s.get("type") == "stdio":
                cmd = s["command"]
                if re.search(r"\s", cmd) or "${" in cmd:
                    errors.append(f"mcp.json {name}: command must be one executable token with no placeholders")
                if cmd.startswith("./") and not inside(root, root / cmd):
                    errors.append(f"mcp.json {name}: command escapes the plugin root")
                for a in s.get("args", []) + list(s.get("env", {}).values()) + [s.get("cwd", "")]:
                    if a.startswith("${PLUGIN_ROOT}") and not inside(root, root / a.replace("${PLUGIN_ROOT}", ".", 1)):
                        errors.append(f"mcp.json {name}: {a} points outside the plugin root")
                    if a.startswith("${PLUGIN_ROOT}/") and not (root / a.replace("${PLUGIN_ROOT}/", "", 1)).exists():
                        errors.append(f"mcp.json {name}: {a} does not exist in the plugin")
                notes.append(f"MCP server {name}: stdio `{cmd}`")

    skills = root / "skills"
    for d in sorted(p for p in skills.iterdir() if p.is_dir()) if skills.is_dir() else []:
        f = d / "SKILL.md"
        if not f.is_file():
            continue
        text = f.read_text()
        m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
        if not m:
            errors.append(f"{d.name}: SKILL.md has no YAML frontmatter"); continue
        fm = yaml.safe_load(m.group(1))
        allowed = {"name", "description", "license", "compatibility", "metadata", "allowed-tools"}
        errors += [f"{d.name}: unknown frontmatter field {k}" for k in fm if k not in allowed]
        if fm.get("name") != d.name or not SKILL_NAME_RE.match(str(fm.get("name", ""))):
            errors.append(f"{d.name}: name must be valid and match the folder")
        if not (1 <= len(str(fm.get("description", ""))) <= 1024):
            errors.append(f"{d.name}: description must be 1-1024 characters")
        if "compatibility" in fm and not (1 <= len(fm["compatibility"]) <= 500):
            errors.append(f"{d.name}: compatibility must be 1-500 characters")
        if "metadata" in fm and not all(isinstance(k, str) and isinstance(v, str) for k, v in fm["metadata"].items()):
            errors.append(f"{d.name}: metadata must map strings to strings")
        if text.count("\n") > 500:
            errors.append(f"{d.name}: SKILL.md is over 500 lines")
        for link in re.findall(r"\]\(([^)#]+)\)", text):
            if not link.startswith("http") and not (d / link).exists():
                errors.append(f"{d.name}: linked file {link} is missing")
        notes.append(f"skill {d.name} ({len(fm['description'])}-char description)")

    for p in root.rglob("*"):
        if p.is_symlink() and not inside(root, p):
            errors.append(f"{p.relative_to(root)}: symlink escapes the plugin root")

    print("\n".join(notes))
    print("\n".join(f"ERROR {e}" for e in errors) or "Conforms to Agent Plugins 1.0.0 and the Agent Skills format.")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "plugin")))
