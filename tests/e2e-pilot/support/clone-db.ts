/**
 * TEKA-V2-P07D (§9.3): direct SQL on the DISPOSABLE clone the family suite runs on (teka_test_p07b1_qa, re-cloned by
 * docs/v2-phase07b1/qa/tools/run-e2e.sh for every invocation), to build fixtures the application cannot produce from a
 * browser: an editorial correction published over the edition a child has an unfinished run on. The same statements as
 * the integration fixture `publishEdition` (tests/integration/v2-pilot-family.test.ts): a new version of the lesson
 * (same route and media, title marked), then its `published` event superseding the visible edition with the chosen
 * resume policy; the 0025 triggers move the visible pointer and record the supersession. Refused unless
 * TEKA_QA_DB_URL is a loopback URL of exactly that clone database.
 */
import pg from "pg";

const CLONE_DB = "teka_test_p07b1_qa";

/** The clone's connection string, or null when absent or not the disposable clone (the tests then skip). */
export function cloneDbUrl(): string | null {
  const raw = process.env.TEKA_QA_DB_URL ?? "";
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("TEKA_QA_DB_URL is not a URL");
  }
  if (!/^postgres(ql)?:$/.test(u.protocol) || !["localhost", "127.0.0.1"].includes(u.hostname) || u.pathname !== `/${CLONE_DB}`) {
    throw new Error(`TEKA_QA_DB_URL must be a loopback URL of the disposable clone ${CLONE_DB}`);
  }
  return raw;
}

async function withClone<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const url = cloneDbUrl();
  if (!url) throw new Error("TEKA_QA_DB_URL is required");
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const purpose = await c.query<{ db: string; cls: string | null }>("select current_database() as db, public.teka_database_purpose_class() as cls");
    if (purpose.rows[0]?.db !== CLONE_DB || purpose.rows[0]?.cls !== "fictional_fixture") throw new Error("not the fictional fixture clone");
    return await fn(c);
  } finally {
    await c.end();
  }
}

/** Publishes version n+1 of `editionId`'s lesson (title + `titleSuffix`) over it with `policy`; returns the new edition id. */
export async function publishCorrection(editionId: string, policy: "closed" | "resume_allowed", titleSuffix: string): Promise<string> {
  return withClone(async (c) => {
    await c.query("begin");
    try {
      const ins = await c.query<{ id: string }>(
        `with src as (
           select e.*, jsonb_set(e.content, '{titleFr}', to_jsonb((e.content->>'titleFr') || $2::text)) as next_content
             from teka_v2_pilot.lesson_edition e where e.id = $1::uuid)
         insert into teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id,
                assignment_date, slot, source_release_id, base_lesson_version_id, objective_version_id, content_origin, template_ref, schema_ref,
                content, content_sha256, activity_count, created_by_user_id)
         select s.lesson_key, (select max(x.version_no) + 1 from teka_v2_pilot.lesson_edition x where x.lesson_key = s.lesson_key), s.grade_code,
                s.academic_year_id, s.year_start, s.year_end, s.calendar_profile_version_id, s.assignment_date, s.slot, s.source_release_id,
                s.base_lesson_version_id, s.objective_version_id, s.content_origin, s.template_ref, s.schema_ref,
                s.next_content, public.teka_jsonb_sha256(s.next_content), s.activity_count, s.created_by_user_id
           from src s
         returning id::text as id`,
        [editionId, titleSuffix],
      );
      const id = ins.rows[0]?.id;
      if (!id) throw new Error("source edition not found");
      await c.query(
        `insert into teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
         select e.id, 'published', e.content_sha256, $2::uuid, $3, 'e2e fixture: correction (TEKA-V2-P07D)', gen_random_uuid(), 'editorial_owner'
           from teka_v2_pilot.lesson_edition e where e.id = $1::uuid`,
        [id, editionId, policy],
      );
      await c.query("commit");
      return id;
    } catch (e) {
      await c.query("rollback");
      throw e;
    }
  });
}

/** Ground truth: the state of this child's newest attempt on `editionId` (null: none). */
export async function attemptState(childId: string, editionId: string): Promise<{ state: string; cursor: number } | null> {
  return withClone(async (c) => {
    const r = await c.query<{ state: string; cursor: number }>(
      "select state, cursor from teka_v2_pilot.lesson_attempt where child_id = $1::uuid and edition_id = $2::uuid order by started_at desc limit 1",
      [childId, editionId],
    );
    return r.rows[0] ?? null;
  });
}

/** Ground truth for the not-assessed rule: the stored progress document of this child's newest attempt on `editionId`. */
export async function attemptProgress(childId: string, editionId: string): Promise<{ state: string; progress: Record<string, unknown>; summary: Record<string, unknown> | null } | null> {
  return withClone(async (c) => {
    const r = await c.query<{ state: string; progress: Record<string, unknown>; summary: Record<string, unknown> | null }>(
      "select state, progress, summary from teka_v2_pilot.lesson_attempt where child_id = $1::uuid and edition_id = $2::uuid order by started_at desc limit 1",
      [childId, editionId],
    );
    return r.rows[0] ?? null;
  });
}

/** TEKA-V2-P07D.1 (TD-32): the 0031 not-assessed side rows of the latest run of (child, edition), by activity index. */
export async function notAssessedRows(childId: string, editionId: string): Promise<{ activity_index: number; activity_key: string; reason: string }[]> {
  return withClone(async (c) => {
    const r = await c.query<{ activity_index: number; activity_key: string; reason: string }>(
      `select n.activity_index, n.activity_key, n.reason from teka_v2_pilot.attempt_not_assessed n
        where n.attempt_id = (select a.id from teka_v2_pilot.lesson_attempt a where a.child_id = $1::uuid and a.edition_id = $2::uuid order by a.started_at desc limit 1)
        order by n.activity_index`,
      [childId, editionId],
    );
    return r.rows;
  });
}
