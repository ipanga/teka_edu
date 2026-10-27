/**
 * Optional FIXTURE REVIEW database of the isolated Phase 3C stack (Root Q4): the strictly
 * disposable database teka_e2e_fixture_review behind the fixture app on 127.0.0.1:3003
 * (compose.phase3c.yaml, profile "fixture"). Never teka_dev: the canonical database keeps
 * zero lessons. Run in the C tools container:
 *
 *   npx tsx tests/fixtures/learning/review-db.ts prepare [YYYY-MM-DD]
 *       create (if absent) + migrate + import the accepted curriculum + seed the six
 *       fictional lessons (once) + fixed learning date (default 2026-10-22)
 *   npx tsx tests/fixtures/learning/review-db.ts migrate
 *       forward reviewed migrations + curriculum verification on the EXISTING database only
 *       (no create, no seed, no clock change: existing review data is kept as it is)
 *   npx tsx tests/fixtures/learning/review-db.ts backdate <childId> [openedAt]
 *       privileged historical arrangement of a fictional child's open enrollment
 *       (default 2026-10-19T08:00:00+01:00), see seed.ts
 *   npx tsx tests/fixtures/learning/review-db.ts drop
 *
 * Prints counts and states only (no URL, no credential, no private value).
 */
import { assertDisposableDatabaseName, assertLocalAdminUrl } from "@/server/config/local-guards";
import { importCurriculum } from "../../../scripts/curriculum/import-lib";
import { runMigrations } from "../../../scripts/db/migrate-lib";
import { dropDisposableDatabase, ensureDatabase, ensureRoles, MIGRATOR_ROLE, readRolePasswords, roleUrl } from "../../../scripts/db/roles";
import { backdateOpenEnrollment, disposableFixtureClient, FIXTURE_PACKAGE_ID, seedFictionalLessons, setLearningClock } from "./seed";

export const REVIEW_DB = "teka_e2e_fixture_review";

function fixtureUrl(adminUrl: string): string {
  const u = new URL(adminUrl);
  u.pathname = `/${REVIEW_DB}`;
  return u.toString();
}

async function main(argv: string[]): Promise<number> {
  assertDisposableDatabaseName(REVIEW_DB);
  const adminUrl = process.env.DATABASE_ADMIN_URL ?? "";
  assertLocalAdminUrl(adminUrl);
  const [cmd, a, b] = argv;
  if (cmd === "prepare") {
    const day = a ?? "2026-10-22";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("date must be YYYY-MM-DD");
    const passwords = readRolePasswords();
    await ensureRoles(adminUrl, passwords);
    const { created } = await ensureDatabase(adminUrl, REVIEW_DB);
    const migratorUrl = roleUrl(adminUrl, MIGRATOR_ROLE, passwords.migrator, REVIEW_DB);
    const m = await runMigrations(migratorUrl);
    const i = await importCurriculum(migratorUrl);
    const c = await disposableFixtureClient(fixtureUrl(adminUrl));
    let seeded: boolean;
    try {
      seeded = ((await c.query<{ n: number }>("select count(*)::int as n from package_revision where package_id = $1", [FIXTURE_PACKAGE_ID])).rows[0]?.n ?? 0) > 0;
    } finally {
      await c.end();
    }
    const s = seeded ? null : await seedFictionalLessons(fixtureUrl(adminUrl));
    await setLearningClock(fixtureUrl(adminUrl), day);
    console.info(JSON.stringify({ database: REVIEW_DB, created, migrations: m, curriculum: i.status, seededRevision: s?.revisionNo ?? "already seeded", fixedToday: day }));
    return 0;
  }
  if (cmd === "migrate") {
    // Forward reviewed migrations only on the EXISTING review database (never created here),
    // then the curriculum verification (idempotent). No seed, no clock change, no other write.
    const passwords = readRolePasswords();
    const migratorUrl = roleUrl(adminUrl, MIGRATOR_ROLE, passwords.migrator, REVIEW_DB);
    const m = await runMigrations(migratorUrl);
    const i = await importCurriculum(migratorUrl);
    console.info(JSON.stringify({ database: REVIEW_DB, migrations: m, curriculum: i.status }));
    return 0;
  }
  if (cmd === "backdate") {
    if (!a || !/^[0-9a-f-]{36}$/.test(a)) throw new Error("usage: backdate <childId> [openedAt]");
    await backdateOpenEnrollment(fixtureUrl(adminUrl), a, b ?? "2026-10-19T08:00:00+01:00");
    console.info(JSON.stringify({ database: REVIEW_DB, backdated: 1 }));
    return 0;
  }
  if (cmd === "drop") {
    await dropDisposableDatabase(adminUrl, REVIEW_DB);
    console.info(JSON.stringify({ database: REVIEW_DB, dropped: true }));
    return 0;
  }
  console.error("usage: review-db.ts prepare [YYYY-MM-DD] | migrate | backdate <childId> [openedAt] | drop");
  return 2;
}

main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((e: unknown) => {
    // Own guard messages only (a driver error could quote row values).
    const name = e instanceof Error ? e.name : "unknown error";
    const own = e instanceof Error && ["FixtureGuardError", "LocalGuardError", "CurriculumImportError"].includes(e.name);
    console.error(`[fixture-review] failed: ${own ? e.message : name}`);
    process.exit(1);
  });
