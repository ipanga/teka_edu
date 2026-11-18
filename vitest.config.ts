import path from "node:path";
// No runtime import from "vitest/config": vitest is installed in tools/test-runner (its own lockfile), outside the
// application dependency graph, and `defineConfig` is only an identity helper. See docs/DECISIONS.md (2026-11-18).

const alias = { "@": path.resolve(import.meta.dirname, "src") };

export default {
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          environment: "node",
          // Phase 3D.1: no test may reach the Resend API or any non-local host.
          setupFiles: ["tests/support/network-guard.ts"],
        },
      },
      {
        resolve: { alias },
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          setupFiles: ["tests/support/network-guard.ts"],
          // Each file creates its own disposable PostgreSQL database; run files one by one
          // so connection counts and rate-limit windows stay predictable.
          fileParallelism: false,
          testTimeout: 60_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
};
