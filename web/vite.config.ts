// One self-contained HTML page (script and styles inlined) per bundle; build.py copies each bundle to the
// screens that use it and adds the screen name, the seed room and the ontology embeds.
//
// Each screen page carries only the diagram library it draws (SCD_BUNDLE):
//   core   Projects, Project room, Handoff, OSM design           no diagram library
//   graph  + Graph, Network & resources                          Cytoscape.js
//   flow   + Review, Service fulfillment, Plan                   React Flow + dagre
//   full   every screen: Explore and the static dashboard       both
// On a page without a screen, its tab asks the host to open that screen (main.ts).
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { fileURLToPath } from "node:url";

const CORE = ["home", "room", "handoff", "osm"];
export const BUNDLES: Record<string, { screens: string[] | null; graph: boolean; flow: boolean }> = {
  core: { screens: CORE, graph: false, flow: false },
  graph: { screens: [...CORE, "graph", "nrm"], graph: true, flow: false },
  flow: { screens: [...CORE, "review", "sf", "plan"], graph: false, flow: true },
  full: { screens: null, graph: true, flow: true },
};
const name = process.env.SCD_BUNDLE || "full";
const bundle = BUNDLES[name];
if (!bundle) throw new Error(`Unknown SCD_BUNDLE ${name}: use ${Object.keys(BUNDLES).join(", ")}`);

const NONE = fileURLToPath(new URL("./src/diagram-none.ts", import.meta.url));
/** Replaces graph-diagram.ts and/or flow-diagram.ts with the stand-in, so their libraries stay out of the page. */
function withoutDiagrams(): Plugin {
  const drop = [!bundle.graph && "./graph-diagram", !bundle.flow && "./flow-diagram"].filter(Boolean) as string[];
  return { name: "scd-without-diagrams", enforce: "pre", resolveId(id) { return drop.includes(id) ? NONE : null; } };
}

export default defineConfig({
  base: "./",
  plugins: [withoutDiagrams(), viteSingleFile({ removeViteModuleLoader: true })],
  define: { __PAGE_SCREENS__: JSON.stringify(bundle.screens) },
  // React Flow runs on Preact through preact/compat
  resolve: { alias: { react: "preact/compat", "react-dom/test-utils": "preact/test-utils", "react-dom": "preact/compat", "react/jsx-runtime": "preact/jsx-runtime", "react-compiler-runtime": "preact/compat/compiler-runtime" } },
  build: { outDir: `build/${name}`, emptyOutDir: true, target: "es2021", reportCompressedSize: false, chunkSizeWarningLimit: 4096 },
});
