/**
 * `npm run test:integration` (Phase 3B.3): runs Vitest's integration project with its
 * output PIPED (never inherited), buffered, redacted with the run's private secret
 * registry and only then printed; afterwards the files of test-results/ written by this
 * run are scanned (a hit is overwritten, reported by path and fails the run); the registry is deleted in `finally`.
 * Same mechanism as the E2E runner (scripts/e2e/redaction.ts). Extra arguments are passed
 * to Vitest (e.g. a test file).
 *
 * TEKA_PRIVACY_SENTINEL_RUN=1 (set ONLY by scripts/test/integration-privacy-gate.ts) runs
 * the deliberate-failure sentinel specs (tests/privacy-sentinel/) instead of the
 * integration project, through this same runner.
 */
import path from "node:path";
import { createRegistry, deleteRegistry, emitRedacted, loadRegistry, noColorEnv, runCaptured, scanTree } from "../e2e/redaction";

async function main(): Promise<number> {
  const root = path.resolve(import.meta.dirname, "../..");
  const startedAt = Date.now() - 1000;
  const registry = createRegistry(root, "integration");
  const selection = process.env.TEKA_PRIVACY_SENTINEL_RUN === "1" ? ["--config", "tests/privacy-sentinel/vitest.config.ts"] : ["--project", "integration"];
  try {
    // The explicitly installed runner of tools/test-runner (its own lockfile); no `npx` fallback that could fetch an
    // unpinned vitest from the registry.
    const vitest = path.join(root, "tools/test-runner/node_modules/.bin/vitest");
    const child = await runCaptured(vitest, ["run", ...selection, ...process.argv.slice(2)], {
      cwd: root,
      env: noColorEnv({ ...process.env, TEKA_SECRET_REGISTRY: registry.file }),
    });
    const values = loadRegistry(registry.file);
    emitRedacted(child, values);
    // Only files written by THIS run are scanned (see scanTree's `since`).
    const hits = scanTree(path.join(root, "test-results"), values, { skip: (p) => p === registry.dir, since: startedAt });
    for (const h of hits) process.stderr.write(`[integration] registered secret found and overwritten: ${h.kind} ${h.path}\n`);
    process.stdout.write(`[integration] output redaction: ${values.length} registered value(s); artifact scan: ${hits.length} hit(s)\n`);
    if (hits.length > 0) return 1;
    return child.status;
  } finally {
    deleteRegistry(registry);
  }
}

main()
  .then((code) => process.exit(code))
  .catch((e: unknown) => {
    console.error(`[integration] failed: ${e instanceof Error ? e.message : "unknown error"}`);
    process.exit(1);
  });
