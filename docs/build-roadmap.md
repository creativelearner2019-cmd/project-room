# SCD Developer Assistant — build roadmap

> Snapshot of the Claude Whiteboard (https://claude.ai/artifact/X4jw9bkHpUgpYpqYBqMV5B), taken 2026-11-28. The live board is the source of truth. Companion document: [build plan](build-plan.md).

## Build roadmap: skills, MCP servers and apps

**Lock spec.json first, then prove one slice end to end.**

The phases run left to right; each column builds on the one before it. Rows are the three workstreams, and the last row is the exit criterion for the phase.

| | 0 · Lock contracts (~1 week) | 1 · First slice (OSM COM, end to end) | 2 · Production-grade server | 3 · Widen content | 4 · Governed execution | 5 · Certify on Codex + Claude Code |
| --- | --- | --- | --- | --- | --- | --- |
| **Platform** (Python server) | Generator's spec.json schema; status model; room + audit schemas | register_source: PDF and Visio first; spec.json validation | Git-backed rooms; identity → roles; file safety checks | Source versions and impact | Capability catalog; input packages; runs + rework | Exports for Codex + Claude Code; TCO, dependency list |
| **Domain** (skills, SCD experts) | Collect 2–3 pilot document sets | Extraction skill on pilot documents | Gap rules v1 | Service modelling: UIM, Network Inventory | Plan generation; failure triage | Skill evals in Codex + Claude Code |
| **Experience** (TypeScript screens) | Screen specs from the wireframes | Review queue; handoff cockpit | Official MCP Apps SDK bridge | Graph, Service Fulfillment and Network screens | Plan board | Screens tested in both apps; static dashboard fallback |
| **Done when** | Generator accepts a hand-written sample | A real document becomes a Design Studio workspace, fully traced | Audit and security tests pass; two reviewers share a room | All 11 epics shown on 2–3 real projects | A rejected output blocks its dependants | Signed-off checklist for Codex and Claude Code |

Phase 1 (the first slice) is the highlighted column on the board.

## Decisions

- **First target apps:** Codex (Agent Plugins standard) and Claude Code (native plugin).
- **Does the Phase 1 / Phase 2 split in the requirement still apply?** No. Both phases are consolidated into one full set: one initiative, all 11 epics, built in this board's order.
- **Which 2–3 real project document sets can the domain team use?** PDF documents with Visio diagrams.
