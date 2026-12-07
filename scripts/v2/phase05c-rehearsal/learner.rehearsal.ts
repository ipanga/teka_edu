/**
 * Phase 06 (review R-1): FICTIONAL learner history for the `run.sh run` rig, written through the candidate's REAL application
 * layer (the exported Next route handlers, in process, as the runtime role teka_app, with the real auth / MFA / editorial
 * flows of the repository's integration helpers). Run ONLY by run.sh (`learner v1` / `learner v2`) through vitest inside the
 * disposable tools container, against the rig database teka_e2e_p05c_rehearsal (sealed canonical_rehearsal). Never another
 * database: the TestDb adapter below refuses any other name or host, and it never creates or drops a database.
 *
 *   P05C_LEARNER_PHASE=v1  (database at the V1 tag, before backup A and the V2 migrations)
 *     two provisioned editorial staff (real TOTP), the synthetic September month imported, declared and AUTHORISED (simulated
 *     rehearsal_authorization, never an owner acceptance), one family with two PS children; child A: one V1 session with every
 *     activity done and completed; child B: one V1 session started with one activity done (in progress). The fixed learning
 *     clock of the disposable database is removed again at the end.
 *   P05C_LEARNER_PHASE=v2  (database at the candidate head, V2 switched on by the signed release steps, household invited)
 *     the same parent signs in, enrolls child A in V2 PS (foundation route), plays the published rig edition to completion
 *     (completed attempt), then opens it again and starts one activity (in-progress replay attempt). Also one refusal of
 *     migration 0027: a lesson edition on a non-learning day is refused by the learning-day trigger (rolled back).
 * Output: one JSON line per phase in /run/p05c/evidence/learner_<phase>.json (counts and ids only, no secret); the household
 * id and adult email (fictional) are kept in /run/p05c/learner/state.json for the next phase and the signed invitation.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import pg from "pg";
import { describe, expect, it } from "vitest";
import * as enrollmentRoute from "@/app/api/v2/foundation/children/[childId]/enrollment/route";
import * as pilotRoute from "@/app/api/v2/pilot/children/[childId]/route";
import { resetEnvCacheForTests } from "@/server/config/env";
import { createDbHandle } from "@/server/db/client";
import { PILOT_MEDIA_RELEASE_ROOT_ENV } from "@/server/v2/pilot/media";
import { PILOT_FIXTURE_CALENDAR_PROFILE_ID, pilotOpenResultWire, pilotTransitionOutcomeWire } from "@/shared/contracts/v2/pilot-transport";
import { setLearningClock } from "../../../tests/fixtures/learning/seed";
import { createHarness, ORIGIN } from "../../../tests/integration/helpers/auth-harness";
import { authorisedRehearsalMonth, configureApp, makeProvisionedStaff, type EdWorld } from "../../../tests/integration/helpers/editorial";
import { resetRateLimits, signIn, verifiedAdult } from "../../../tests/integration/helpers/flows";
import { api, body, child, household, P, req, type Adult } from "../../../tests/integration/helpers/learning";
import { disposableFixtureUrl, type TestDb } from "../../../tests/integration/helpers/test-db";
import { resolutionFor } from "../../../tests/integration/helpers/flows";

const RIG_DB = "teka_e2e_p05c_rehearsal";
const PHASE = process.env.P05C_LEARNER_PHASE;
const STATE = "/run/p05c/learner/state.json";
const OUT = (p: string) => `/run/p05c/evidence/learner_${p}.json`;
const V1_DAY = "2026-09-03";

/** The rig database only (same guard idea as stages.ts assertRig): host db, the one disposable name, test environment. */
function rigDb(): TestDb {
  if (process.env.P05C_RIG !== "teka-p05c" || process.env.TEKA_ENV !== "test") throw new Error("learner: not the rehearsal rig");
  const adminUrl = process.env.P05C_ADMIN_URL ?? "";
  const appUrl = process.env.P05C_APP_URL ?? "";
  const migratorUrl = process.env.DATABASE_MIGRATOR_URL ?? "";
  for (const u of [appUrl, migratorUrl]) {
    const x = new URL(u);
    if (x.hostname !== "db" || x.pathname !== `/${RIG_DB}`) throw new Error("learner: target is not the rig database");
  }
  if (new URL(adminUrl).hostname !== "db") throw new Error("learner: admin is not the rig host");
  process.env.DATABASE_ADMIN_URL = adminUrl;
  const fixtureUrl = disposableFixtureUrl(adminUrl, RIG_DB);
  const handle = createDbHandle(appUrl, 6);
  const extra: ReturnType<typeof createDbHandle>[] = [];
  return {
    name: RIG_DB,
    appUrl,
    migratorUrl,
    adminUrl,
    fixtureUrl,
    handle,
    migratorHandle: () => {
      const h = createDbHandle(migratorUrl, 2);
      extra.push(h);
      return h;
    },
    fixtureHandle: () => {
      const h = createDbHandle(fixtureUrl, 2);
      extra.push(h);
      return h;
    },
    // Never drops anything: the rig owns the database.
    drop: async () => {
      await handle.pool.end();
      for (const h of extra) await h.pool.end();
    },
  };
}

