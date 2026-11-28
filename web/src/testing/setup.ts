// The embeds build.py puts in every page: the ontology, the spec schema, the sample workspace and the seed room.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
// paths from web/ (Vitest runs there; jsdom gives import.meta.url a non-file scheme)
const read = (p: string) => JSON.parse(readFileSync(resolve(process.cwd(), p.replace("../../../", "../")), "utf8"));
const g = globalThis as any;
g.__ONTOLOGY__ = read("../../../plugin/server/scd_studio/ontology/scd-ontology.json");
g.__SPEC_SCHEMA__ = read("../../../plugin/server/scd_studio/schemas/studio-model-spec.v2.schema.json");
g.__SAMPLE_WS__ = read("../../../data/sample-workspace-inventory.json");
g.__SEED__ = read("../../../data/room-northstar.json");
g.__SCREEN__ = "room";
g.__PAGE_SCREENS__ = null;  // the full bundle: every screen
