/**
 * Phase 3D.3 EDITORIAL REVIEW database, PREPARED for Root's later, separately gated local review
 * runtime (authored only: nothing here has been executed). It targets ONLY the strictly
 * disposable database teka_e2e_editorial_review, never teka_dev (the canonical D database keeps
 * zero editorial content, accounts and staff) and never another stack's database. Analogous to
 * the accepted tests/fixtures/learning/review-db.ts (Phase 3C), which stays unchanged.
 *
 * The prepared database holds NO lesson, package, decision, account or staff grant: the human
 * review creates everything through the real /pedagogie routes (real registration, Mailpit
 * verification, MFA enrolment, editorial requests). Run in the D tools container:
 *
 *   npx tsx tests/fixtures/editorial/review-db.ts prepare [YYYY-MM-DD]
 *       create (if absent) + reviewed migrations + the accepted curriculum projection + fixed
 *       learning date (default 2026-09-03); then the empty-content counts
 *   npx tsx tests/fixtures/editorial/review-db.ts migrate
 *       forward reviewed migrations + curriculum verification on the EXISTING database only
 *   npx tsx tests/fixtures/editorial/review-db.ts counts
 *       read-only counts of accounts, grants and editorial / family content
 *   npx tsx tests/fixtures/editorial/review-db.ts grant <email> <pedagogical_admin|editorial_owner>
 *       LABELLED FIXTURE-ONLY ROLE GRANT for the review: an EXISTING, e-mail-verified FICTIONAL
 *       adult (a reserved ".test" address) of THIS database receives one existing editorial role,
 *       with an explicit fixture reason (the same labelled migrator-fixture insert as the E2E
 *       helpers). Never a real staff provisioning command, never Superadmin, never an owner
 *       acceptance; the adult then enrols / signs in again through the real MFA routes.
 *   npx tsx tests/fixtures/editorial/review-db.ts drop
 *
 * Prints counts and states only (no URL, credential, e-mail address, id or other private value).
 * The repository's ordinary E2E helpers and their narrower database-name rules are unchanged.
 */
import { assertDisposableDatabaseName, assertLocalAdminUrl } from "@/server/config/local-guards";
import { importCurriculum } from "../../../scripts/curriculum/import-lib";
import { runMigrations } from "../../../scripts/db/migrate-lib";
import { dropDisposableDatabase, ensureDatabase, ensureRoles, MIGRATOR_ROLE, readRolePasswords, roleUrl } from "../../../scripts/db/roles";
import { disposableFixtureClient, FixtureGuardError, setLearningClock } from "../learning/seed";

export const EDITORIAL_REVIEW_DB = "teka_e2e_editorial_review";
const ROLES = ["pedagogical_admin", "editorial_owner"] as const;
/** RFC 6761 reserved test domain only: no real person's address can be granted a role. */
const FICTIONAL_EMAIL = /^[a-z0-9._+-]+@([a-z0-9-]+\.)*test$/i;
const COUNTED = [
  "auth_user",
  "staff_role_grant",
  "household",
  "child_profile",
  "monthly_package",
  "package_revision",
  "lesson_revision",
  "owner_decision",
  "published_lesson",
  "editorial_finding",
  "editorial_publication_event",
  "learning_session",
] as const;

function reviewUrl(adminUrl: string): string {
  const u = new URL(adminUrl);
  u.pathname = `/${EDITORIAL_REVIEW_DB}`;
  return u.toString();
}

async function counts(adminUrl: string): Promise<Record<string, number>> {
  const c = await disposableFixtureClient(reviewUrl(adminUrl));
  try {
    const out: Record<string, number> = {};
    for (const t of COUNTED) out[t] = (await c.query<{ n: number }>(`select count(*)::int as n from ${t}`)).rows[0]?.n ?? -1;
    return out;
  } finally {
    await c.end();
  }
}