async function fx<T extends pg.QueryResultRow>(url: string, statement: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query<T>(statement, params)).rows;
  } finally {
    await c.end();
  }
}

function baseEnv(): void {
  process.env.APP_ORIGIN = ORIGIN;
  process.env.MAIL_FROM ||= "Teka Edu (répétition) <ne-pas-repondre@teka-local.test>";
  process.env.BETTER_AUTH_SECRET ||= randomBytes(36).toString("base64url");
  // The app's test configuration requires an SMTP endpoint; no route ever sends mail here (the harness records mail in memory,
  // and the rig network is --internal), so a loopback port with nothing listening is configured.
  process.env.SMTP_HOST ||= "127.0.0.1";
  process.env.SMTP_PORT ||= "1025";
}

const START = (date: string) => ({ plannedLesson: { level: "PS", date }, actualDate: date });

describe.runIf(PHASE === "v1")("learner v1: V1 learning history through the real routes (database at the V1 tag)", () => {
  it("publishes the synthetic September month and records one completed and one in-progress V1 session", async () => {
    baseEnv();
    const t = rigDb();
    const h = createHarness(t);
    configureApp(t, "canonical_rehearsal");
    const ped = await makeProvisionedStaff(h, t, "p06c.rh.ped", ["pedagogical_admin"]);
    const owner = await makeProvisionedStaff(h, t, "p06c.rh.owner", ["editorial_owner"]);
    await resetRateLimits(h);
    const email = `p06c.rh.parent.${randomBytes(3).toString("hex")}@exemple.test`;
    const parent: Adult = await verifiedAdult(h, email);
    const hid = await household(h, parent, "Foyer fictif de répétition");
    const psA = await child({ t }, parent, hid, "Amandine", "PS", "2026-08-25T08:00:00+01:00");
    const psB = await child({ t }, parent, hid, "Bérénice", "PS", "2026-08-25T08:00:00+01:00");
    await setLearningClock(t.fixtureUrl, V1_DAY);
    const w = { t, h, ped, owner } as unknown as EdWorld;
    const rev = await authorisedRehearsalMonth(w, "2026-09");

    // Child A: every activity done, then completed.
    const s = await api.start(parent, psA, START(V1_DAY));
    expect(s.status).toBe(201);
    const started = await body<{ sessionId: string; activityCount?: number; version: number }>(s);
    const sid = started.sessionId;
    const n = (await fx<{ n: number }>(t.fixtureUrl, "select activity_count::int as n from learning_session where id = $1", [sid]))[0]!.n;
    let version = started.version ?? 1;
    for (let i = 1; i <= n; i++) {
      const e = await api.event(parent, sid, { kind: "activity_done", activityIndex: i, actualDate: V1_DAY });
      expect(e.status).toBeLessThan(300);
      version = (await body<{ version: number }>(e)).version;
    }
    const done = await api.complete(parent, sid, { actualDate: V1_DAY, selfReportedMinutes: 20, expectedVersion: version });
    expect(done.status).toBe(200);
    expect((await body<{ status: string }>(done)).status).toBe("completed");

    // Child B: started, one activity done, left in progress.
    const s2 = await api.start(parent, psB, START(V1_DAY));
    expect(s2.status).toBe(201);
    const sid2 = (await body<{ sessionId: string }>(s2)).sessionId;
    expect((await api.event(parent, sid2, { kind: "activity_done", activityIndex: 1, actualDate: V1_DAY })).status).toBeLessThan(300);

    await setLearningClock(t.fixtureUrl, null);
    const counts = (
      await fx<Record<string, number>>(
        t.fixtureUrl,
        `select (select count(*)::int from learning_session) as learning_session, (select count(*)::int from learning_session where status = 'completed') as completed,
                (select count(*)::int from learning_session where status = 'in_progress') as in_progress, (select count(*)::int from activity_event) as activity_event,
                (select count(*)::int from session_day_binding) as session_day_binding, (select count(*)::int from published_lesson) as published_lesson,
                (select count(*)::int from learning_test_clock) as test_clock`,
      )
    )[0]!;
    expect(counts.completed).toBe(1);
    expect(counts.in_progress).toBe(1);
    expect(counts.test_clock).toBe(0);
    mkdirSync("/run/p05c/learner", { recursive: true, mode: 0o700 });
    writeFileSync(STATE, JSON.stringify({ email, householdId: hid, childA: psA, childB: psB }), { mode: 0o600 });
    writeFileSync(OUT("v1"), JSON.stringify({ phase: "v1", via: "real route handlers in process as teka_app", packageRevisionId: rev.revisionId, householdId: hid, counts }) + "\n");
    await t.drop();
  }, 600_000);
});

