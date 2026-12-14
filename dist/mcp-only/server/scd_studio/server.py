"""scd-studio MCP server: serves the nine MCP App screens and enforces the room rules.

Local-only: started over stdio by the AI host from the plugin's mcp.json.
    SCD_ROOMS_DIR  where rooms live (mcp.json sets ${PLUGIN_DATA}/rooms)
    SCD_ROOM       optional: pin one room folder
    SCD_USER       optional: acting identity; otherwise the OS login the host runs under

Tool visibility (MCP Apps):
  model + app : open_* tools (the assistant opens a screen), propose_view, submit_task_output
  app only    : every approval and decision tool, so only a person clicking a screen can call them
"""
from __future__ import annotations

import json
import sys
import os
import pathlib

from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult, TextContent

from . import __version__
from . import model as M
from . import rules as R
from .room import Room, display_name, who

UI_DIR = pathlib.Path(__file__).parent / "ui"
MIME = "text/html;profile=mcp-app"
SCREENS = {
    "room": ("open_project_room", "Open the project room: readiness, gaps and findings, documents, activity."),
    "review": ("open_review_queue", "Open the review queue: interpretation, proposed items, evidence and decisions."),
    "graph": ("open_knowledge_graph", "Open the knowledge graph explorer."),
    "sf": ("open_service_fulfillment", "Open the Service Fulfillment flow and catalog mapping view."),
    "nrm": ("open_network_resources", "Open the Network & Resource view with missing-information list and reverse trace."),
    "osm": ("open_osm_design", "Open the OSM design views: product catalog and mapping, fulfillment patterns, order model, orchestration, change and status control, "
            "process and tasks, integration, service order (SOM), and readiness and packaging. view: optional '<section>.<tab>' to open, for example "
            "'orchestration.plan' (plan preview), 'mapping.char-mapping' (characteristic mapping) or 'readiness.walkthrough' (sample order)."),
    "plan": ("open_plan_board", "Open the execution plan board: task graph, input packages, outputs."),
    "handoff": ("open_handoff", "Open the handoff cockpit: gates, baseline approval, spec.json and release."),
    "explore": ("open_explore", "Open the exploration view for custom read-only views."),
}
APP_ONLY = {"ui": {"visibility": ["app"]}}
# The OSM design screen's views, "<section>.<tab>" (web/src/screens-osm.ts OSM_SECTIONS; test_osm_views keeps them in step).
OSM_VIEWS = [
    "catalog.products", "catalog.characteristics",
    "mapping.product-cfs", "mapping.char-mapping", "mapping.product-pattern",
    "patterns.patterns", "patterns.functions", "patterns.catalog-map",
    "orders.orders", "orders.items", "orders.data", "orders.recognition", "orders.lifecycle",
    "orchestration.plan", "orchestration.decomposition", "orchestration.stages", "orchestration.routing", "orchestration.granularity", "orchestration.dependencies",
    "change.ponr", "change.revisions", "change.status",
    "process.flows", "process.tasks", "process.exceptions", "process.jeopardy",
    "integration.systems", "integration.contracts", "integration.mapping", "integration.com-som",
    "som.cfs-rfs", "som.som-orchestration", "som.som-status",
    "readiness.checklist", "readiness.compare", "readiness.cartridges", "readiness.roles", "readiness.walkthrough",
]

server = MCPServer(name="scd-studio", version=__version__,
                   instructions="Telecom design project room. Proposals come from the assistant; approvals only from people on the App screens.")


def _rooms_dir() -> pathlib.Path:
    v = (os.environ.get("SCD_ROOMS_DIR") or "").strip()
    if not v or v.startswith("${"):  # unset, or an optional setting passed through unexpanded
        legacy = pathlib.Path.home() / "Documents" / "telecom-rooms"
        v = str(legacy) if legacy.is_dir() else "rooms"
    return pathlib.Path(v).expanduser()


def _active_folder() -> pathlib.Path:
    if os.environ.get("SCD_ROOM"):
        return pathlib.Path(os.environ["SCD_ROOM"]).expanduser()
    pointer = _rooms_dir() / ".active"
    if pointer.exists():
        return pathlib.Path(pointer.read_text(encoding="utf-8").strip())
    return _rooms_dir() / "northstar"


