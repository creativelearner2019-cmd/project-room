// Unit tests for the framework-free rules (src/rules.ts), which mirror the server's rules.py.
import { describe, expect, it } from "vitest";
import { Rules, UPLOAD } from "./rules";
import { seed } from "./testing/rooms";

describe("Rules", () => {
  it("derives the room status", () => {
    const r = seed();
    expect(Rules.roomStatus(r)).toBe("needs_review");
    r.findings.forEach(f => (f.status = "resolved"));
    expect(Rules.roomStatus(r)).toBe("confirm_interpretation");
    r.interpretations.forEach(i => (i.status = "confirmed"));
    expect(Rules.roomStatus(r)).toBe("awaiting_approval");
  });
  it("explains what blocks the plan, the baseline and the release", () => {
    const r = seed();
    expect(Rules.planGate(r).join(" ")).toMatch(/2 plan-blocking findings are open \(FD-2, FD-3\)\..*Not every interpretation is confirmed\./);
    expect(Rules.baselineGate(r)).toContain("Execution plan not approved.");
    expect(Rules.releaseGate(r)[0]).toBe("Baseline is not approved.");
  });
  it("lets the baseline approver release unless the room asks for separation of duties", () => {
    const r = seed(); r.baseline = { ...r.baseline, status: "approved", approvedBy: r.user.name } as any; r.handoff.validation = "passed";
    expect(Rules.releaseGate(r)).toEqual([]);
    (r as any).policy = { separateRelease: true };
    expect(Rules.releaseGate(r)).toEqual(["You need the release-authority role.", "Separation of duties: the baseline approver cannot release."]);
  });
  it("gives each task a state with a reason", () => {
    const r = seed();
    expect(Rules.taskState(r, r.plan.tasks[0])).toEqual({ state: "waiting_plan", why: "The plan version is not approved yet." });
    r.plan.status = "approved";
    expect(Rules.taskState(r, r.plan.tasks[0]).state).toBe("blocked");
    expect(Rules.taskState(r, r.plan.tasks[1]).why).toBe("Waiting for T1 to finish and be approved.");
  });
  it("traces impact up and down the graph", () => {
    const r = seed(); const ps = r.nodes.find(n => n.type === "product_spec")!;
    expect(Rules.downstream(r, ps.id).length).toBeGreaterThan(0);
    for (const d of Rules.downstream(r, ps.id)) expect(Rules.upstream(r, d)).toContain(ps.id);
  });
  it("checks view specs against the view schema, in the rules' own words", () => {
    expect(Rules.validateView({ type: "table", title: "Conflicts", filter: { statuses: ["conflict"] } })).toEqual([]);
    expect(Rules.validateView({ type: "html", title: "x", html: "<script>" })).toEqual(['Field "html" is not allowed in a view spec.', "type must be one of table, chart, graph, matrix, flow, compare."]);
    expect(Rules.validateView([])).toEqual(["The view must be a JSON object."]);
    expect(Rules.validateView({ type: "compare", title: "t" })).toEqual(['compare needs {"kind": "spec" or "source", "a": ..., "b": ...}: spec versions like "v1" or "draft", or source ids.']);
  });
  it("screens uploads like the server does", () => {
    expect(UPLOAD.check("old.doc", 10)).toBe("Older format: save it as .docx first.");
    expect(UPLOAD.check("macro.docm", 10)).toBe("Can carry macros or code: not accepted.");
    expect(UPLOAD.check("big.pdf", 30 * 1024 * 1024)).toMatch(/20 MB/);
    expect(UPLOAD.check("ok.pdf", 10)).toBeNull();
    expect(UPLOAD.sniff(".pdf", new TextEncoder().encode("hello"))).toMatch(/PDF/);
  });
});
