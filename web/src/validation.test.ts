// Ajv validation (src/validation.ts) against the screens' original built-in validators, kept only for this cross-check.
import { describe, expect, it } from "vitest";
import { Model } from "./model";
import { specErrors, viewErrors } from "./validation";
import { schemaErrors } from "./testing/builtin-schema";
import { builtinView } from "./testing/builtin-view";
import VIEW_SCHEMA from "../../plugin/server/scd_studio/schemas/view.schema.json";
import { pilot, seed } from "./testing/rooms";

const SPEC_SCHEMA = (globalThis as any).__SPEC_SCHEMA__;

// a small seeded random generator, so every run breaks the specs the same way
function rng(seed: number) { return () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }; }
function paths(x: any, p: (string | number)[] = [], out: (string | number)[][] = []) {
  out.push(p);
  if (Array.isArray(x)) x.forEach((v, i) => paths(v, [...p, i], out)); else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) paths(v, [...p, k], out);
  return out;
}
function mutate(spec: any, rnd: () => number) {
  const s = JSON.parse(JSON.stringify(spec)); const ps = paths(s);
  for (let n = 1 + Math.floor(rnd() * 4); n > 0; n--) {
    const p = ps[Math.floor(rnd() * ps.length)]; if (!p.length) continue;
    let parent: any = s; for (const q of p.slice(0, -1)) { parent = parent?.[q]; }
    if (parent == null || typeof parent !== "object") continue;
    const k = p[p.length - 1] as any; const cur = parent[k]; if (cur === undefined) continue;
    const op = Math.floor(rnd() * 8);
    if (op === 0) parent[k] = Array.isArray(cur) ? { x: cur } : [cur];
    else if (op === 1 && typeof cur === "string") parent[k] = "";
    else if (op === 2 && !Array.isArray(parent)) delete parent[k];
    else if (op === 3 && Array.isArray(cur) && cur.length) cur.push(JSON.parse(JSON.stringify(cur[0])));
    else if (op === 4 && cur && typeof cur === "object" && !Array.isArray(cur)) cur.zz_extra = 1;
    else if (op === 5) parent[k] = null;
    else if (op === 6) parent[k] = rnd() < 0.3 ? true : 7;
    else if (op === 7 && typeof cur === "string") parent[k] = "has space " + cur;
  }
  return s;
}

describe("Ajv validation", () => {
  it("reports spec.json problems exactly as the built-in validator did", () => {
    const rnd = rng(20261128); let n = 0, bad = 0, skipped = 0;
    for (const room of [seed(), pilot()]) {
      const base = Model.buildSpec(room).spec;
      for (const s of [base, ...Array.from({ length: 150 }, () => mutate(base, rnd)), 5, "x", null, [], {}]) {
        let want: string[];
        try { want = schemaErrors(s, SPEC_SCHEMA); } catch { skipped++; continue; }  // the built-in one crashed on this input
        expect(specErrors(s, SPEC_SCHEMA)).toEqual(want); n++; if (want.length) bad++;
      }
    }
    expect(bad).toBeGreaterThan(100);
    console.log(`spec.json: Ajv and the built-in validator agree on ${n} specs (${bad} invalid, ${skipped} crashed the built-in one)`);
  });
  it("reports view-spec problems exactly as the hand-written rules did", () => {
    const REQ = ["requirement", "decision", "assumption"]; const MODEL = Object.keys(Model.CLASSES).filter(c => !REQ.includes(c));
    const views: any[] = [
      { type: "table", title: "Conflicts", filter: { statuses: ["conflict", "incomplete"] } }, { type: "flow", title: "F", pattern: "FP1" },
      { type: "html", title: "Custom page", html: "<script>alert(1)</script>" }, { type: "table", title: "" }, { type: "table", title: "x".repeat(81) },
      { type: "table" }, { title: "no type" }, {}, [], "table", null, 7, { type: "table", title: "t", filter: "all" },
      { type: "table", title: "t", filter: { types: ["cfs", "nope", "gap"], statuses: ["weird"], extra: 1 } },
      { type: "compare", title: "t" }, { type: "compare", title: "t", compare: { kind: "other", a: 1, b: "x" } },
      { type: "table", title: "t", compare: { kind: "spec", a: "v1", b: "v2" }, pattern: "x" }, { type: "chart", title: "t", groupBy: "owner", columns: "type" },
      { type: "nope", title: 5, html: 1, compare: { kind: "spec", a: "v1", b: "v2" }, pattern: "x", filter: { types: ["zz", "zz"] } },
    ];
    for (const v of views) expect(viewErrors(v, VIEW_SCHEMA)).toEqual(builtinView.validateView(v, REQ, MODEL));
  });
});