def _room() -> Room:
    folder = _active_folder()
    if not (folder / "room.json").exists():  # first run: seed the demo room, with the local user as its reviewer/approver
        folder.mkdir(parents=True, exist_ok=True)
        seed = json.loads((pathlib.Path(__file__).parent / "seed" / "room-northstar.json").read_text(encoding="utf-8"))
        if not os.environ.get("SCD_USER"):
            me = who(None)
            seed["people"][0].setdefault("logins", []).append(me)
            name = display_name(me)
            if name != me:  # the sample's first person is you: use your name for it throughout the sample
                old = seed["people"][0]["name"]
                seed = json.loads(json.dumps(seed).replace(json.dumps(old)[1:-1], json.dumps(name)[1:-1]))
        (folder / "room.json").write_text(json.dumps(seed, indent=2), encoding="utf-8", newline="\n")
    room = Room(folder)
    _read_waiting_sources(room)
    return room


_TRIED: set[tuple[str, str]] = set()  # (room folder, source id): read at most once per server start


def _read_waiting_sources(room: Room) -> None:
    """Documents registered before sections were read automatically (or whose reading failed) get one try with the
    local parser when the server first sees them. Scans and images keep waiting for the assistant's vision."""
    for src in room.r.get("sources", []):
        key = (str(room.folder), src["id"])
        if src.get("status") != "registered" or key in _TRIED:
            continue
        _TRIED.add(key)
        p = src.get("path", "")
        f = room.folder / p if p and not pathlib.Path(p).is_absolute() else pathlib.Path(p)
        if p and f.is_file():
            note = room._auto_extract(src["id"], f)
            if src["status"] == "extracted":
                room._save()
                print(f"scd-studio: {src['id']} {note}", file=sys.stderr)


def _portfolio() -> list[dict]:
    """Every room in the rooms folder plus the active one, for the Projects screen."""
    seen, out = set(), []
    folders = [p.parent for p in _rooms_dir().glob("*/room.json")] + [_active_folder()]
    for f in folders:
        try:
            key = str(f.resolve())
            if key in seen or not (f / "room.json").exists():
                continue
            seen.add(key)
            d = json.loads((f / "room.json").read_text(encoding="utf-8"))
            st = Room(f).snapshot()["room"]["status"] if f.resolve() == _active_folder().resolve() else _quick_status(d)
            docs = sum(1 for x in d.get("sources", []) if x.get("status") not in ("superseded", "withdrawn"))
            out.append({"id": d["room"]["id"], "name": d["room"]["name"], "status": st, "updated": (d["room"].get("updated") or "")[:10], "folder": key, "documents": docs})
        except (OSError, ValueError, KeyError):
            continue
    return sorted(out, key=lambda x: x["updated"], reverse=True)


def _quick_status(d: dict) -> str:
    d = R.normalize({**d, "user": {"roles": []}})
    return R.room_status(d)


AI_TEXT_LIMIT = 40_000  # characters of facts for the assistant per result; search_room reaches the rest


def _ai_facts(res: dict, sections_of: str | None = None) -> dict:
    """What the assistant needs from a result, as plain data: the room's state in brief, anything the tool returned
    besides the room, and, for the document it just read, its sections. Section text of documents classified
    Restricted is never included; the screens apply the same rule when they show sources to the assistant."""
    r = res["room"]
    folder = _active_folder()
    def src_path(x: dict) -> str:
        p = x.get("path", "")
        return str(folder / p) if p and not pathlib.Path(p).is_absolute() else p
    by_status: dict[str, int] = {}
    for n in r.get("nodes", []):
        by_status[n["status"]] = by_status.get(n["status"], 0) + 1
    facts = {
        "room": {k: r["room"].get(k) for k in ("id", "name", "status", "owner", "scope", "purpose")},
        "you": {"name": r.get("user", {}).get("name"), "roles": r.get("user", {}).get("roles", [])},
        "sources": [{"id": x["id"], "title": x["title"], "type": x.get("type"), "status": x["status"], "classification": x.get("classification"),
                     "sections": len(x.get("sections", [])), "path": src_path(x)} for x in r.get("sources", [])],
        "items": {"total": len(r.get("nodes", [])), "byStatus": by_status,
                  "toReview": [{"id": n["id"], "type": n["type"], "label": n["label"], "status": n["status"]} for n in r.get("nodes", [])
                               if n["status"] in ("proposed", "inferred", "conflict", "incomplete", "rework", "impacted")][:40]},
        "openFindings": [{"id": f["id"], "title": f["title"], "severity": f.get("severity"), "owner": f.get("owner"), "status": f["status"]}
                         for f in r.get("findings", []) if f.get("status") not in ("resolved", "closed", "dismissed")][:30],
        "plan": {k: r.get("plan", {}).get(k) for k in ("version", "status", "goal")},
        "baseline": r.get("baseline", {}).get("status"), "handoff": r.get("handoff", {}).get("status"),
    }
    extra = {k: v for k, v in res.items() if k not in ("ok", "message", "room")}
    if extra:
        facts["result"] = extra
    if sections_of:
        src = next((x for x in r.get("sources", []) if x["id"] == sections_of), None)
        if src and str(src.get("classification", "")).lower() == "restricted":
            facts["sections"] = f"{src['title']} is classified Restricted: its text is not shared with the assistant."
        elif src:
            facts["sections"] = [{"ref": f"{src['id']}#{x['loc']}", "text": x["text"]} for x in src.get("sections", [])]
    return facts


