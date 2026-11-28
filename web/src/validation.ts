// JSON Schema validation in the browser with Ajv (validators precompiled by tools/gen_contracts.py, so no eval).
// Mirrors plugin/server/scd_studio/validation.py: the same wording and order as the original built-in validator
// for spec.json, and the view schema's own sentences (x-message, x-required, x-order) for view specs.
// x-uniqueKey (no duplicate names in a studioModel section) is checked by a small walk over the same schema.
// Framework-free: model.ts and rules.ts use it, and so does the parity check under node.
import { validateSpec, validateView } from "./generated/validators.js";
import type { AjvError } from "./generated/validators.js";

type Seg = string | number;
const KINDS: Record<string, (v: any) => boolean> = {
  object: v => v !== null && typeof v === "object" && !Array.isArray(v), array: Array.isArray, string: v => typeof v === "string",
  integer: v => Number.isInteger(v), boolean: v => typeof v === "boolean", number: v => typeof v === "number", null: v => v === null,
};
const pstr = (path: Seg[]) => "$" + path.map(p => (typeof p === "number" ? `[${p}]` : `.${p}`)).join("");

/** instancePath "/a/0/b" → ["a", 0, "b"], with numbers only where the instance holds an array. */
function segs(inst: any, pointer: string): Seg[] {
  if (!pointer) return [];
  const out: Seg[] = []; let cur = inst;
  for (const raw of pointer.slice(1).split("/")) {
    const k = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    if (Array.isArray(cur)) { out.push(+k); cur = cur[+k]; } else { out.push(k); cur = cur?.[k]; }
  }
  return out;
}
function at(inst: any, path: Seg[]) { let cur = inst; for (const p of path) cur = cur?.[p as any]; return cur; }
/** The schema object a schemaPath ("#/properties/x/enum") points into, minus its last segment (the keyword). */
function parentSchema(root: any, schemaPath: string): any {
  const parts = schemaPath.replace(/^[^#]*#/, "").split("/").filter(Boolean).slice(0, -1);
  let cur = root; for (const raw of parts) cur = cur?.[raw.replace(/~1/g, "/").replace(/~0/g, "~")];
  return cur;
}
function order(inst: any, path: Seg[]): [number, number][] {
  const key: [number, number][] = []; let cur = inst;
  for (const p of path) {
    if (cur && typeof cur === "object" && !Array.isArray(cur)) { const i = Object.keys(cur).indexOf(p as string); key.push([2, i < 0 ? 1e6 : i]); cur = cur[p as string]; }
    else if (Array.isArray(cur)) { key.push([2, p as number]); cur = cur[p as number]; }
    else { key.push([2, 0]); cur = undefined; }
  }
  return key;
}
function cmpKeys(a: [number, number][], b: [number, number][]) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) { const d = a[i][0] - b[i][0] || a[i][1] - b[i][1]; if (d) return d; }
  return a.length - b.length;
}

// ---------------------------------------------------------------- spec.json
interface Found { path: Seg[]; rank: [number, number]; msg: string }
function resolve(s: any, root: any) { while (s && "$ref" in s) s = root.$defs[s.$ref.split("/").pop()]; return s; }
function uniqueWalk(s: any, root: any, inst: any, path: Seg[], out: Found[]) {
  s = resolve(s, root);
  if (s.type) { const ts = Array.isArray(s.type) ? s.type : [s.type]; if (!ts.some((t: string) => KINDS[t](inst))) return; }
  if (KINDS.object(inst)) for (const [k, v] of Object.entries(inst)) if (s.properties && k in s.properties) uniqueWalk(s.properties[k], root, v, [...path, k], out);
  if (Array.isArray(inst)) {
    if (s.items) inst.forEach((x, i) => uniqueWalk(s.items, root, x, [...path, i], out));
    const key: string[] | undefined = s["x-uniqueKey"];
    if (key) {
      const seen = new Set<string>();
      inst.forEach((x, i) => {
        const k = KINDS.object(x) ? key.map(p => x[p]) : [x]; const h = JSON.stringify(k);
        if (seen.has(h)) out.push({ path, rank: [3, i], msg: `${pstr([...path, i])}: duplicate ${key.join("/")} ${k.join("/")}` });
        seen.add(h);
      });
    }
  }
}

