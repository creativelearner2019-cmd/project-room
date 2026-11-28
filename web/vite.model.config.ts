// web/build/model.js: the framework-free model as a plain script exposing `Model`, for tests/test_parity.py (run under node).
import { defineConfig } from "vite";

export default defineConfig({
  root: __dirname,
  build: {
    outDir: "build", emptyOutDir: false, target: "es2021", minify: false, reportCompressedSize: false,
    lib: { entry: "src/model-entry.ts", formats: ["iife"], name: "Model", fileName: () => "model.js" },
  },
});