def _out(res: dict, sections_of: str | None = None) -> CallToolResult:
    """Structured result for the screens (unchanged), and text for the assistant: a one-line status, then the facts
    it needs as JSON (MCP: a tool that returns structured content should also return it as text)."""
    room = res["room"]
    room["portfolio"] = _portfolio() or room.get("portfolio", [])
    text = f"{'OK' if res['ok'] else 'Refused'}: {res['message']} (room status: {room['room']['status']})"
    facts = json.dumps(_ai_facts(res, sections_of), ensure_ascii=False, default=str)
    if len(facts) > AI_TEXT_LIMIT:
        facts = facts[:AI_TEXT_LIMIT] + ' … [cut here: use search_room to find specific sections, items or findings]'
    return CallToolResult(content=[TextContent(type="text", text=text), TextContent(type="text", text=facts)], structured_content=res, is_error=False)


def _app_tool_early(name: str, desc: str):
    return lambda fn: server.tool(name=name, description=desc, meta=APP_ONLY)(fn)


# ---- UI resources ---------------------------------------------------------
def _register_screen(screen: str, tool: str, desc: str) -> None:
    uri = f"ui://scd-studio/{screen}"

    @server.resource(uri, name=f"scd-{screen}", mime_type=MIME, description=desc,
                     meta={"ui": {"csp": {"connectDomains": [], "resourceDomains": []}, "prefersBorder": False}})
    def _html() -> str:
        return (UI_DIR / f"{screen}.html").read_text(encoding="utf-8")

    if screen == "osm":
        @server.tool(name=tool, description=desc, meta={"ui": {"resourceUri": uri, "visibility": ["model", "app"]}})
        def _open_osm(view: str = "") -> CallToolResult:
            rm = _room(); v = (view or "").strip()
            if v and v.split("|")[0] not in OSM_VIEWS and v.split("|")[0] not in {x.split(".")[0] for x in OSM_VIEWS}:
                return _out({"ok": False, "message": f"Unknown OSM view {v!r}. Use one of: {', '.join(OSM_VIEWS)}.", "room": rm.snapshot()})
            return _out({"ok": True, "message": f"Opened OSM design{' · ' + v if v else ''}.", "room": rm.snapshot(), "param": v})
        return

    @server.tool(name=tool, description=desc, meta={"ui": {"resourceUri": uri, "visibility": ["model", "app"]}})
    def _open() -> CallToolResult:
        rm = _room()
        return _out({"ok": True, "message": f"Opened {screen}.", "room": rm.snapshot()})


for _s, (_t, _d) in SCREENS.items():
    _register_screen(_s, _t, _d)


# ---- tools the assistant may call ----------------------------------------
@server.tool(description="Propose a read-only exploration view as a JSON view spec (type table|chart|graph|matrix|flow|compare, title, filter, groupBy, columns; flow takes pattern, compare takes {kind: spec|source, a, b}). Never HTML or code.",
             meta={"ui": {"resourceUri": "ui://scd-studio/explore", "visibility": ["model", "app"]}})
def propose_view(spec: dict) -> CallToolResult:
    rm = _room(); errs = R.validate_view(spec)
    return _out({"ok": not errs, "message": " ".join(errs) or "View spec is valid.", "room": rm.snapshot(), "view": None if errs else spec})


