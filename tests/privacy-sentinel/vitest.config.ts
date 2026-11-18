/**
 * Vitest configuration of the INTEGRATION privacy gate only (scripts/test/integration-
 * privacy-gate.ts). Its specs fail ON PURPOSE with a random NON-SECRET sentinel; they are
 * never part of the unit or integration projects of vitest.config.ts.
 */
import path from "node:path";

// No runtime import from "vitest/config": vitest lives in tools/test-runner (see the root vitest.config.ts).
const root = path.resolve(import.meta.dirname, "../..");

export default {
  root,
  resolve: { alias: { "@": path.join(root, "src") } },
  test: {
    name: "privacy-sentinel",
    include: ["tests/privacy-sentinel/**/*.sentinel.ts"],
    environment: "node",
  },
};
