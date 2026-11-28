// Unit tests (Vitest) for the framework-free model and rules, the Ajv validation, and the Preact components.
// End-to-end walk-throughs stay in tests/browser (Playwright).
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { react: "preact/compat", "react-dom/test-utils": "preact/test-utils", "react-dom": "preact/compat", "react/jsx-runtime": "preact/jsx-runtime", "react-compiler-runtime": "preact/compat/compiler-runtime" } },
  test: { server: { deps: { inline: [/@xyflow/, /react-compiler-runtime/, /zustand/, /use-sync-external-store/] } }, environment: "jsdom", setupFiles: ["src/testing/setup.ts"], include: ["src/**/*.test.ts"], css: false, testTimeout: 30000 },
});