@server.tool(description="Create a new project room and make it active. folder: optional absolute path (for example a git repository); default is the plugin's data folder.")
def create_room(name: str, purpose: str, scope: list[str], folder: str = "") -> CallToolResult:
    slug = "".join(c if c.isalnum() else "-" for c in name.lower()).strip("-") or "room"
    target = pathlib.Path(folder).expanduser() if folder else _rooms_dir() / slug
    if (target / "room.json").exists():
        return _out({"ok": False, "message": f"A room already exists in {target}.", "room": Room(target).snapshot()})
    target.mkdir(parents=True, exist_ok=True)
    me = who(None)
    data = {"schemaVersion": "0.1.0",
            "room": {"id": f"room-{slug}", "name": name, "owner": display_name(me), "status": "capturing", "updated": "", "scope": scope, "purpose": purpose},
            "user": {}, "people": [{"id": f"u-{me}", "name": display_name(me), "logins": [me], "roles": ["reviewer", "approver"]}],
            "portfolio": [], "sources": [], "nodes": [], "edges": [], "findings": [],
            "interpretations": [],
            "plan": {"version": 0, "status": "draft", "approvedBy": None, "approvedAt": None, "goal": "", "tasks": []},
            "baseline": {"status": "not_approved", "version": None, "approvedBy": None, "approvedAt": None},
            "handoff": {"status": "draft", "bundleId": None, "checksum": None, "validation": "not_run", "released": False},
            "artifacts": [], "activity": [], "audit": [], "views": []}
    (target / "room.json").write_text(json.dumps(data, indent=2), encoding="utf-8", newline="\n")
    from . import gitsync
    if gitsync.repo_root(target):  # inside a team repository: add the merge rules that keep the audit log append-only
        gitsync.prepare(target)
    _rooms_dir().mkdir(parents=True, exist_ok=True)
    (_rooms_dir() / ".active").write_text(str(target), encoding="utf-8", newline="\n")
    return _out({"ok": True, "message": f"Created room {name} in {target}. Add a release authority to its people list before release.", "room": Room(target).snapshot()})


@server.tool(description="List the project rooms in the rooms folder.")
def list_rooms() -> CallToolResult:
    room = _room()  # first: on a new rooms folder this creates the sample room, which the count must include
    return _out({"ok": True, "message": f"{len(_portfolio())} project room(s).", "room": room.snapshot()})


@server.tool(description="Make a project room active, by its room id (from list_rooms) or its folder path.")
def select_room(folder: str = "", room_id: str = "") -> CallToolResult:
    if room_id:
        match = next((p for p in _portfolio() if p["id"] == room_id), None)
        if not match:
            return _out({"ok": False, "message": f"No room with id {room_id}.", "room": _room().snapshot()})
        folder = match["folder"]
    target = pathlib.Path(folder).expanduser()
    if not (target / "room.json").exists():
        return _out({"ok": False, "message": "No room.json in that folder.", "room": _room().snapshot()})
    _rooms_dir().mkdir(parents=True, exist_ok=True)
    (_rooms_dir() / ".active").write_text(str(target), encoding="utf-8", newline="\n")
    return _out({"ok": True, "message": f"Active room: {target}.", "room": Room(target).snapshot()})


@server.tool(description="Register a source document (path to a local file). Pass the text sections you extracted, each with a precise location (loc) and text. Old binary Office formats, macro-enabled files and executables are refused.")
def register_source(path: str, title: str = "", classification: str = "Internal", sections: list[dict] | None = None) -> CallToolResult:
    res = _room().apply("register_source", {"path": path, "title": title, "classification": classification, "sections": sections or []})
    return _out(res, sections_of=res.get("sourceId"))


@server.tool(description="Propose extracted items, links and findings. Everything is stored as proposed (or inferred when there is no evidence) and waits for human review. Evidence refs use 'SOURCE_ID#loc'. "
                         "Item types and link types come from the SCD ontology (get_ontology): a link whose type is not a relation allowed between its two item types is refused. "
                         "Items may carry props defined by their class, e.g. name and domain for product_spec and cfs, dataType for attribute.")
def propose_items(items: list[dict] | None = None, edges: list[dict] | None = None, findings: list[dict] | None = None) -> CallToolResult:
    return _out(_room().apply("propose_items", {"items": items or [], "edges": edges or [], "findings": findings or []}))


@_app_tool_early("upload_source", "Upload a document from a screen (base64 content). The file is stored in the room and registered; the assistant then extracts it.")
def upload_source(filename: str, content_base64: str, classification: str = "Internal", replaces: str = "") -> CallToolResult:
    res = _room().apply("upload_source", {"filename": filename, "content_base64": content_base64, "classification": classification, "replaces": replaces})
    return _out(res, sections_of=res.get("sourceId"))


