# Client adapters (outside the portable plugin)

Agent Plugins 1.0.0 defines two component types: **skills** and **MCP servers**. Commands,
hooks and agents are client-specific. They must live in a top-level folder named exactly after
the client's reverse-domain namespace (for example `com.example.client/`), and clients ignore
namespaces they do not implement.

The 1.0.0 site does not yet publish each client's namespace, so nothing here is placed inside
`plugin/` until it is confirmed for a target client. Nothing in the core depends on this folder:
every approval gate is enforced by the scd-studio MCP server, so the plugin is safe without hooks.

## Commands → portable prompts

Clients without a command format can use these as saved prompts. Each one triggers the
`scd-project-room-workflow` skill.

| Command | Prompt |
|---|---|
| `/room-new` | Create a project room for <initiative> with scope <OSM COM, UIM…> |
| `/ingest` | Register and extract these sources: <files> |
| `/review-queue` | Open the review queue |
| `/graph` | Open the knowledge graph |
| `/readiness` | What blocks this room, and who can unblock it? |
| `/plan` | Propose the execution plan |
| `/run-task` | (started from the plan board by a person) |
| `/handoff` | Open the handoff and explain the remaining gates |

## Hooks → defence in depth

If a client supports hooks, implement these in its namespace folder:

1. Block file writes inside a room's `handoff/` folder and to `audit.jsonl` except by the
   scd-studio server.
2. Redact secrets and tokens from tool output and logs.
3. Block outbound network calls from skills' scripts except to an allowlist.
4. Before `submit_task_output`, check that the task's input package was approved
   (`get_room`).

## Adding a client

1. Confirm the client's namespace from its documentation.
2. Create `plugin/<namespace>/` with that client's hook or command files, or put settings under
   `extensions.<namespace>` in `plugin.json`.
3. Run `python3 tools/validate_plugin.py plugin` and the client's own conformance checks.
