"""Claude hook: stop direct edits to governed room files. Only the scd-studio server writes them."""
import json, pathlib, sys
data = json.load(sys.stdin)
path = str((data.get("tool_input") or {}).get("file_path") or (data.get("tool_input") or {}).get("path") or "")
norm = path.replace("\\", "/")
p = pathlib.Path(norm)
in_room = any(a.name in ("handoff", "manifests", "specs", "rework") and (a.parent / "room.json").exists() for a in p.parents)
if path.endswith(("audit.jsonl", "room.json", "roles.json")) or in_room or (p.name == ".gitattributes" and (p.parent / "room.json").exists()):
    print("Blocked: project-room files change only through the scd-studio tools, so every change is audited.", file=sys.stderr)
    sys.exit(2)
sys.exit(0)
