/**
 * TEST-ONLY seeder of the FICTIONAL lesson fixtures (Phase 3C.2, plan §5, Root R9).
 *
 * - Runs only through the labelled PRIVILEGED fixture connection (local superuser) of a
 *   STRICTLY DISPOSABLE database: the URL's database name must pass
 *   assertDisposableDatabaseName (teka_test_* / teka_e2e_*), and PostgreSQL's own
 *   current_database() and teka_is_disposable_database() are re-checked on the connection
 *   before any write. Migration 0012 refuses every fixture row anywhere else too.
 * - Every lesson is validated against the lesson contract AND the real slot tags of its date
 *   (src/shared/contracts/lesson.ts) before anything is written.
 * - Writes ONE package revision in ONE transaction: monthly package TK-PKG-2026-10-FICTIF
 *   (content_origin fictional_fixture), the revision with its manifest, the lesson
 *   revisions, activities and links, a FIXTURE AUTHORISATION (never an owner acceptance: the
 *   database refuses one in a disposable database) and, unless told otherwise, the current
 *   publication pointers. Hashes are computed by PostgreSQL (teka_jsonb_sha256).
 * There is no runtime path to any of this: the application role can only read it.
 */
import pg from "pg";
import { assertDisposableDatabaseName } from "@/server/config/local-guards";
import { lessonContent, validateLesson, type LessonContent, type SlotTag } from "@/shared/contracts/lesson";
import { FICTIONAL_LESSONS } from "./lessons";

export const FIXTURE_PACKAGE_ID = "TK-PKG-2026-10-FICTIF";
const YEAR = "2026-2027";

export class FixtureGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FixtureGuardError";
  }
}

