/**
 * TEKA-V2-P07D.1 (TD-32) rollback preflight CLI (read-only). Run it before any application rollback to 07-C; a non-zero
 * exit means « do not roll back ». See docs/v2-phase07d1/player/ROLLBACK.md.
 *
 *   TEKA_PREFLIGHT_DATABASE_URL=<migrator DSN> tsx scripts/v2/rollback-preflight.ts --target 07c [--accept-not-assessed-hidden]
 *
 * Exit: 0 safe · 2 refused (runs 07-C cannot read) · 3 cannot verify (0031 absent, unreadable counts) ·
 *       4 refused until the loss of the not-assessed display is acknowledged · 1 usage / connection error.
 * Output: one JSON line (counts and reasons only: no id, no household, no content). The DSN is never printed.
 */
import { decide, readCompatCounts, ROLLBACK_TARGETS, type RollbackTarget } from "./rollback-preflight-lib";

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const t = args[args.indexOf("--target") + 1];
  const known = args.every((a, i) => a === "--target" || a === "--accept-not-assessed-hidden" || args[i - 1] === "--target");
  if (!args.includes("--target") || !t || !(ROLLBACK_TARGETS as readonly string[]).includes(t) || !known) {
    console.error("usage: rollback-preflight.ts --target 07c [--accept-not-assessed-hidden]");
    return 1;
  }
  const url = process.env.TEKA_PREFLIGHT_DATABASE_URL;
  if (!url) {
    console.error("TEKA_PREFLIGHT_DATABASE_URL (migrator DSN) is required");
    return 1;
  }
  const counts = await readCompatCounts(url);
  const d = decide(t as RollbackTarget, counts, args.includes("--accept-not-assessed-hidden"));
  console.info(JSON.stringify({ target: t, ...d, counts }));
  return d.exit;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(`[rollback-preflight] failed: ${e instanceof Error ? e.message.replace(/postgres(ql)?:\/\/\S+/g, "<dsn>") : "unknown error"}`);
    process.exit(1);
  },
);
