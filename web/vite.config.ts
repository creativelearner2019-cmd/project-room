// One self-contained HTML page (script and styles inlined) for every MCP App screen and the static dashboard.
// build.py copies it per screen and adds the screen name, the seed room and the ontology embeds.
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  root: __dirname,
  base: "./",
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  build: { outDir: "build/app", emptyOutDir: true, target: "es2021", reportCompressedSize: false, chunkSizeWarningLimit: 4096 },
});