describe.runIf(PHASE === "v2")("learner v2: V2 attempts through the real pilot routes (database at the candidate head, V2 on)", () => {
  it("enrolls the child and records one completed and one in-progress V2 attempt; a non-learning-day edition is refused", async () => {
    baseEnv();
    const st = JSON.parse(readFileSync(STATE, "utf8")) as { email: string; householdId: string; childA: string };
    const t = rigDb();
    const h = createHarness(t);
    process.env.DATABASE_URL = t.appUrl;
    process.env.TEKA_ENV = "test";
    delete process.env.TEKA_V2_FOUNDATION;
    delete process.env.TEKA_EDITORIAL_FEATURE;
    process.env.TEKA_V2_RELEASE = "canonical_pilot";
    process.env.TEKA_V2_RELEASE_CONFIRM = "invited_households_only";
    process.env[PILOT_MEDIA_RELEASE_ROOT_ENV] = "/run/p05c/media-store";
    resetEnvCacheForTests();
    delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.db")];
    delete (globalThis as Record<symbol, unknown>)[Symbol.for("teka.auth")];
    await resetRateLimits(h);
    const si = await signIn(h, st.email);
    expect(si.res.status).toBe(200);
    const r = await resolutionFor(h, si.cookie);
    if (r.kind !== "actor") throw new Error("parent sign-in did not yield a session");
    const parent: Adult = { cookie: si.cookie, actor: r.actor };
    const cid = st.childA;

    const enrolled = await enrollmentRoute.POST(
      req("POST", `/api/v2/foundation/children/${cid}/enrollment`, {
        cookie: parent.cookie,
        body: { gradeCode: "PS", academicYear: "2026-2027", calendar: { profileId: PILOT_FIXTURE_CALENDAR_PROFILE_ID, versionNo: 1 }, startDate: null },
      }),
      P({ childId: cid }),
    );
    expect(enrolled.status).toBe(201);

    const editions = await fx<{ id: string; content: { activities: { key: string; kind: string; params: { correctKey?: string } }[] }; assignment_date: string }>(
      t.fixtureUrl,
      "select e.id::text as id, e.content, e.assignment_date::text as assignment_date from teka_v2_pilot.visible_edition v join teka_v2_pilot.lesson_edition e on e.id = v.edition_id order by e.assignment_date desc",
    );
    expect(editions.length).toBeGreaterThan(0);
    const ed = editions[0]!;
    const post = (b: unknown) => pilotRoute.POST(req("POST", `/api/v2/pilot/children/${cid}`, { cookie: parent.cookie, body: b }), P({ childId: cid }));
    type Snap = { key: string; revision: number; sequence: number };
    const open = async (replayFromKey: string | null = null): Promise<Snap> => {
      const o = await post(replayFromKey ? { type: "open", lessonVersionId: ed.id, replay: true, replayFromKey } : { type: "open", lessonVersionId: ed.id });
      expect(o.status).toBe(201);
      return pilotOpenResultWire.parse(await o.json()).session.snapshot as Snap;
    };
    let s = await open();
    const step = async (transition: Record<string, unknown>) => {
      const x = await post({ type: "transition", request: { key: s.key, revision: s.revision, sequence: s.sequence + 1, transition } });
      expect(x.status).toBe(200);
      s = pilotTransitionOutcomeWire.parse(await x.json()).outcome.snapshot as Snap;
    };
    for (const a of ed.content.activities) {
      if (a.kind !== "listen_and_choose" || !a.params.correctKey) throw new Error("rig edition expects listen_and_choose activities");
      await step({ type: "start", activityKey: a.key });
      await step({ type: "answer", activityKey: a.key, answer: { kind: "listen_and_choose", choiceKey: a.params.correctKey } });
      await step({ type: "advance", activityKey: a.key });
    }
    // A replay is a NEW attempt, bound to the completed run's key: start its first activity and leave it in progress.
    s = await open(s.key);
    await step({ type: "start", activityKey: ed.content.activities[0]!.key });

    // Migration 0027: an edition on a non-learning day (a Sunday of the year) is refused by the learning-day trigger.
    const c = new pg.Client({ connectionString: t.migratorUrl });
    await c.connect();
    let refusal: { constraint?: string; code?: string } = {};
    try {
      await c.query("begin");
      await c.query(
        `insert into teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id,
                assignment_date, slot, source_release_id, objective_version_id, content_origin, template_ref, schema_ref, content, content_sha256, activity_count, created_by_user_id)
         select 'p06c-dimanche', 1, e.grade_code, e.academic_year_id, e.year_start, e.year_end, e.calendar_profile_version_id, date '2026-12-06', 2, e.source_release_id,
                e.objective_version_id, e.content_origin, e.template_ref, e.schema_ref, e.content, e.content_sha256, e.activity_count, $2::uuid
           from teka_v2_pilot.lesson_edition e where e.id = $1::uuid`,
        [ed.id, randomUUID()],
      );
    } catch (e) {
      refusal = { constraint: (e as { constraint?: string }).constraint, code: (e as { code?: string }).code };
    } finally {
      await c.query("rollback").catch(() => undefined);
      await c.end();
    }
    expect(refusal).toEqual({ constraint: "lesson_edition_learning_day", code: "23514" });

    const counts = (
      await fx<Record<string, number>>(
        t.fixtureUrl,
        `select (select count(*)::int from teka_v2_pilot.lesson_attempt) as lesson_attempt, (select count(*)::int from teka_v2_pilot.lesson_attempt where state = 'completed') as completed,
                (select count(*)::int from teka_v2_pilot.lesson_attempt where state = 'in_progress') as in_progress, (select count(*)::int from teka_v2_pilot.attempt_event) as attempt_event,
                (select count(*)::int from teka_v2.child_grade_enrollment) as v2_enrollment, (select count(*)::int from teka_v2_pilot.lesson_edition where lesson_key = 'p06c-dimanche') as sunday_editions`,
      )
    )[0]!;
    expect(counts.completed).toBe(1);
    expect(counts.in_progress).toBe(1);
    expect(counts.sunday_editions).toBe(0);
    writeFileSync(
      OUT("v2"),
      JSON.stringify({ phase: "v2", via: "real route handlers in process as teka_app", editionId: ed.id, editionDate: ed.assignment_date, learningDayRefusal: { date: "2026-12-06", ...refusal }, counts }) + "\n",
    );
    await t.drop();
  }, 600_000);
});
