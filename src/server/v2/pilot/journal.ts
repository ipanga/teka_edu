/**
 * TEKA-V2-P07B1 (owner §7): read-only views for the pedagogical staff that were missing from the V2 pilot area.
 *
 * - pilotJournalView: the publication journal across ALL editions (published / withdrawn / superseded events, newest
 *   first), with the edition it concerns. Before 07-B.1 the trail was only visible one edition at a time
 *   (pilotEditionView). Source: teka_v2_pilot.edition_event, readable by the editorial roles under the existing RLS
 *   policy edition_event_staff_read (migration 0025); nothing else is read.
 * - pilotReferenceView: the grades and academic years the platform knows (teka_v2.grade, teka_v2.academic_year;
 *   SELECT already granted to teka_app, no RLS, migration 0024) and the published calendar profile versions.
 *
 * No new grant, no new SQL object, no write, no child or household data. Another staff member is never identified:
 * only « you » / the role. Called inside withEditorialPage after the pilot gate (pilotPageState) is "ok".
 */
import { sql } from "drizzle-orm";
import type { Actor } from "../../actor/actor";
import type { ContextTx } from "../../db/context";

export const PILOT_JOURNAL_KINDS = ["published", "withdrawn", "superseded"] as const;
export type PilotJournalKind = (typeof PILOT_JOURNAL_KINDS)[number];
/** Rows per page. One extra row is read so a longer journal is reported, never silently cut. */
export const PILOT_JOURNAL_PAGE = 100;

export type PilotJournalEntry = {
  kind: PilotJournalKind;
  recordedAt: string;
  actorRole: "pedagogical_admin" | "editorial_owner";
  byMe: boolean;
  reason: string | null;
  resumePolicy: "resume_allowed" | "closed" | null;
  correction: boolean;
  edition: { id: string; lessonKey: string; versionNo: number; gradeCode: string; assignmentDate: string; titleFr: string | null };
};
export type PilotJournalFilters = { kind: PilotJournalKind | null; grade: string | null; month: string | null };
export type PilotJournalView = { entries: PilotJournalEntry[]; truncated: boolean; counts: Record<PilotJournalKind, number> };

const GRADE_RE = /^[A-Z][A-Z0-9]{1,7}$/;
const MONTH_RE = /^20[0-9]{2}-(0[1-9]|1[0-2])$/;

/** Strict, total parse of the page's query string: an unknown or malformed value is ignored (no filter), never echoed. */
export function parsePilotJournalFilters(q: Readonly<Record<string, string | string[] | undefined>>): PilotJournalFilters {
  const one = (k: string) => (typeof q[k] === "string" ? q[k] : null);
  const kind = one("type");
  const grade = one("classe");
  const month = one("mois");
  return {
    kind: kind !== null && (PILOT_JOURNAL_KINDS as readonly string[]).includes(kind) ? (kind as PilotJournalKind) : null,
    grade: grade !== null && GRADE_RE.test(grade) ? grade : null,
    month: month !== null && MONTH_RE.test(month) ? month : null,
  };
}

export async function pilotJournalView(tx: ContextTx, actor: Pick<Actor, "userId">, filters: PilotJournalFilters, limit = PILOT_JOURNAL_PAGE): Promise<PilotJournalView> {
  const where = [sql`true`];
  if (filters.kind) where.push(sql`x.kind = ${filters.kind}`);
  if (filters.grade) where.push(sql`e.grade_code = ${filters.grade}`);
  if (filters.month) where.push(sql`to_char(x.recorded_at at time zone 'Africa/Kinshasa', 'YYYY-MM') = ${filters.month}`);
  const cond = sql.join(where, sql` and `);
  const r = await tx.execute<{
    kind: PilotJournalKind; recorded_at: string; actor_role: PilotJournalEntry["actorRole"]; actor_user_id: string; reason: string | null;
    resume_policy: PilotJournalEntry["resumePolicy"]; supersedes: string | null; id: string; lesson_key: string; version_no: number; grade_code: string;
    assignment_date: string; title: string | null;
  }>(sql`
    select x.kind, x.recorded_at::text as recorded_at, x.actor_role, x.actor_user_id::text as actor_user_id, x.reason, x.resume_policy,
           x.supersedes_edition_id::text as supersedes, e.id::text as id, e.lesson_key, e.version_no, e.grade_code,
           e.assignment_date::text as assignment_date, e.content->>'titleFr' as title
      from teka_v2_pilot.edition_event x
      join teka_v2_pilot.lesson_edition e on e.id = x.edition_id
     where ${cond}
     order by x.recorded_at desc, x.edition_id, x.seq desc
     limit ${limit + 1}`);
  const c = await tx.execute<{ kind: PilotJournalKind; n: number }>(sql`select x.kind, count(*)::int as n from teka_v2_pilot.edition_event x group by 1`);
  const counts: Record<PilotJournalKind, number> = { published: 0, withdrawn: 0, superseded: 0 };
  for (const row of c.rows) if (row.kind in counts) counts[row.kind] = Number(row.n);
  return {
    truncated: r.rows.length > limit,
    counts,
    entries: r.rows.slice(0, limit).map((x) => ({
      kind: x.kind,
      recordedAt: x.recorded_at,
      actorRole: x.actor_role,
      byMe: x.actor_user_id === actor.userId,
      reason: x.reason,
      resumePolicy: x.resume_policy,
      correction: x.supersedes !== null,
      edition: { id: x.id, lessonKey: x.lesson_key, versionNo: Number(x.version_no), gradeCode: x.grade_code, assignmentDate: x.assignment_date, titleFr: x.title },
    })),
  };
}

export type PilotReferenceView = {
  grades: { code: string; displayName: string; active: boolean }[];
  academicYears: { id: string; startDate: string; endDate: string }[];
  calendars: { profileId: string; academicYearId: string; versionNo: number; releaseStatus: string }[];
};

export async function pilotReferenceView(tx: ContextTx): Promise<PilotReferenceView> {
  const g = await tx.execute<{ code: string; display_name: string; active: boolean }>(sql`
    select code, display_name, active from teka_v2.grade order by sort_order, code`);
  const y = await tx.execute<{ id: string; start_date: string; end_date: string }>(sql`
    select id, start_date::text as start_date, end_date::text as end_date from teka_v2.academic_year order by start_date desc limit 20`);
  const c = await tx.execute<{ profile_id: string; academic_year_id: string; version_no: number; status: string }>(sql`
    select v.profile_id, v.academic_year_id, v.version_no, r.status
      from teka_v2.calendar_profile_version v join teka_v2.curriculum_release r on r.id = v.release_id
     order by v.academic_year_id desc, v.profile_id, v.version_no desc limit 50`);
  return {
    grades: g.rows.map((x) => ({ code: x.code, displayName: x.display_name, active: x.active === true })),
    academicYears: y.rows.map((x) => ({ id: x.id, startDate: x.start_date, endDate: x.end_date })),
    calendars: c.rows.map((x) => ({ profileId: x.profile_id, academicYearId: x.academic_year_id, versionNo: Number(x.version_no), releaseStatus: x.status })),
  };
}
