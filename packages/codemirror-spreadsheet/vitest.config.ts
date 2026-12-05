import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Test against the grammar package's source so no build is needed first
// (only `pnpm --filter lezer-spreadsheet grammar`, which `pretest` runs).
export default defineConfig({
  resolve: {
    alias: {
      "lezer-spreadsheet": fileURLToPath(new URL("../lezer-spreadsheet/src/index.ts", import.meta.url)),
    },
  },
});
