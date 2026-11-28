// The original hand-written view-spec rules, kept only as a cross-check for the Ajv validation.
export const builtinView = {
  validateView(v: any, REQ_TYPES: string[], MODEL_TYPES: string[]): string[] {
    const errs: string[] = [];
    const allowed = ["type", "title", "filter", "groupBy", "columns", "compare", "pattern"];
    if (!v || typeof v !== "object" || Array.isArray(v)) return ["The view must be a JSON object."];
    for (const k of Object.keys(v)) if (!allowed.includes(k)) errs.push(`Field "${k}" is not allowed in a view spec.`);
    if (!["table", "chart", "graph", "matrix", "flow", "compare"].includes(v.type)) errs.push("type must be one of table, chart, graph, matrix, flow, compare.");
    if (v.type === "compare") { const c = v.compare; if (!c || typeof c !== "object" || !["spec", "source"].includes(c.kind) || typeof c.a !== "string" || typeof c.b !== "string")
      errs.push('compare needs {"kind": "spec" or "source", "a": ..., "b": ...}: spec versions like "v1" or "draft", or source ids.'); }
    else if ("compare" in v) errs.push("compare is only for type compare.");
    if ("pattern" in v && (v.type !== "flow" || typeof v.pattern !== "string")) errs.push("pattern is only for type flow and must be an item id.");
    if (typeof v.title !== "string" || !v.title.trim() || v.title.length > 80) errs.push("title must be text up to 80 characters.");
    const types = [...REQ_TYPES, ...MODEL_TYPES, "gap"]; const sts = ["approved", "approved_conditions", "proposed", "inferred", "conflict", "incomplete", "impacted", "rejected", "not_applicable", "rework"];
    if (v.filter !== undefined) {
      if (typeof v.filter !== "object") errs.push("filter must be an object.");
      else {
        for (const k of Object.keys(v.filter)) if (!["types", "statuses"].includes(k)) errs.push(`filter.${k} is not allowed.`);
        (v.filter.types || []).forEach((t: string) => { if (!types.includes(t)) errs.push(`Unknown item type "${t}".`); });
        (v.filter.statuses || []).forEach((s: string) => { if (!sts.includes(s)) errs.push(`Unknown status "${s}".`); });
      }
    }
    if (v.groupBy !== undefined && !["type", "status"].includes(v.groupBy)) errs.push("groupBy must be type or status.");
    if (v.columns !== undefined && v.columns !== "status") errs.push("columns must be status.");
    return errs;
  },};
