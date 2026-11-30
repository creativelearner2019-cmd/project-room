// The requests the screens send to the assistant (ui/message) for the steps only an AI can do. The server reads
// documents into sections automatically; judgment (items, interpretation, plan, task work) is the assistant's.
import type { Room } from "./rules";

const room = (r: Room) => `project room "${r.room.name}"`;

/** Documents whose sections are read but that no item cites yet, and documents with no readable text. */
export function extractionWork(r: Room) {
  const cited = new Set(r.nodes.flatMap(n => n.ev.map(e => e.split("#")[0])));
  const current = r.sources.filter(s => !["superseded", "withdrawn"].includes(s.status));
  return {
    unread: current.filter(s => s.status === "registered"),
    unproposed: current.filter(s => s.status !== "registered" && !cited.has(s.id)),
  };
}

export function promptReadDocuments(r: Room, ids?: string[]): string {
  const list = ids ?? extractionWork(r).unread.map(s => s.id);
  return `Documents ${list.join(", ")} in ${room(r)} have no text the server could read (scans or images). Call get_room for each file's path, `
    + `read it with vision, add its sections with add_source_sections (each with a precise loc), then follow scd-source-extraction to propose items.`;
}

export function promptProposeItems(r: Room, ids?: string[]): string {
  const w = extractionWork(r);
  const list = ids ?? w.unproposed.map(s => s.id);
  const unread = w.unread.filter(s => !ids || ids.includes(s.id)).map(s => s.id);
  return `Process documents ${list.join(", ")} in ${room(r)} end to end, without stopping to ask me; I review everything on the screens afterwards.`
    + (unread.length ? ` First, ${unread.join(", ")} had no readable text: read those files with vision and add their sections with add_source_sections.` : "")
    + ` 1) Requirements and model: follow scd-source-extraction and scd-service-modelling. extract_sections returns each document's sections with anchors;`
    + ` call propose_items with the requirements, decisions, assumptions and the Oracle SCD entities (product specification, CFS, RFS, resources,`
    + ` fulfillment functions and systems) and the links between them, every item citing its evidence as SOURCE#loc.`
    + ` 2) Gaps: follow scd-gap-analysis. Call check_model and raise each ontology gap, conflict, ambiguity, missing mandatory setting and ownership`
    + ` gap as a finding (propose_items findings) with a plain-language explanation, owner, severity, the question to ask and a suggested answer.`
    + ` 3) Interpretation: call propose_interpretation with the service flow and the decisions behind it.`
    + ` Report progress with report_progress as you go and finish_progress at the end, then tell me in two lines what is waiting for my review.`;
}

export const promptInterpretation = (r: Room) =>
  `Propose the interpretation for ${room(r)} with propose_interpretation, following scd-service-modelling: the service flow and the decisions behind it, citing evidence.`;

export const promptPlan = (r: Room) =>
  `Propose the execution plan for ${room(r)} with propose_plan, following scd-plan-generation: each task mapped to a capability in get_capability_catalog, with dependencies.`;

export const promptContinueRun = (r: Room) =>
  `Continue the plan run in ${room(r)}: call next_task, do the task with its approved inputs, submit_task_output, and repeat until next_task says nothing is left.`;
