// The screens' original built-in JSON Schema validator, kept only as a cross-check for the Ajv validation
// (src/validation.test.ts). Not part of the app bundle.
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function canon(x: any): string {
  if (x === null || x === undefined) return "null";
  if (typeof x === "string") return JSON.stringify(x).replace(/[\u007f-￿]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  if (typeof x === "number" || typeof x === "boolean") return JSON.stringify(x);
  if (Array.isArray(x)) return "[" + x.map(canon).join(",") + "]";
  return "{" + Object.keys(x).filter(k => x[k] !== undefined).sort(cmp).map(k => canon(k) + ":" + canon(x[k])).join(",") + "}";
}
const eq = (a: any, b: any) => canon(a) === canon(b);
const str = (v: any) => (v === undefined ? "" : v === null ? "None" : String(v));
export function schemaErrors(inst: any, schema: any, root?: any, path = "$"): string[] {
    root = root || schema;
    if ("$ref" in schema) return schemaErrors(inst, root.$defs[schema.$ref.split("/").pop()], root, path);
    const errs: string[] = [];
    const is: Record<string, (x: any) => boolean> = { object: x => x !== null && typeof x === "object" && !Array.isArray(x), array: Array.isArray, string: x => typeof x === "string",
      integer: x => Number.isInteger(x), boolean: x => typeof x === "boolean", number: x => typeof x === "number", null: x => x === null };
    if (schema.type) { const ts = Array.isArray(schema.type) ? schema.type : [schema.type]; if (!ts.some((t: string) => is[t](inst))) return [`${path}: expected ${ts.join(" or ")}`]; }
    if ("const" in schema && !eq(inst, schema.const)) errs.push(`${path}: must be '${schema.const}'`);
    if ("enum" in schema && !schema.enum.some((x: any) => eq(x, inst))) errs.push(`${path}: must be one of ${schema.enum.map(String).join(", ")}`);
    if (typeof inst === "string") {
      if (inst.length < (schema.minLength ?? 0)) errs.push(`${path}: must not be empty`);
      if ("pattern" in schema && !new RegExp(schema.pattern).test(inst)) errs.push(`${path}: '${inst}' does not match ${schema.pattern}`);
    }
    if (is.object(inst)) {
      for (const k of schema.required || []) if (!(k in inst)) errs.push(`${path}: missing required field ${k}`);
      const props = schema.properties || {};
      for (const [k, val] of Object.entries(inst)) { if (k in props) errs.push(...schemaErrors(val, props[k], root, `${path}.${k}`)); else if (schema.additionalProperties === false) errs.push(`${path}: field ${k} is not allowed`); }
    }
    if (Array.isArray(inst)) {
      if (inst.length < (schema.minItems ?? 0)) errs.push(`${path}: needs at least ${schema.minItems} entr${schema.minItems === 1 ? "y" : "ies"}`);
      if (schema.items) inst.forEach((x, i) => errs.push(...schemaErrors(x, schema.items, root, `${path}[${i}]`)));
      const key: string[] | undefined = schema["x-uniqueKey"];
      if (key) { const seen = new Set<string>(); inst.forEach((x, i) => { const k = is.object(x) ? key.map(p => str(x[p] === undefined ? null : x[p])) : [String(x)]; const ks = k.join("\u0000");
        if (seen.has(ks)) errs.push(`${path}[${i}]: duplicate ${key.join("/")} ${k.join("/")}`); seen.add(ks); }); }
    }
    return errs;
  }
