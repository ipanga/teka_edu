/**
 * `npm run db:curriculum` - import (or idempotently re-verify) the accepted curriculum
 * projection as the migrator role, after `npm run db:migrate`. Prints identifiers and
 * counts only (no URL, secret or row value).
 */
import { importCurriculum } from "./import-lib";

async function main(): Promise<void> {
  const url = process.env.DATABASE_MIGRATOR_URL;
  if (!url) throw new Error("DATABASE_MIGRATOR_URL is required");
  const r = await importCurriculum(url);
  const c = r.counts;
  console.info(
    `[curriculum] ${r.status} ${r.revisionId}: ${c.targets_ps} PS targets, ${c.targets_gs} GS targets, ${c.bridges_gs} GS bridges, ` +
      `${c.calendar_days} days (${c.eligible_days} eligible), ${c.lesson_slots} planning slots, ${c.lesson_slot_tags} tags, ` +
      `${c.prerequisite_edges}+${c.prerequisite_entry_texts} prerequisites, ${c.shared_rules} shared rules; ` +
      `manifest ${r.manifestSha256.slice(0, 12)}, projection ${r.projectionSha256.slice(0, 12)}; 0 lessons`,
  );
}

main().catch((e: unknown) => {
  console.error(`[curriculum] failed: ${e instanceof Error ? e.message : "unknown error"}`);
  process.exit(1);
});