/** Connects to a strictly disposable database, verified by name AND by PostgreSQL itself. */
export async function disposableFixtureClient(fixtureUrl: string): Promise<pg.Client> {
  const name = new URL(fixtureUrl).pathname.replace(/^\//, "");
  assertDisposableDatabaseName(name);
  const c = new pg.Client({ connectionString: fixtureUrl });
  await c.connect();
  const r = await c.query<{ db: string; disposable: boolean }>("select current_database() as db, public.teka_is_disposable_database() as disposable");
  if (r.rows[0]?.db !== name || r.rows[0]?.disposable !== true) {
    await c.end();
    throw new FixtureGuardError("refusing to seed fictional fixtures outside a strictly disposable database");
  }
  return c;
}

export type SeedOptions = {
  lessons?: readonly LessonContent[];
  /** Fixture decision of this revision; null = none (the revision then makes older ones non-current). */
  decision?: { decision: "accepted" | "rejected" | "accepted_subset"; visibility: "family_app" | "hidden"; scope?: { level: string; date: string }[] } | null;
  /** Point the current publication of every lesson of this revision at it (default true). */
  publish?: boolean;
};

export type SeedResult = { packageRevisionId: string; revisionNo: number; lessonRevisionIds: Record<string, string> };

async function slotTags(c: pg.Client, revision: string, level: string, date: string): Promise<SlotTag[]> {
  const r = await c.query<{ kind: SlotTag["kind"]; competency_id: string; readiness_check: boolean }>(
    "select kind, competency_id, readiness_check from lesson_slot_tag where curriculum_revision_id = $1 and level = $2 and date = $3",
    [revision, level, date],
  );
  return r.rows.map((x) => ({ kind: x.kind, competencyId: x.competency_id, readinessCheck: x.readiness_check }));
}

export async function seedFictionalLessons(fixtureUrl: string, opts: SeedOptions = {}): Promise<SeedResult> {
  const lessons = opts.lessons ?? FICTIONAL_LESSONS;
  const c = await disposableFixtureClient(fixtureUrl);
  try {
    const rev = (await c.query<{ id: string }>("select id from curriculum_revision where academic_year_id = $1 and sealed", [YEAR])).rows[0]?.id;
    if (!rev) throw new FixtureGuardError("no sealed curriculum revision: import the accepted projection first");
    for (const l of lessons) {
      const parsed = lessonContent.safeParse(l);
      if (!parsed.success) throw new FixtureGuardError(`fixture ${l.lessonId} violates the lesson contract: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`);
      const issues = validateLesson(parsed.data, await slotTags(c, rev, l.level, l.date));
      if (issues.length > 0) throw new FixtureGuardError(`fixture ${l.lessonId}: ${issues.join(", ")}`);
      if (l.contentOrigin !== "fictional_fixture") throw new FixtureGuardError("the seeder writes fictional fixtures only");
    }
    await c.query("begin");
    await c.query(
      "insert into monthly_package (id, academic_year_id, curriculum_revision_id, month, levels, content_origin) values ($1, $2, $3, '2026-10', array['PS','GS'], 'fictional_fixture') on conflict (id) do nothing",
      [FIXTURE_PACKAGE_ID, YEAR, rev],
    );
    // Serialise concurrent seeders of the same package (revision numbers are consecutive).
    await c.query("select 1 from monthly_package where id = $1 for update", [FIXTURE_PACKAGE_ID]);
    const revisionNo = 1 + (await c.query<{ n: number }>("select coalesce(max(revision_no), 0)::int as n from package_revision where package_id = $1", [FIXTURE_PACKAGE_ID])).rows[0]!.n;
    const shas: string[] = [];
    for (const l of lessons) shas.push((await c.query<{ h: string }>("select public.teka_jsonb_sha256($1::jsonb) as h", [JSON.stringify(l)])).rows[0]!.h);
    const manifest = {
      packageId: FIXTURE_PACKAGE_ID,
      revisionNo,
      contentOrigin: "fictional_fixture",
      curriculumRevisionId: rev,
      month: "2026-10",
      levels: ["PS", "GS"],
      lessons: lessons.map((l, i) => ({ level: l.level, date: l.date, contentSha256: shas[i] })),
    };
    const pr = await c.query<{ id: string }>(
      `insert into package_revision (package_id, content_origin, curriculum_revision_id, academic_year_id, revision_no, manifest, manifest_sha256)
       values ($1, 'fictional_fixture', $2, $3, $4, $5::jsonb, public.teka_jsonb_sha256($5::jsonb)) returning id`,
      [FIXTURE_PACKAGE_ID, rev, YEAR, revisionNo, JSON.stringify(manifest)],
    );
    const packageRevisionId = pr.rows[0]!.id;
    const lessonRevisionIds: Record<string, string> = {};
    for (const l of lessons) {
      const lr = await c.query<{ id: string }>(
        `insert into lesson_revision (package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, level, lesson_date, content, content_sha256, activity_count)
         values ($1, $2, 'fictional_fixture', $3, $4, $5, $6, $7::jsonb, public.teka_jsonb_sha256($7::jsonb), $8) returning id`,
        [packageRevisionId, FIXTURE_PACKAGE_ID, rev, YEAR, l.level, l.date, JSON.stringify(l), l.activities.length],
      );
      const lid = lr.rows[0]!.id;
      lessonRevisionIds[`${l.level}:${l.date}`] = lid;
      for (const a of l.activities) {
        await c.query("insert into lesson_activity (lesson_revision_id, activity_index, kind, optional, minutes) values ($1, $2, $3, $4, $5)", [lid, a.index, a.kind, a.optional, a.minutes]);
        for (const link of a.competencies) {
          await c.query(
            "insert into lesson_activity_competency (lesson_revision_id, activity_index, curriculum_revision_id, level, lesson_date, tag_kind, competency_id) values ($1, $2, $3, $4, $5, $6, $7)",
            [lid, a.index, rev, l.level, l.date, link.tagKind, link.competencyId],
          );
        }
      }
    }
    const d = opts.decision === undefined ? { decision: "accepted" as const, visibility: "family_app" as const } : opts.decision;
    if (d) {
      const od = await c.query<{ id: string }>(
        `insert into owner_decision (package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, decision_kind, decision, accepted_scope,
                                     owner_words, bound_manifest_sha256, visibility_scope, recorded_by_label, decided_on)
         select $1, $2, 'fictional_fixture', $3, $4, 'fixture_authorization', $5, $6::jsonb,
                '[FICTIF] Autorisation de fixture de test, environnement local isolé ; ce n’est pas une décision de la propriétaire du contenu.',
                r.manifest_sha256, $7, 'fixture:tests/fixtures/learning/seed.ts', '2026-10-01'
           from package_revision r where r.id = $1
         returning id`,
        [packageRevisionId, FIXTURE_PACKAGE_ID, rev, YEAR, d.decision, d.scope ? JSON.stringify(d.scope) : null, d.visibility],
      );
      if (opts.publish !== false && d.decision !== "rejected" && d.visibility === "family_app") {
        for (const l of lessons) {
          if (d.scope && !d.scope.some((s) => s.level === l.level && s.date === l.date)) continue;
          await c.query(
            `insert into published_lesson (academic_year_id, level, lesson_date, lesson_revision_id, content_origin, package_revision_id, owner_decision_id)
             values ($1, $2, $3, $4, 'fictional_fixture', $5, $6)
             on conflict (academic_year_id, level, lesson_date) do update
               set lesson_revision_id = excluded.lesson_revision_id, package_revision_id = excluded.package_revision_id, owner_decision_id = excluded.owner_decision_id`,
            [YEAR, l.level, l.date, lessonRevisionIds[`${l.level}:${l.date}`], packageRevisionId, od.rows[0]!.id],
          );
        }
      }
    }
    await c.query("commit");
    return { packageRevisionId, revisionNo, lessonRevisionIds };
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}

/** Fixed learning "today" of a strictly disposable database (null removes it: real clock). */
export async function setLearningClock(fixtureUrl: string, today: string | null): Promise<void> {
  const c = await disposableFixtureClient(fixtureUrl);
  try {
    if (today === null) await c.query("delete from learning_test_clock");
    else await c.query("insert into learning_test_clock (id, today) values (1, $1) on conflict (id) do update set today = excluded.today", [today]);
  } finally {
    await c.end();
  }
}

/**
 * PRIVILEGED HISTORICAL ARRANGEMENT (disposable database only): the enrollment trigger of
 * migration 0004 stamps opened_at with the real clock at creation, so a test that runs on a
 * fixed earlier "today" moves the child's OPEN enrollment's opened_at back. Uses
 * session_replication_role = replica for this one statement (the 0004 guard forbids any
 * change of opened_at), exactly like the staff-session ageing fixture. Never a service path,
 * and the 14-day / enrollment window itself is not changed.
 */
export async function backdateOpenEnrollment(fixtureUrl: string, childId: string, openedAt: string): Promise<void> {
  const c = await disposableFixtureClient(fixtureUrl);
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    const r = await c.query("update child_enrollment set opened_at = $2::timestamptz where child_id = $1 and closed_at is null", [childId, openedAt]);
    if (r.rowCount !== 1) throw new FixtureGuardError("expected exactly one open enrollment");
    await c.query("commit");
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}
