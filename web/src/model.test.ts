// Unit tests for the framework-free design model (src/model.ts). tests/test_parity.py checks the same answers against Python.
import { describe, expect, it } from "vitest";
import { Model } from "./model";
import { pilot, seed } from "./testing/rooms";

describe("Model", () => {
  it("builds spec.json in the generator's format, deterministically", () => {
    const { spec, excluded } = Model.buildSpec(seed());
    expect(spec.schema).toBe("oracle-communications-studio-model-spec/v2");
    expect(spec["x-scd"].ontology).toBe("1.3.0");
    expect(Model.validateSpec(seed(), spec).specFingerprint).toBe("sha256:76f40ab6f1dabb9a");  // the same as the Python server
    expect(excluded.length).toBeGreaterThan(0);
    expect(Model.buildSpec(seed()).spec).toEqual(spec);
  });
  it("validates spec.json: the seed passes, the pilot fails with reasons", () => {
    expect(Model.validateSpec(seed(), Model.buildSpec(seed()).spec).passed).toBe(true);
    const rep = Model.validateSpec(pilot(), Model.buildSpec(pilot()).spec);
    expect(rep.passed).toBe(false);
    expect(rep.specFingerprint).toBe("sha256:49a59ff29da064af");
    expect(Object.keys(rep.checks)).toEqual(["schema", "crossReferences", "mandatory", "ontology", "incremental"]);
  });
  it("checks the ontology rules", () => {
    expect(Model.checkModel(seed())).toHaveLength(9);
    expect(Model.checkModel(pilot())).toHaveLength(28);
    expect(Model.checkModel(seed(), true).filter((v: any) => v.severity === "blocking")).toEqual([]);
  });
  it("a product may have no CFS and no fulfillment pattern: the ontology only warns", () => {
    const r: any = seed();
    r.nodes.push({ id: "PS-CATALOG", type: "product_spec", label: "Catalog-only PS", status: "approved", ev: [], props: { name: "CatalogOnlyPS", domain: "BusinessConnectivity" } });
    const found = Model.checkModel(r).filter((v: any) => v.item === "PS-CATALOG");
    expect(found.map((v: any) => v.shape).sort()).toEqual(["SH-PS-CFS", "SH-PS-PATTERN"]);
    expect(found.every((v: any) => v.severity === "warning")).toBe(true);
    const rep = Model.validateSpec(r, Model.buildSpec(r).spec);
    expect(rep.checks.mandatory.errors.join(" ")).not.toContain("CatalogOnlyPS");
  });
  it("resolves link wording to ontology relations", () => {
    expect(Model.resolveRelation("step 12", "fulfillment_pattern", "fulfillment_step")).toEqual(["has_step", "12"]);
    expect(Model.resolveRelation("nonsense", "cfs", "rfs")).toEqual([null, null]);
    expect(Model.resolveRelation("Realizes", "product_spec", "cfs")[0]).toBe("realizes");
  });
  it("names entities the way the generator does", () => {
    expect(["Decompose to CFS / RFS", "5G slice", ""].map(Model.pascal)).toEqual(["DecomposeToCFSRFS", "N5GSlice", ""]);
  });
  it("fingerprints input packages and detects drift", () => {
    const r = seed(); const t = r.plan.tasks[0];
    const d = Model.manifestDigest(Model.manifestInputs(r, t));
    expect(d).toMatch(/^sha256:[0-9a-f]{16}$/);
    expect(Model.manifestDigest(Model.manifestInputs(seed(), seed().plan.tasks[0]))).toBe(d);
    (t as any).manifest = { inputs: Model.manifestInputs(r, t), digest: d };
    expect(Model.manifestDrift(r, t)).toEqual([]);
    r.nodes.find(n => n.status === "approved")!.label += " (changed)";
    expect(Model.manifestDrift(r, t).some((x: string) => x.endsWith("changed"))).toBe(true);
  });
  it("compares spec versions", () => {
    const a = Model.buildSpec(seed()).spec; const b = JSON.parse(JSON.stringify(a));
    b.studioModel.domains.push({ name: "Zeta", displayName: "Zeta" });
    const d = Model.diffSpec(a, b);
    expect(d.added).toEqual([{ section: "domains", key: "Zeta" }]);
    expect(Model.diffSpec(a, a)).toMatchObject({ added: [], removed: [], changed: [] });
  });
});
