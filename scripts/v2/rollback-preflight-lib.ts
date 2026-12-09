/**
 * TEKA-V2-P07D.1 (TD-32): the ENFORCED, read-only preflight before an application rollback to the immutable 07-C artifact
 * (v2-phase07c-candidate, build 20be153). Pure decision + the one read (migration 0031's counting function, counts only).
 *
 * Why it is needed: the 07-C reader parses lesson_attempt.progress strictly. Runs written by the 07-D application (never
 * deployed; local and owner-preview databases only) carry progress.notAssessed / transition "skip" and make 07-C answer
 * HTTP 500 for that child's lesson. 07-D.1 never writes that shape again (0031 side table), and never rewrites a stored
 * run, so such runs stay unreadable by 07-C for good: a rollback to 07-C is REFUSED while any exists.
 * Runs that 07-D.1 wrote are readable by 07-C, but 07-C ignores the not-assessed side records: a lesson in which nothing
 * was assessed reads « terminé » there, and the separate assessed / not-assessed counts disappear. That is a documented
 * loss of meaning, not of data (the records stay; after redeploying 07-D.1 the per-run history shows them, but a run
 * FINISHED under 07-C keeps its 07-C summary, so summary-based views count it as completed), so it needs an explicit
 * acknowledgement (--accept-not-assessed-hidden).
 * The migrator cannot read the household zone (FORCE RLS): without 0031's counting function nothing can be verified,
 * so the preflight refuses (fail-closed).
 */
import pg from "pg";

export const ROLLBACK_TARGETS = ["07c"] as const;
export type RollbackTarget = (typeof ROLLBACK_TARGETS)[number];

export type CompatCounts = {
  schema: "teka-v2-rollback-compat/1";
  runs: number;
  unreadableBy07c: { in_progress: number; completed: number; ended: number };
  runsWithNotAssessedRecords: number;
  notAssessedRecords: number;
  completedNothingAssessed: number;
};

export type PreflightDecision =
  | { exit: 0; verdict: "safe"; reasons: string[] }
  | { exit: 2; verdict: "refused_unreadable"; reasons: string[] }
  | { exit: 3; verdict: "cannot_verify"; reasons: string[] }
  | { exit: 4; verdict: "refused_needs_acknowledgement"; reasons: string[] };

function isCounts(v: unknown): v is CompatCounts {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  const n = (x: unknown) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
  const u = o.unreadableBy07c as Record<string, unknown> | undefined;
  return (
    o.schema === "teka-v2-rollback-compat/1" &&
    n(o.runs) &&
    typeof u === "object" &&
    u !== null &&
    n(u.in_progress) &&
    n(u.completed) &&
    n(u.ended) &&
    n(o.runsWithNotAssessedRecords) &&
    n(o.notAssessedRecords) &&
    n(o.completedNothingAssessed)
  );
}

/** Pure: the decision for a rollback to `target` given the counts (null: they could not be read). */
export function decide(target: RollbackTarget, counts: unknown, acknowledgeHidden: boolean): PreflightDecision {
  if (target !== "07c") return { exit: 3, verdict: "cannot_verify", reasons: ["unknown rollback target"] };
  if (!isCounts(counts)) return { exit: 3, verdict: "cannot_verify", reasons: ["the 0031 compatibility counts are not available or not recognised (migration 0031 absent?)"] };
  const u = counts.unreadableBy07c;
  const unreadable = u.in_progress + u.completed + u.ended;
  if (unreadable > 0) {
    return {
      exit: 2,
      verdict: "refused_unreadable",
      reasons: [
        `${unreadable} run(s) are stored in a shape the 07-C application cannot read (HTTP 500 for those lessons): in progress ${u.in_progress}, completed ${u.completed}, ended ${u.ended}. They are never rewritten; roll forward instead.`,
      ],
    };
  }
  const hidden: string[] = [];
  if (counts.runsWithNotAssessedRecords > 0) hidden.push(`${counts.runsWithNotAssessedRecords} run(s) have activities passed without a result; 07-C does not show « non évaluée » nor the separate counts`);
  if (counts.completedNothingAssessed > 0) hidden.push(`${counts.completedNothingAssessed} completed run(s) assessed nothing; 07-C counts them « terminé » (07-D.1 offers them again)`);
  if (hidden.length > 0 && !acknowledgeHidden) return { exit: 4, verdict: "refused_needs_acknowledgement", reasons: [...hidden, "rerun with --accept-not-assessed-hidden after the owner accepts this (records are kept)"] };
  return { exit: 0, verdict: "safe", reasons: hidden.length > 0 ? [...hidden, "acknowledged: records are kept; after rolling forward only the per-run history shows them for runs finished under 07-C"] : ["no run is unreadable by 07-C and none carries a not-assessed record"] };
}

/** The one read, in a READ ONLY transaction, as the migrator (counts only; nothing is written). */
export async function readCompatCounts(url: string): Promise<unknown> {
  const c = new pg.Client({ connectionString: url, application_name: "teka-rollback-preflight" });
  await c.connect();
  try {
    await c.query("begin transaction isolation level repeatable read read only");
    const has = await c.query<{ ok: boolean }>("select pg_catalog.to_regprocedure('teka_v2_pilot.rollback_compat_counts()') is not null as ok");
    if (!has.rows[0]?.ok) return null;
    const r = await c.query<{ c: unknown }>("select teka_v2_pilot.rollback_compat_counts() as c");
    return r.rows[0]?.c ?? null;
  } finally {
    await c.query("rollback").catch(() => undefined);
    await c.end();
  }
}