export function specErrors(spec: any, root: any): string[] {
  validateSpec(spec);
  const found: Found[] = []; const typedBad: Seg[][] = [];
  for (const e of (validateSpec.errors || []) as AjvError[]) {
    const path = segs(spec, e.instancePath); const s = parentSchema(root, e.schemaPath); const P = pstr(path);
    switch (e.keyword) {
      case "type": { const t = s?.type ?? e.params.type; const ts = Array.isArray(t) ? t : String(t).split(","); typedBad.push(path); found.push({ path, rank: [0, 0], msg: `${P}: expected ${ts.join(" or ")}` }); break; }
      case "const": found.push({ path, rank: [0, 1], msg: `${P}: must be '${e.params.allowedValue}'` }); break;
      case "enum": found.push({ path, rank: [0, 2], msg: `${P}: must be one of ${e.params.allowedValues.map(String).join(", ")}` }); break;
      case "minLength": found.push({ path, rank: [0, 3], msg: `${P}: must not be empty` }); break;
      case "pattern": found.push({ path, rank: [0, 4], msg: `${P}: '${at(spec, path)}' does not match ${e.params.pattern}` }); break;
      case "required": { const req: string[] = s?.required || [e.params.missingProperty]; const i = req.indexOf(e.params.missingProperty); found.push({ path, rank: [1, i], msg: `${P}: missing required field ${e.params.missingProperty}` }); break; }
      case "additionalProperties": { const k = e.params.additionalProperty; found.push({ path, rank: [2, Object.keys(at(spec, path)).indexOf(k)], msg: `${P}: field ${k} is not allowed` }); break; }
      case "minItems": { const n = e.params.limit; found.push({ path, rank: [1, 0], msg: `${P}: needs at least ${n} entr${n === 1 ? "y" : "ies"}` }); break; }
    }
  }
  uniqueWalk(root, root, spec, [], found);
  const under = (p: Seg[], b: Seg[]) => b.length <= p.length && b.every((x, i) => x === p[i]);
  // the original stops at a value of the wrong type: nothing below it is reported
  const keep = found.filter(f => !typedBad.some(b => under(f.path, b) && !(f.path.length === b.length && f.rank[0] === 0 && f.rank[1] === 0)));
  keep.sort((a, b) => cmpKeys([...order(spec, a.path), a.rank], [...order(spec, b.path), b.rank]));
  const seen = new Set<string>(); const out: string[] = [];
  for (const f of keep) { const k = JSON.stringify([f.path.map(String), f.rank]); if (!seen.has(k)) { seen.add(k); out.push(f.msg); } }
  return out;
}

// ---------------------------------------------------------------- view spec
export function viewErrors(v: any, root: any): string[] {
  if (!KINDS.object(v)) return [root["x-message"]];
  validateView(v);
  const msgs: { order: number; path: Seg[]; msg: string }[] = [];
  for (const e of (validateView.errors || []) as AjvError[]) {
    if (e.keyword === "if") continue;  // reported through the then/else branch that failed
    const path = segs(v, e.instancePath); const s = parentSchema(root, e.schemaPath);
    if (e.keyword === "required") {
      const k = e.params.missingProperty; const m = s?.["x-required"]?.[k];
      if (m) msgs.push({ order: ({ type: 2, title: 5 } as Record<string, number>)[k] ?? 3, path: [...path, k], msg: m });
      continue;
    }
    const sub = e.keyword === "additionalProperties" ? s?.additionalProperties : s;
    if (!sub?.["x-message"]) continue;
    const key = e.keyword === "additionalProperties" ? e.params.additionalProperty : path[path.length - 1] ?? "";
    msgs.push({ order: sub["x-order"] ?? 99, path: e.keyword === "additionalProperties" ? [...path, key] : path,
      msg: sub["x-message"].replace("{key}", String(key)).replace("{value}", String(at(v, path))) });
  }
  msgs.sort((a, b) => a.order - b.order || cmpKeys(order(v, a.path), order(v, b.path)));
  const out: string[] = []; const seen = new Set<string>();
  for (const m of msgs) { if (seen.has(m.msg) && ![7, 8, 9].includes(m.order)) continue; seen.add(m.msg); out.push(m.msg); }
  return out;
}