@server.tool(description="Add the sections you extracted from a registered source (each with loc and text). Use after a person uploads a document; read the file at the source's path in get_room.")
def add_source_sections(source_id: str, sections: list[dict]) -> CallToolResult:
    return _out(_room().apply("add_source_sections", {"source_id": source_id, "sections": sections}), sections_of=source_id)


@server.tool(description="Attach evidence from another registered source (refs 'SOURCE_ID#loc') to an existing item or finding. Use when a second source confirms something already proposed.")
def add_evidence(item_id: str, refs: list[str]) -> CallToolResult:
    return _out(_room().apply("add_evidence", {"item_id": item_id, "refs": refs}))


@server.tool(description="Propose the service-flow interpretation for confirmation: ordered steps (label, sub, state ok|warn|accent) and key fields (key, value, state ok|warn); warn marks what still needs a decision.")
def propose_interpretation(source_id: str, headline: str, subline: str, steps: list[dict], fields: list[dict], context: str = "", interp_id: str = "", note: str = "") -> CallToolResult:
    """steps: [{id, label, sub, state, deps: [step ids]}]; steps with no deps in common run in parallel. Pass interp_id to revise one after a correction."""
    return _out(_room().apply("propose_interpretation", {"source_id": source_id, "headline": headline, "subline": subline, "steps": steps, "fields": fields,
                                                        "context": context, "interp_id": interp_id, "note": note}))


@server.tool(description="Report live progress of what you are doing for the project (kind: validating, extracting, planning or executing) so people see it on the screens. Call again as each step completes, then finish_progress.")
def report_progress(kind: str, label: str, done: int, total: int, steps: list[dict] | None = None, detail: str = "") -> CallToolResult:
    return _out(_room().apply("report_progress", {"kind": kind, "label": label, "done": done, "total": total, "steps": steps or [], "detail": detail}))


@server.tool(description="Start processing documents end to end (sections, requirements and model, gaps, interpretation). Shows the run on the screens at once and "
                         "returns the steps to do next. source_ids: optional; default is every document no item cites yet.")
def start_processing(source_ids: list[str] | None = None) -> CallToolResult:
    return _out(_room().apply("start_processing", {"source_ids": source_ids or []}))


@server.tool(description="Mark the current reported activity as finished, with a one-line summary. Pass failed=true when it stopped on a failure; a plan run that stopped is recorded as failed either way.")
def finish_progress(summary: str = "", failed: bool = False) -> CallToolResult:
    return _out(_room().apply("finish_progress", {"summary": summary, "failed": failed}))


@server.tool(description="During a plan run started by a person, get the next ready task and mark it running. Execute it, then call submit_task_output. Repeat until it says all tasks are complete.")
def next_task() -> CallToolResult:
    return _out(_room().apply("next_task", {}))


@server.tool(description="Propose an execution plan version: tasks with id, title, capability (from the catalog), deps and blockers (finding ids). It is stored as a draft and needs human approval.")
def propose_plan(goal: str, tasks: list[dict]) -> CallToolResult:
    return _out(_room().apply("propose_plan", {"goal": goal, "tasks": tasks}))


@server.tool(description="Read the capability catalog that plan tasks must map to.", meta={"ui": {"visibility": ["model"]}})
def get_capability_catalog() -> CallToolResult:
    cat = json.loads((pathlib.Path(__file__).parent / "catalog.json").read_text(encoding="utf-8"))
    return CallToolResult(content=[TextContent(type="text", text=json.dumps(cat, indent=2))], structured_content=cat)


@server.tool(description="Record the output (or failure) of a running plan task. The output then waits for human review.")
def submit_task_output(task_id: str, output_ref: str, succeeded: bool = True, detail: str = "") -> CallToolResult:
    return _out(_room().apply("submit_task_output", {"task_id": task_id, "output_ref": output_ref, "succeeded": succeeded, "detail": detail}))


@server.tool(description="Parse a registered source's stored file locally (PDF, Word, Excel, PowerPoint, Visio, draw.io, Markdown, HTML, CSV, JSON, YAML) and add its sections with location anchors. Images and scanned PDFs still need the host AI.")
def extract_sections(source_id: str) -> CallToolResult:
    return _out(_room().apply("extract_sections", {"source_id": source_id}), sections_of=source_id)