async function grant(adminUrl: string, email: string, role: (typeof ROLES)[number]): Promise<"granted" | "already_granted"> {
  const c = await disposableFixtureClient(reviewUrl(adminUrl));
  try {
    await c.query("begin");
    const u = await c.query<{ id: string; verified: boolean }>("select id, email_verified as verified from auth_user where lower(email) = lower($1)", [email]);
    if (u.rowCount !== 1 || u.rows[0]?.verified !== true) throw new FixtureGuardError("grant: exactly one existing, e-mail-verified fictional adult is required");
    const userId = u.rows[0].id;
    const held = await c.query("select 1 from staff_role_grant where user_id = $1 and role = $2 and revoked_at is null", [userId, role]);
    if ((held.rowCount ?? 0) > 0) {
      await c.query("rollback");
      return "already_granted";
    }
    // LABELLED MIGRATOR FIXTURE (review runtime only): no real staff provisioning exists for these roles.
    await c.query("insert into staff_role_grant (user_id, role, granted_by_operator, reason) values ($1, $2, 'local-review-operator', 'Phase 3D.3 editorial review (fixture, fictional adult)')", [userId, role]);
    await c.query("commit");
    return "granted";
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}

async function main(argv: string[]): Promise<number> {
  assertDisposableDatabaseName(EDITORIAL_REVIEW_DB);
  const adminUrl = process.env.DATABASE_ADMIN_URL ?? "";
  assertLocalAdminUrl(adminUrl);
  const [cmd, a, b] = argv;
  if (cmd === "prepare") {
    const day = a ?? "2026-09-03";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("date must be YYYY-MM-DD");
    const passwords = readRolePasswords();
    await ensureRoles(adminUrl, passwords);
    const { created } = await ensureDatabase(adminUrl, EDITORIAL_REVIEW_DB);
    const migratorUrl = roleUrl(adminUrl, MIGRATOR_ROLE, passwords.migrator, EDITORIAL_REVIEW_DB);
    const m = await runMigrations(migratorUrl);
    const i = await importCurriculum(migratorUrl);
    await setLearningClock(reviewUrl(adminUrl), day);
    console.info(JSON.stringify({ database: EDITORIAL_REVIEW_DB, created, migrations: m, curriculum: i.status, fixedToday: day, counts: await counts(adminUrl) }));
    return 0;
  }
  if (cmd === "migrate") {
    const passwords = readRolePasswords();
    const migratorUrl = roleUrl(adminUrl, MIGRATOR_ROLE, passwords.migrator, EDITORIAL_REVIEW_DB);
    const m = await runMigrations(migratorUrl);
    const i = await importCurriculum(migratorUrl);
    console.info(JSON.stringify({ database: EDITORIAL_REVIEW_DB, migrations: m, curriculum: i.status }));
    return 0;
  }
  if (cmd === "counts") {
    console.info(JSON.stringify({ database: EDITORIAL_REVIEW_DB, counts: await counts(adminUrl) }));
    return 0;
  }
  if (cmd === "grant") {
    const role = ROLES.find((r) => r === b);
    if (!a || !FICTIONAL_EMAIL.test(a) || !role) throw new FixtureGuardError("usage: grant <fictional .test e-mail> <pedagogical_admin|editorial_owner>");
    const status = await grant(adminUrl, a, role);
    console.info(JSON.stringify({ database: EDITORIAL_REVIEW_DB, role, status }));
    return 0;
  }
  if (cmd === "drop") {
    await dropDisposableDatabase(adminUrl, EDITORIAL_REVIEW_DB);
    console.info(JSON.stringify({ database: EDITORIAL_REVIEW_DB, dropped: true }));
    return 0;
  }
  console.error("usage: review-db.ts prepare [YYYY-MM-DD] | migrate | counts | grant <email> <role> | drop");
  return 2;
}

main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((e: unknown) => {
    // Own guard messages only (a driver error could quote row values).
    const name = e instanceof Error ? e.name : "unknown error";
    const own = e instanceof Error && ["FixtureGuardError", "LocalGuardError", "CurriculumImportError"].includes(e.name);
    console.error(`[editorial-review] failed: ${own ? e.message : name}`);
    process.exit(1);
  });
