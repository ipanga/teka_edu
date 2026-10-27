/**
 * Vitest configuration of the INTEGRATION privacy gate only (scripts/test/integration-
 * privacy-gate.ts). Its specs fail ON PURPOSE with a random NON-SECRET sentinel; they are
 * never part of the unit or integration projects of vitest.config.ts.
 */
import path from "node:path";
import { defineConfig } from "vitest/config";

const root = path.resolve(import.meta.dirname, "../..");

export default defineConfig({
  root,
  resolve: { alias: { "@": path.join(root, "src") } },
  test: {
    name: "privacy-sentinel",
    include: ["tests/privacy-sentinel/**/*.sentinel.ts"],
    environment: "node",
  },
});