@server.tool(description="Import an existing Oracle Communications Design Studio workspace (output root, workspace folder or one project) as the project's starting baseline. "
                         "Records its projects and entities, registers it as a source, and makes spec.json an incremental update (new, changed, untouched).")
def import_workspace(path: str) -> CallToolResult:
    return _out(_room().apply("import_workspace", {"path": path}))


@server.tool(description="Compare versions without changing anything: kind spec with a and b as 'v1', 'v2' ... or 'draft'; kind source with two source ids (for example an old and a new version of a document).",
             meta={"ui": {"visibility": ["model", "app"]}})
def compare_versions(kind: str, a: str, b: str) -> CallToolResult:
    res = _room().apply("compare_versions", {"kind": kind, "a": a, "b": b})
    return _out(res)


@server.tool(description="Read the SCD ontology: item classes (with TM Forum SID alignment and Design Studio native types), link relations with allowed source and target types and aliases, and completeness rules.",
             meta={"ui": {"visibility": ["model"]}})
def get_ontology() -> CallToolResult:
    return CallToolResult(content=[TextContent(type="text", text=json.dumps(M.ONTOLOGY))], structured_content={"ok": True, "message": f"SCD ontology {M.ONTOLOGY['version']}.", "ontology": M.ONTOLOGY})


@server.tool(description="Check the room's model against the ontology's completeness rules and the current spec.json against its schema and handoff checks. Read-only.",
             meta={"ui": {"visibility": ["model", "app"]}})
def check_model() -> CallToolResult:
    rm = _room(); spec, _ = R.build_spec(rm.r)
    rep = M.validate_spec(rm.r, spec); onto = M.check_model(rm.r)
    b = [v for v in onto if v["severity"] == "blocking"]
    return _out({"ok": True, "message": f"{len(b)} blocking and {len(onto) - len(b)} warning ontology finding(s) across all items; handoff validation of approved content {'passes' if rep['passed'] else 'fails'}.",
                 "room": rm.snapshot(), "ontologyFindings": onto, "validationReport": rep})


@server.tool(description="When the active room last changed (screens poll this, then reload the room only if it changed).", meta=APP_ONLY)
def room_stamp() -> CallToolResult:
    f = _active_folder() / "room.json"
    stamp = f"{f.parent}:{f.stat().st_mtime_ns if f.exists() else 0}"
    return CallToolResult(content=[TextContent(type="text", text=stamp)], structured_content={"ok": True, "message": "", "stamp": stamp}, is_error=False)


@server.tool(description="Read the room's current state summary.", meta={"ui": {"visibility": ["model", "app"]}})
def get_room() -> CallToolResult:
    rm = _room()
    return _out({"ok": True, "message": "Loaded.", "room": rm.snapshot()})


# ---- tools only a person on an App screen can call ------------------------
def _app_tool(name: str, desc: str):
    def deco(fn):
        return server.tool(name=name, description=desc, meta=APP_ONLY)(fn)
    return deco


@_app_tool("answer_question", "Record a person's answer to an open finding.")
def answer_question(finding_id: str, answer: str) -> CallToolResult:
    return _out(_room().apply("answer_question", {"finding_id": finding_id, "answer": answer}))


@_app_tool("disposition_finding", "Accept risk, defer, mark not applicable or reject a finding, with rationale.")
def disposition_finding(finding_id: str, disposition: str, rationale: str = "") -> CallToolResult:
    return _out(_room().apply("disposition_finding", {"finding_id": finding_id, "disposition": disposition, "rationale": rationale}))


@_app_tool("review_item", "Approve, approve with conditions, reject, return for rework, mark not applicable or annotate an item.")
def review_item(item_id: str, decision: str, rationale: str = "") -> CallToolResult:
    return _out(_room().apply("review_item", {"item_id": item_id, "decision": decision, "rationale": rationale}))


@_app_tool("set_relationship", "Set whether a customer-facing service is the Primary or an Auxiliary service of a product specification.")
def set_relationship(product_id: str, cfs_id: str, relationship: str, rationale: str = "") -> CallToolResult:
    return _out(_room().apply("set_relationship", {"product_id": product_id, "cfs_id": cfs_id, "relationship": relationship, "rationale": rationale}))


@_app_tool("export_file", "Save a file the screens offer for download into the project folder's exports/ folder (used when the host cannot download).")
def export_file(name: str, content_b64: str) -> CallToolResult:
    return _out(_room().apply("export_file", {"name": name, "content_b64": content_b64}))


@_app_tool("review_items", "Give several items the same review decision at once (approve, approve with conditions, reject, return for rework, not applicable).")
def review_items(item_ids: list[str], decision: str, rationale: str = "") -> CallToolResult:
    return _out(_room().apply("review_items", {"item_ids": item_ids, "decision": decision, "rationale": rationale}))


@_app_tool("correct_interpretation", "Record a correction to a service flow interpretation.")
def correct_interpretation(text: str, interp_id: str = "") -> CallToolResult:
    return _out(_room().apply("correct_interpretation", {"text": text, "interp_id": interp_id}))


@_app_tool("confirm_interpretation", "Confirm a service flow interpretation. Confirming the last one also approves every proposed or inferred item; conflicts and incomplete items stay for a person.")
def confirm_interpretation(interp_id: str = "") -> CallToolResult:
    return _out(_room().apply("confirm_interpretation", {"interp_id": interp_id}))


@_app_tool("update_room", "Edit project details: name, owner, description, lifecycle, participants, Jira references, release, workspace baseline.")
def update_room(name: str = "", owner: str = "", description: str = "", lifecycle: str = "", participants: list[str] | None = None,
                jira_refs: list[str] | None = None, release: str = "", workspace_baseline: str = "") -> CallToolResult:
    return _out(_room().apply("update_room", {"name": name, "owner": owner, "description": description, "lifecycle": lifecycle, "participants": participants,
                                              "jira_refs": jira_refs, "release": release, "workspace_baseline": workspace_baseline}))


@_app_tool("sync_room", "Share the room with the team: commit, pull and push its git repository. On a conflict, call again with resolve 'ours' or 'theirs'; audit entries from both sides are always kept.")
def sync_room(resolve: str = "") -> CallToolResult:
    return _out(_room().apply("sync_room", {"resolve": resolve}))


@server.tool(description="Full-text search across the room's items, source document sections and findings (SQLite index, rebuilt from room.json when it changes). kinds: item, section, finding.",
             meta={"ui": {"visibility": ["model", "app"]}})
def search_room(query: str, kinds: list[str] | None = None, limit: int = 20) -> CallToolResult:
    return _out(_room().apply("search_room", {"query": query, "kinds": kinds or [], "limit": limit}))


@server.tool(description="Read the room's git history (commits, authors, whether signed). Read-only.", meta={"ui": {"visibility": ["model", "app"]}})
def room_history(limit: int = 30) -> CallToolResult:
    return _out(_room().apply("room_history", {"limit": limit}))


@_app_tool("update_roles", "Replace the room's approved people and roles (roles.json): each person has id, name, logins and roles "
          "(viewer, reviewer, approver, release_authority, technical_lead). Approver only; nobody changes their own entry.")
def update_roles(people: list[dict], rationale: str = "") -> CallToolResult:
    return _out(_room().apply("update_roles", {"people": people, "rationale": rationale}))


@_app_tool("delete_room", "Move the active project room to the trash folder (it can be restored from there). Needs the approver role. confirm_name is the project's name, which the screen sends with the click, so a screen showing another room cannot delete this one.")
def delete_room(confirm_name: str) -> CallToolResult:
    rm = _room(); r = rm.r
    if not R.has(r, "approver"):
        return _out(rm.result(False, "Only an approver can delete a project."))
    if confirm_name.strip() != r["room"]["name"]:
        return _out(rm.result(False, "This screen shows a different project than the active one. Reopen the project room and try again."))
    pinned = os.environ.get("SCD_ROOM")
    if pinned and pathlib.Path(pinned).resolve() == rm.folder.resolve():
        return _out(rm.result(False, "This project is pinned by the SCD_ROOM setting, so it can't be deleted here. Remove the setting first."))
    trash = _rooms_dir() / ".trash"; trash.mkdir(parents=True, exist_ok=True)
    import datetime, shutil
    dest = trash / f"{r['room']['id']}-{datetime.datetime.now():%Y%m%d%H%M%S}"
    shutil.move(str(rm.folder), str(dest))
    (_rooms_dir() / ".active").unlink(missing_ok=True)
    others = [p for p in _portfolio() if pathlib.Path(p["folder"]).resolve() != dest.resolve()]
    if others:
        (_rooms_dir() / ".active").write_text(others[0]["folder"], encoding="utf-8", newline="\n")
    nxt = Room(pathlib.Path(others[0]["folder"])) if others else _room()
    return _out({"ok": True, "message": f"Moved {r['room']['name']} to the trash folder ({dest}). It can be restored from there.", "room": nxt.snapshot()})


@_app_tool("withdraw_source", "Withdraw a source document, with rationale. Items that relied only on it become impacted.")
def withdraw_source(source_id: str, rationale: str = "") -> CallToolResult:
    return _out(_room().apply("withdraw_source", {"source_id": source_id, "rationale": rationale}))


@_app_tool("start_plan", "Explicit Start: approve the plan version and begin the run. full_auto also reopens failed tasks of a stopped run, approves evidence still proposed, approves every input package and accepts outputs that pass validation; step keeps each approval manual.")
def start_plan(mode: str = "full_auto") -> CallToolResult:
    return _out(_room().apply("start_plan", {"mode": mode}))


@_app_tool("request_plan_change", "Ask the planning agent for a changed plan version.")
def request_plan_change(text: str) -> CallToolResult:
    return _out(_room().apply("request_plan_change", {"text": text}))


@_app_tool("regenerate_report", "Regenerate the handoff report from the room's current approved state.")
def regenerate_report() -> CallToolResult:
    return _out(_room().apply("regenerate_report", {}))


@_app_tool("approve_plan", "Approve the current execution plan version.")
def approve_plan() -> CallToolResult:
    return _out(_room().apply("approve_plan", {}))


@_app_tool("approve_input_package", "Approve a task's input package.")
def approve_input_package(task_id: str) -> CallToolResult:
    return _out(_room().apply("approve_input_package", {"task_id": task_id}))


@_app_tool("run_task", "Start a ready task; the assistant then executes it and calls submit_task_output.")
def run_task(task_id: str) -> CallToolResult:
    return _out(_room().apply("run_task", {"task_id": task_id}))


@_app_tool("review_output", "Approve or reject a task output.")
def review_output(task_id: str, decision: str, rationale: str = "") -> CallToolResult:
    return _out(_room().apply("review_output", {"task_id": task_id, "decision": decision, "rationale": rationale}))


@_app_tool("retry_task", "Reopen a failed task for rework.")
def retry_task(task_id: str) -> CallToolResult:
    return _out(_room().apply("retry_task", {"task_id": task_id}))


@_app_tool("open_rework", "Open a rework on a copy of the approved baseline: the named tasks and everything downstream are redone; the approved baseline stays untouched until the rework is accepted.")
def open_rework(reason: str, task_ids: list[str]) -> CallToolResult:
    return _out(_room().apply("open_rework", {"reason": reason, "task_ids": task_ids}))


@_app_tool("close_rework", "Accept (then re-approve the baseline) or discard (restore the baseline copy) the open rework, with rationale.")
def close_rework(decision: str, rationale: str = "") -> CallToolResult:
    return _out(_room().apply("close_rework", {"decision": decision, "rationale": rationale}))


@_app_tool("approve_baseline", "Approve the complete requirement baseline.")
def approve_baseline() -> CallToolResult:
    return _out(_room().apply("approve_baseline", {}))


@_app_tool("release_bundle", "Release the validated handoff bundle to the cartridge generator.")
def release_bundle() -> CallToolResult:
    return _out(_room().apply("release_bundle", {}))


@_app_tool("validate_view", "Check a view spec against the view schema.")
def validate_view(spec: dict) -> CallToolResult:
    return _out(_room().apply("validate_view", {"spec": spec}))


@_app_tool("save_view", "Save a valid view spec to the room.")
def save_view(spec: dict) -> CallToolResult:
    return _out(_room().apply("save_view", {"spec": spec}))


def main() -> None:
    from . import coexist
    aside, why = coexist.should_step_aside()
    if os.environ.get("SCD_LAUNCHER"):  # the Claude plugin's copy: always say which way it decided, in Claude's server log
        print(f"scd-studio {__version__} (plugin): {'stepping aside' if aside else 'running'}: {why}.", file=sys.stderr)
    if aside:
        # The Claude Desktop extension serves this session: run with no tools, so the app shows one copy of
        # each tool and one rooms folder. SCD_PLUGIN_SERVER=on runs this copy anyway.
        print("scd-studio (plugin): set SCD_PLUGIN_SERVER=on to run this copy.", file=sys.stderr)
        MCPServer(name="scd-studio", version=__version__,
                  instructions=f"Inactive: {why}. Use the SCD Developer Assistant extension's tools.").run("stdio")
        return
    server.run("stdio")


if __name__ == "__main__":
    main()
