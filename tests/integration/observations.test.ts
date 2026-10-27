/**
 * Phase 3C.3 observations and corrections on real PostgreSQL 17, through the REAL route
 * handlers (helpers/learning.ts) and raw SQL as the RESTRICTED runtime role teka_app (own
 * disposable database). Labelled privileged fixtures only arrange or read ground truth
 * (helpers/learning.ts fx, fixture DML proving the key backstops); they never decide an
 * authorisation assertion.
 *
 * Covered: owner items 15-18 and 24, 1/4/5/6/8/21/22/25 on the observation table, dates
 * (real UTC ingestion vs observedOn, 14-day inclusive window, future, same/next day, before
 * joining Teka, session rule unchanged), the pedagogical guards (independent dimensions,
 * French answer, authentic setting incl. SR-COLL), the 280-code-point note (API = SQL), the
 * correction chain (fork 409, two adults under a lock barrier, semantic replay, cross-child /
 * cross-household / cross-competency, back-dated, retraction without resurrection, PS -> GS),
 * history with links and pagination, and C3-R41: a recorder of one child gets the SAME
 * pre-constraint refusal (42501) for a hidden child's referenced state, whatever that state
 * (slot done or not, target superseded or not), with nothing written.
 *
 * Privacy (R10): every response is registered (observationId, links, note, cursor) before any
 * assertion; notes and names a test creates are registered with registerPrivate FIRST.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDbHandle } from "@/server/db/client";
import { withRequestContext } from "@/server/db/context";
import { effectiveObservationsAsOf } from "@/server/services/observations";
import { adult, api, body, buildWorld, child, dropWorld, fingerprint, fx, lessonRef, problemCode, TODAY, unchanged, type Adult, type World } from "./helpers/learning";
import { enrol, mfaSignIn, staffAdult } from "./helpers/mfa";
import { holdLock, waitForLockWaiters } from "./helpers/race";
import { failsWith, rowCount, rows, setContext } from "./helpers/rls";
import { fixtureGrant } from "./helpers/scenario";
import { registerPrivate } from "./helpers/secrets";
import type { SessionClosed, SessionStarted } from "@/shared/contracts/learning";
import { codePoints, type ObservationHistory, type ObservationRecorded } from "@/shared/contracts/observation";

let w: World;
let app: pg.Client;
type Comp = { id: string; rev: string; level: "PS" | "GS"; lg: boolean; cg: boolean };
const C: Record<"plainPS" | "lngPS" | "ctxPS" | "plainGS", Comp> = {} as never;

beforeAll(async () => {
  w = await buildWorld("observe");
  app = new pg.Client({ connectionString: w.t.appUrl });
  await app.connect();
  const pick = async (where: string): Promise<Comp> =>
    (
      await fx<Comp>(
        w.t,
        `select c.id, c.curriculum_revision_id as rev, c.level, c.language_guard as lg, c.context_guard as cg
           from competency c join curriculum_revision r on r.id = c.curriculum_revision_id and r.sealed and r.academic_year_id = '2026-2027'
          where ${where} order by c.source_position limit 1`,
      )
    )[0]!;
  C.plainPS = await pick("c.level = 'PS' and not c.language_guard and not c.context_guard");
  C.lngPS = await pick("c.level = 'PS' and c.language_guard and not c.context_guard");
  C.ctxPS = await pick("c.level = 'PS' and c.context_guard and not c.language_guard");
  C.plainGS = await pick("c.level = 'GS' and not c.language_guard and not c.context_guard");
});
afterAll(async () => {
  await app?.end();
  await dropWorld(w);
});

const ids = (a: Adult) => ({ userId: a.actor.userId, sessionId: a.actor.sessionId });

/** A fresh PS/GS child of household A with a 'record' grant for the recording caregiver. */
async function kid(name: string, level: "PS" | "GS" = "PS"): Promise<string> {
  const k = await child(w, w.ownerA, w.hidA, name, level);
  await fixtureGrant(w.t, w.hidA, w.membership.careRecord, k, "record", w.ownerA.actor.userId);
  return k;
}

const ob = (competencyId: string, over: Record<string, unknown> = {}) => ({
  competencyId,
  observedOn: TODAY,
  kind: "spontaneous",
  concept: "developing",
  comprehension: "understood",
  production: "words",
  help: "prompted",
  evidenceScope: "home",
  ...over,
});

async function recorded(r: Response, status = 201): Promise<ObservationRecorded> {
  expect(r.status).toBe(status);
  const b = await body<ObservationRecorded>(r);
  registerPrivate(b.observationId);
  return b;
}

async function started(a: Adult, k: string, date: string, level: "PS" | "GS" = "PS"): Promise<string> {
  const r = await api.start(a, k, { plannedLesson: lessonRef(level, date), actualDate: date });
  expect(r.status).toBe(201);
  return (await body<SessionStarted>(r)).sessionId;
}

const childVersion = async (k: string) => (await fx<{ v: number }>(w.t, "select version as v from child_profile where id = $1", [k]))[0]!.v;
const obsCount = async (k: string) => (await fx<{ n: number }>(w.t, "select count(*)::int as n from observation where child_id = $1", [k]))[0]!.n;

const INSERT_OBS = `insert into observation (household_id, child_id, curriculum_revision_id, competency_id, competency_level, language_guard, context_guard, kind, session_id,
  observed_on, concept, comprehension, production, help, evidence_scope, note, supersedes_observation_id, recorded_by_user_id)
  values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'developing', 'understood', 'words', 'prompted', 'home', $11, $12, $13)`;
function rawObs(o: { hid: string; cid: string; comp: Comp; by: string; kind?: string; session?: string | null; on?: string; note?: string | null; supersedes?: string | null }): unknown[] {
  return [o.hid, o.cid, o.comp.rev, o.comp.id, o.comp.level, o.comp.lg, o.comp.cg, o.kind ?? (o.session ? "lesson" : "spontaneous"), o.session ?? null, o.on ?? TODAY, o.note ?? null, o.supersedes ?? null, o.by];
}

/** A statement on the labelled privileged fixture connection, always rolled back: "code:constraint" or "inserted". */
async function fixtureOutcome(statement: string, params: unknown[]): Promise<string> {
  const c = new pg.Client({ connectionString: w.t.fixtureUrl });
  await c.connect();
  try {
    await c.query("begin");
    await c.query(statement, params);
    return "inserted";
  } catch (e) {
    return `${(e as { code?: string }).code}:${(e as { constraint?: string }).constraint}`;
  } finally {
    await c.query("rollback").catch(() => undefined);
    await c.end();
  }
}

describe("recording: dates, real ingestion clock, replay (owner item 15)", () => {
  it("a spontaneous observation: 201 with a NAMED observationId (no bare id), real UTC recordedAt distinct from observedOn; same key replays, another body is 409", async () => {
    const k = await kid("Aurélienne");
    const key = randomUUID();
    const before = Date.now();
    const r = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-20" }), key));
    expect(Object.keys(r).sort()).toEqual(["childId", "competencyId", "curriculumRevisionId", "observationId", "observedOn", "recordedAt", "supersedesObservationId"]);
    expect(r).toMatchObject({ competencyId: C.plainPS.id, curriculumRevisionId: C.plainPS.rev, observedOn: "2026-10-20", supersedesObservationId: null });
    // Ingestion is the REAL database clock (UTC), never the fixed business date.
    expect(Math.abs(Date.parse(r.recordedAt) - before)).toBeLessThan(10 * 60_000);
    expect(r.recordedAt.endsWith("Z")).toBe(true);
    const row = (await fx<{ by: string; on: string }>(w.t, "select recorded_by_user_id::text as by, observed_on::text as on from observation where id = $1", [r.observationId]))[0]!;
    expect(row).toEqual({ by: w.ownerA.actor.userId, on: "2026-10-20" });
    await unchanged(w.t, async () => {
      const again = await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-20" }), key);
      expect(again.status).toBe(201);
      expect(again.headers.get("idempotent-replay")).toBe("true");
      expect((await body<ObservationRecorded>(again)).observationId).toBe(r.observationId);
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-21" }), key))).toEqual({ status: 409, code: "idempotency_key_reused" });
    });
  });

  it("the 14-day window is inclusive and independent of the enrollment opening; future and day 15 are refused; same-day and next-day records are ordinary", async () => {
    const k = await kid("Bérangère");
    // Enrollment opened on 2026-10-12 (OPENED): an observation of 2026-10-09 (today - 14) is accepted.
    await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-09" })));
    await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-10" })));
    await unchanged(w.t, async () => {
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-08" })))).toEqual({ status: 422, code: "observed_on_out_of_window" });
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-24" })))).toEqual({ status: 422, code: "observed_on_in_future" });
      // The SESSION rule is unchanged: a session cannot be started before the enrollment opened.
      expect(await problemCode(await api.start(w.ownerA, k, { plannedLesson: lessonRef("PS", "2026-10-13"), actualDate: "2026-10-10" }))).toEqual({ status: 422, code: "actual_date_out_of_window" });
    });
    // No spacing gate: the same competency yesterday and today, by two adults.
    await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-22" })));
    await recorded(await api.observe(w.careRecord, k, ob(C.plainPS.id, { observedOn: TODAY })));
    await recorded(await api.observe(w.careRecord, k, ob(C.plainPS.id, { observedOn: TODAY, concept: "demonstrated" })));
    expect(await obsCount(k)).toBe(5);
    // SQL agrees with the API on every bound (teka_app, own transaction, rolled back).
    const raw = (on: string) => rawObs({ hid: w.hidA, cid: k, comp: C.plainPS, by: w.ownerA.actor.userId, on });
    expect(await failsWith(app, ids(w.ownerA), INSERT_OBS, raw("2026-10-08"))).toBe("23514");
    expect(await failsWith(app, ids(w.ownerA), INSERT_OBS, raw("2026-10-24"))).toBe("23514");
  });
});

describe("pedagogical guards on independent dimensions (owner item 18)", () => {
  it("at least one dimension observed; a language objective is demonstrated only with a French answer; a non-language concept is never lowered by an English answer", async () => {
    const k = await kid("Clémence-Ange");
    await unchanged(w.t, async () => {
      const none = { concept: "not_observed", comprehension: "not_observed", production: "not_observed", help: "not_observed" };
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.plainPS.id, none)))).toEqual({ status: 422, code: "all_not_observed" });
      for (const production of ["english_mixed", "non_verbal", "not_observed"]) {
        expect(await problemCode(await api.observe(w.ownerA, k, ob(C.lngPS.id, { concept: "demonstrated", production })))).toEqual({ status: 422, code: "language_objective_needs_french_answer" });
      }
    });
    await recorded(await api.observe(w.ownerA, k, ob(C.lngPS.id, { concept: "demonstrated", production: "words" })));
    await recorded(await api.observe(w.ownerA, k, ob(C.lngPS.id, { concept: "developing", production: "english_mixed", comprehension: "needed_english_gist" })));
    const plain = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { concept: "demonstrated", production: "english_mixed", comprehension: "needed_english_gist" })));
    // Stored as given: the concept is not derived from the production value.
    expect(await fx(w.t, "select concept, production from observation where id = $1", [plain.observationId])).toEqual([{ concept: "demonstrated", production: "english_mixed" }]);
  });

  it("a context-limited objective (explicit flag or SR-COLL, incl. TK-GSB-ART-SPE-03) is demonstrated only with authentic evidence", async () => {
    expect(await fx(w.t, "select bool_and(context_guard) as all_guarded, count(*)::int as n from competency where id = 'TK-GSB-ART-SPE-03'")).toEqual([{ all_guarded: true, n: 1 }]);
    const k = await kid("Domitille");
    await unchanged(w.t, async () => {
      for (const evidenceScope of ["home", "home_preparatory"]) {
        expect(await problemCode(await api.observe(w.ownerA, k, ob(C.ctxPS.id, { concept: "demonstrated", evidenceScope })))).toEqual({ status: 422, code: "context_limited_needs_authentic_setting" });
      }
    });
    await recorded(await api.observe(w.ownerA, k, ob(C.ctxPS.id, { concept: "demonstrated", evidenceScope: "authentic" })));
    await recorded(await api.observe(w.ownerA, k, ob(C.ctxPS.id, { concept: "developing", evidenceScope: "home_preparatory" })));
    // The SQL CHECKs back both guards for direct runtime writes.
    const raw = rawObs({ hid: w.hidA, cid: k, comp: C.ctxPS, by: w.ownerA.actor.userId });
    expect(await failsWith(app, ids(w.ownerA), INSERT_OBS.replace("'developing'", "'demonstrated'"), raw)).toBe("23514");
    const lng = rawObs({ hid: w.hidA, cid: k, comp: C.lngPS, by: w.ownerA.actor.userId });
    expect(await failsWith(app, ids(w.ownerA), INSERT_OBS.replace("'developing'", "'demonstrated'").replace("'words'", "'english_mixed'"), lng)).toBe("23514");
  });

  it("a competency of another level, an unknown competency, and a session that is not this child's lesson are refused", async () => {
    const k = await kid("Eulalie-Rose");
    const sib = await kid("Faustine-Lou");
    const sibSession = await started(w.ownerA, sib, "2026-10-21");
    registerPrivate(sibSession);
    const own = await started(w.ownerA, k, "2026-10-21");
    registerPrivate(own);
    await unchanged(w.t, async () => {
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.plainGS.id)))).toEqual({ status: 422, code: "competency_not_available" });
      expect(await problemCode(await api.observe(w.ownerA, k, ob("TK-PS-ZZZ-NOPE-99")))).toEqual({ status: 422, code: "competency_not_available" });
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.plainPS.id, { kind: "spontaneous", sessionId: own })))).toEqual({ status: 422, code: "observation_session_invalid" });
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.plainPS.id, { kind: "lesson", sessionId: sibSession })))).toEqual({ status: 422, code: "observation_session_invalid" });
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.plainPS.id, { kind: "lesson", sessionId: randomUUID() })))).toEqual({ status: 422, code: "observation_session_invalid" });
    });
    await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { kind: "lesson", sessionId: own, observedOn: "2026-10-21" })));
  });
});

describe("the private note: 280 Unicode code points in the API and in SQL", () => {
  it("280 code points with characters outside the BMP are accepted and stored whole; 281 is refused by both; CRLF and edges are normalised; blank is no note", async () => {
    const k = await kid("Gwladys-Ève");
    const hex = randomBytes(6).toString("hex");
    const head = `Note fictive ${hex} — l’élève dit « matondo » 🙂`;
    const n280 = head + "é".repeat(280 - codePoints(head));
    const emoji280 = "🙂".repeat(279) + hex.slice(0, 1);
    const n281 = `${n280}x`;
    const crlf = `  Première ligne fictive ${hex}\r\nDeuxième ligne fictive  `;
    const normalised = `Première ligne fictive ${hex}\nDeuxième ligne fictive`;
    for (const v of [n280, emoji280, n281, crlf, normalised]) registerPrivate(v);
    expect([codePoints(n280), codePoints(emoji280), emoji280.length, codePoints(n281)]).toEqual([280, 280, 559, 281]);
    const a = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { note: n280 })));
    const b = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { note: emoji280 })));
    const c = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { note: crlf })));
    const d = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { note: "   \n  " })));
    const stored = await fx<{ id: string; same: boolean; n: number | null; isnull: boolean }>(
      w.t,
      "select id::text as id, note = any($2::text[]) as same, char_length(note) as n, note is null as isnull from observation where id = any($1::uuid[]) order by recorded_at",
      [[a.observationId, b.observationId, c.observationId, d.observationId], [n280, emoji280, normalised]],
    );
    expect(stored.map((x) => [x.same, x.n, x.isnull])).toEqual([
      [true, 280, false],
      [true, 280, false],
      [true, codePoints(normalised), false],
      [null, null, true],
    ]);
    await unchanged(w.t, async () => {
      const r = await api.observe(w.ownerA, k, ob(C.plainPS.id, { note: n281 }));
      expect(r.status).toBe(422);
      expect(((await body<{ errors: { field: string; code: string }[] }>(r)).errors ?? []).map((e) => e.code)).toEqual(["note_too_long"]);
      const ctl = await api.observe(w.ownerA, k, ob(C.plainPS.id, { note: `Note fictive ${hex}\u0007` }));
      expect(ctl.status).toBe(422);
    });
    expect(await failsWith(app, ids(w.ownerA), INSERT_OBS, rawObs({ hid: w.hidA, cid: k, comp: C.plainPS, by: w.ownerA.actor.userId, note: n281 }))).toBe("23514");
    expect(await rowCount(app, ids(w.ownerA), INSERT_OBS, rawObs({ hid: w.hidA, cid: k, comp: C.plainPS, by: w.ownerA.actor.userId, note: emoji280 }))).toBe(1);
  });
});

describe("authorisation (owner items 1, 4, 5, 6, 8, 25)", () => {
  it("record caregiver writes for its granted child only; read-only caregiver 403; no grant, another household, a staff role alone: 404 like an unknown child; nothing written", async () => {
    await recorded(await api.observe(w.careRecord, w.psA, ob(C.plainPS.id)));
    const unknown = randomUUID();
    await unchanged(w.t, async () => {
      expect(await problemCode(await api.observe(w.careRead, w.psA, ob(C.plainPS.id)))).toEqual({ status: 403, code: "forbidden" });
      expect(await problemCode(await api.observe(w.careRecord, w.psB, ob(C.plainPS.id)))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.observe(w.careNone, w.psA, ob(C.plainPS.id)))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.observe(w.ownerB, w.psA, ob(C.plainPS.id)))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.observe(w.ownerB, unknown, ob(C.plainPS.id)))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.observations(w.careNone, w.psA))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.observations(w.ownerB, w.psA))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.observations(w.careRecord, w.psB))).toEqual({ status: 404, code: "not_found" });
      expect((await api.observations(w.careRead, w.psA)).status).toBe(200);
    });
    const staff = await staffAdult(w.h, w.t, "observe.staff");
    const { secret } = await enrol(w.h, staff);
    const { res, cookie } = await mfaSignIn(w.h, staff.email, secret, 1);
    expect(res.status).toBe(200);
    const s = { cookie, actor: { userId: staff.userId } } as never;
    await unchanged(w.t, async () => {
      expect(await problemCode(await api.observe(s, w.psA, ob(C.plainPS.id)))).toEqual({ status: 404, code: "not_found" });
      expect(await problemCode(await api.observations(s, w.psA))).toEqual({ status: 404, code: "not_found" });
    });
  });

  it("an archived child receives no new record nor correction until restored; its history stays readable", async () => {
    const k = await kid("Hortense-Lia");
    const o = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id)));
    expect((await api.archive(w.ownerA, k, await childVersion(k))).status).toBe(200);
    await unchanged(w.t, async () => {
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.plainPS.id)))).toEqual({ status: 409, code: "child_archived" });
      expect(await problemCode(await api.observe(w.careRecord, k, ob(C.plainPS.id, { supersedesObservationId: o.observationId })))).toEqual({ status: 409, code: "child_archived" });
      const h = await api.observations(w.ownerA, k);
      expect(h.status).toBe(200);
      expect((await body<ObservationHistory>(h)).totalRecords).toBe(1);
    });
    expect((await api.restore(w.ownerA, k, await childVersion(k))).status).toBe(200);
    await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { supersedesObservationId: o.observationId })));
  });

  it("24: completing a lesson creates ZERO observations", async () => {
    const k = await kid("Isaure-Mai");
    const sid = await started(w.ownerA, k, TODAY);
    registerPrivate(sid);
    const lesson = (await fx<{ n: number }>(w.t, "select activity_count as n from learning_session where id = $1", [sid]))[0]!.n;
    for (let i = 1; i <= lesson; i++) expect((await api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: i, actualDate: TODAY })).status).toBe(201);
    const v = (await fx<{ v: number }>(w.t, "select version as v from learning_session where id = $1", [sid]))[0]!.v;
    const before = await fx<{ n: number }>(w.t, "select count(*)::int as n from observation");
    const r = await api.complete(w.ownerA, sid, { actualDate: TODAY, selfReportedMinutes: 30, expectedVersion: v });
    expect(r.status).toBe(200);
    expect(await body<SessionClosed>(r)).toMatchObject({ status: "completed", observationsCreated: 0 });
    expect(await fx(w.t, "select count(*)::int as n from observation")).toEqual(before);
    expect(await obsCount(k)).toBe(0);
  });
});

describe("corrections: append-only chains (owner items 16, 17)", () => {
  it("a correction is a new linked record; the target is superseded once (fork 409); the chain grows from its head; history shows both links", async () => {
    const k = await kid("Joséphine-Ly");
    const a = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-20" })));
    const b = await recorded(await api.observe(w.careRecord, k, ob(C.plainPS.id, { observedOn: "2026-10-21", concept: "demonstrated", supersedesObservationId: a.observationId })));
    expect(b.supersedesObservationId).toBe(a.observationId);
    await unchanged(w.t, async () => {
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.plainPS.id, { help: "independent", supersedesObservationId: a.observationId })))).toEqual({
        status: 409,
        code: "correction_target_already_superseded",
      });
    });
    const c = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-22", supersedesObservationId: b.observationId })));
    const h = await body<ObservationHistory>(await api.observations(w.careRecord, k));
    expect(h.totalRecords).toBe(3);
    const byId = new Map(h.observations.map((x) => [x.observationId, x]));
    expect(byId.get(a.observationId)).toMatchObject({ current: false, supersedes: null, supersededBy: { supersededByObservationId: b.observationId, observedOn: "2026-10-21" } });
    expect(byId.get(b.observationId)).toMatchObject({ current: false, supersedes: { supersedesObservationId: a.observationId, observedOn: "2026-10-20" }, supersededBy: { supersededByObservationId: c.observationId } });
    expect(byId.get(c.observationId)).toMatchObject({ current: true, supersedes: { supersedesObservationId: b.observationId }, supersededBy: null });
    // Append-only for the runtime role: no UPDATE, DELETE, TRUNCATE, nor a chosen id.
    for (const stmt of ["update observation set concept = 'demonstrated'", "delete from observation", "truncate observation"]) expect(await failsWith(app, ids(w.ownerA), stmt), stmt).toBe("42501");
    expect(
      await failsWith(
        app,
        ids(w.ownerA),
        INSERT_OBS.replace("(household_id,", "(id, household_id,").replace("values ($1,", "values (gen_random_uuid(), $1,"),
        rawObs({ hid: w.hidA, cid: k, comp: C.plainPS, by: w.ownerA.actor.userId }),
      ),
    ).toBe("42501");
    // A self link is a CHECK refusal even for a privileged writer that can name the id.
    const self = randomUUID();
    expect(
      await fixtureOutcome(INSERT_OBS.replace("(household_id,", "(id, household_id,").replace("values ($1,", `values ('${self}', $1,`), rawObs({ hid: w.hidA, cid: k, comp: C.plainPS, by: w.ownerA.actor.userId, supersedes: self })),
    ).toBe("23514:observation_not_self");
  });

  it("the same adult's identical correction under another key is a 200 replay (nothing written); another adult's identical correction is 409", async () => {
    const k = await kid("Kalinda-Rose");
    const a = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-20" })));
    const corr = ob(C.plainPS.id, { observedOn: "2026-10-20", help: "independent", supersedesObservationId: a.observationId });
    const b = await recorded(await api.observe(w.careRecord, k, corr));
    await unchanged(w.t, async () => {
      const again = await recorded(await api.observe(w.careRecord, k, corr), 200);
      expect(again).toMatchObject({ observationId: b.observationId, replayed: true, supersedesObservationId: a.observationId });
      expect(await problemCode(await api.observe(w.ownerA, k, corr))).toEqual({ status: 409, code: "correction_target_already_superseded" });
    });
  });

  it("a target of a sibling, of another household or unknown is the SAME 422 correction_other_child; another competency is 422; nothing written", async () => {
    const k = await kid("Laurentine");
    const sib = await kid("Mélisande");
    const mine = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id)));
    const sibling = await recorded(await api.observe(w.ownerA, sib, ob(C.plainPS.id)));
    const other = await recorded(await api.observe(w.ownerB, w.psOther, ob(C.plainPS.id)));
    await unchanged(w.t, async () => {
      for (const target of [sibling.observationId, other.observationId, randomUUID()]) {
        expect(await problemCode(await api.observe(w.ownerA, k, ob(C.plainPS.id, { supersedesObservationId: target })))).toEqual({ status: 422, code: "correction_other_child" });
      }
      expect(await problemCode(await api.observe(w.ownerB, w.psOther, ob(C.plainPS.id, { supersedesObservationId: mine.observationId })))).toEqual({ status: 422, code: "correction_other_child" });
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.lngPS.id, { supersedesObservationId: mine.observationId })))).toEqual({ status: 422, code: "correction_other_competency" });
    });
  });

  it("two adults correcting the same record at the same time (chain lock barrier): exactly one 201, the other 409; one correction row", async () => {
    const k = await kid("Noémie-Jade");
    const a = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id)));
    const held = await holdLock(w.t, "select pg_advisory_xact_lock(hashtextextended($1, 0))", [`teka.obs.v1:${w.hidA}:${k}:${C.plainPS.rev}:${C.plainPS.id}`]);
    const p1 = api.observe(w.ownerA, k, ob(C.plainPS.id, { help: "independent", supersedesObservationId: a.observationId }));
    const p2 = api.observe(w.careRecord, k, ob(C.plainPS.id, { help: "modelled", supersedesObservationId: a.observationId }));
    await waitForLockWaiters(w.t, 2);
    await held.release();
    const out = await Promise.all([p1, p2]);
    const codes = await Promise.all(out.map((r) => (r.status === 201 ? recorded(r).then(() => "201") : problemCode(r).then((p) => `${p.status}:${p.code}`))));
    expect(codes.sort()).toEqual(["201", "409:correction_target_already_superseded"]);
    expect(await fx(w.t, "select count(*)::int as n from observation where supersedes_observation_id = $1", [a.observationId])).toEqual([{ n: 1 }]);
  });

  it("a request whose own authentication session is revoked while it waits on the chain lock is 401; nothing written", async () => {
    const k = await kid("Odeline-Paz");
    const a = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id)));
    const solo = await adult(w.h, "observe.revoked");
    const m = (await fx<{ id: string }>(w.t, "insert into household_membership (household_id, user_id, role) values ($1, $2, 'caregiver') returning id::text as id", [w.hidA, solo.actor.userId]))[0]!.id;
    await fixtureGrant(w.t, w.hidA, m, k, "record", w.ownerA.actor.userId);
    const held = await holdLock(w.t, "select pg_advisory_xact_lock(hashtextextended($1, 0))", [`teka.obs.v1:${w.hidA}:${k}:${C.plainPS.rev}:${C.plainPS.id}`]);
    const pending = api.observe(solo, k, ob(C.plainPS.id, { help: "independent", supersedesObservationId: a.observationId }));
    await waitForLockWaiters(w.t, 1);
    await fx(w.t, "delete from auth_session where id = $1", [solo.actor.sessionId]);
    const before = await fingerprint(w.t);
    await held.release();
    expect(await problemCode(await pending)).toEqual({ status: 401, code: "unauthenticated" });
    expect(await fingerprint(w.t)).toEqual(before);
  });

  it("back-dated correction and retraction: the correction may predate its target; a superseded value never resurrects; other chains stay effective", async () => {
    const k = await kid("Pétronille");
    const a = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-20", concept: "demonstrated" })));
    // Retract the concept (not_observed) and date the correction BEFORE its target (a real date fix).
    const b = await recorded(
      await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-16", concept: "not_observed", help: "independent", supersedesObservationId: a.observationId })),
    );
    const other = await recorded(await api.observe(w.ownerA, k, ob(C.lngPS.id, { observedOn: "2026-10-19", concept: "developing" })));
    const handle = createDbHandle(w.t.appUrl, 1);
    try {
      const asOf = (d: string) => withRequestContext(handle.db, { sessionId: w.ownerA.actor.sessionId, userId: w.ownerA.actor.userId }, (tx) => effectiveObservationsAsOf(tx, w.hidA, k, d));
      const end = await asOf("2026-10-31");
      expect(end.map((x) => x.id).sort()).toEqual([b.observationId, other.observationId].sort());
      // Per-dimension: the concept of this competency has NO effective observed value (the old 'demonstrated' does not come back).
      expect(end.filter((x) => x.competency_id === C.plainPS.id && x.concept !== "not_observed")).toEqual([]);
      expect(end.filter((x) => x.competency_id === C.plainPS.id && x.help !== "not_observed").map((x) => x.id)).toEqual([b.observationId]);
      // A correction dated on or before the end still supersedes, even when dated before its target.
      expect((await asOf("2026-10-20")).map((x) => x.id)).toEqual([b.observationId, other.observationId]);
      expect((await asOf("2026-10-17")).map((x) => x.id)).toEqual([b.observationId]);
      expect(await asOf("2026-10-15")).toEqual([]);
    } finally {
      await handle.pool.end();
    }
    const h = await body<ObservationHistory>(await api.observations(w.ownerA, k, `?competencyId=${C.plainPS.id}`));
    // Newest observation date first; the links follow the chain, not the dates.
    expect(h.observations.map((x) => [x.observationId, x.current])).toEqual([
      [a.observationId, false],
      [b.observationId, true],
    ]);
  });

  it("C3-ASOF-CORRECTION-DATE: a record is effective as of a date unless a correction DATED on or before it supersedes it (before / on / after the correction day); the retraction never resurrects", async () => {
    const k = await kid("Séraphine");
    const t = await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-22", concept: "demonstrated", production: "words", help: "prompted" })));
    // Corrected the NEXT day: concept and production retracted to not_observed, help changed.
    const c = await recorded(
      await api.observe(
        w.ownerA,
        k,
        ob(C.plainPS.id, { observedOn: "2026-10-23", concept: "not_observed", comprehension: "needed_model", production: "not_observed", help: "independent", supersedesObservationId: t.observationId }),
      ),
    );
    const handle = createDbHandle(w.t.appUrl, 1);
    try {
      const asOf = (d: string) => withRequestContext(handle.db, ids(w.ownerA), (tx) => effectiveObservationsAsOf(tx, w.hidA, k, d));
      const dims = (rs: Awaited<ReturnType<typeof asOf>>) => rs.map((x) => [x.id, x.concept, x.comprehension, x.production, x.help]);
      // Independent reference SQL (STATS: c.observed_on <= end), same restricted role and context.
      const reference = (d: string) =>
        rows<{ id: string }>(
          app,
          ids(w.ownerA),
          `select o.id::text as id from observation o
            where o.child_id = $1 and o.observed_on <= $2::date
              and not exists (select 1 from observation c where c.supersedes_observation_id = o.id and c.observed_on <= $2::date)
            order by o.observed_on, o.recorded_at, o.id`,
          [k, d],
        );
      for (const d of ["2026-10-21", "2026-10-22", "2026-10-23", "2026-10-31"]) expect((await asOf(d)).map((x) => x.id), d).toEqual((await reference(d)).map((x) => x.id));
      // Before the target: nothing.
      expect(await asOf("2026-10-21")).toEqual([]);
      // On the target day, before the correction day: the target is effective (C10-C12 concept, C13 help of that period).
      expect(dims(await asOf("2026-10-22"))).toEqual([[t.observationId, "demonstrated", "understood", "words", "prompted"]]);
      // On and after the correction day: only the correction; no effective observed concept or production for this competency.
      for (const d of ["2026-10-23", "2026-10-31"]) {
        const end = await asOf(d);
        expect(dims(end), d).toEqual([[c.observationId, "not_observed", "needed_model", "not_observed", "independent"]]);
        expect(end.filter((x) => x.concept !== "not_observed" || x.production !== "not_observed"), d).toEqual([]);
      }
    } finally {
      await handle.pool.end();
    }
  });

  it("PS -> GS: an earlier PS record (lesson-linked, with a note) stays correctable, even dated before the GS enrollment; a NEW PS record is refused", async () => {
    const k = await kid("Quitterie");
    const sid = await started(w.ownerA, k, "2026-10-21");
    registerPrivate(sid);
    const note = `Note de séance fictive ${randomBytes(6).toString("hex")}`;
    registerPrivate(note);
    const a = await recorded(await api.observe(w.careRecord, k, ob(C.plainPS.id, { kind: "lesson", sessionId: sid, observedOn: "2026-10-21", note })));
    expect((await api.enroll(w.ownerA, k, { level: "GS", academicYear: "2026-2027", startDate: null, expectedVersion: await childVersion(k) })).status).toBe(201);
    await unchanged(w.t, async () => {
      expect(await problemCode(await api.observe(w.ownerA, k, ob(C.plainPS.id)))).toEqual({ status: 422, code: "competency_not_available" });
    });
    await recorded(await api.observe(w.ownerA, k, ob(C.plainGS.id)));
    const fix = await recorded(
      await api.observe(w.careRecord, k, ob(C.plainPS.id, { kind: "lesson", sessionId: sid, observedOn: "2026-10-15", concept: "demonstrated", note, supersedesObservationId: a.observationId })),
    );
    expect(fix).toMatchObject({ competencyId: C.plainPS.id, observedOn: "2026-10-15", supersedesObservationId: a.observationId });
    const h = await body<ObservationHistory>(await api.observations(w.ownerA, k));
    expect(h.observations.find((x) => x.observationId === fix.observationId)).toMatchObject({ competencyLevel: "PS", sessionId: sid, current: true });
    expect(h.observations.find((x) => x.observationId === a.observationId)).toMatchObject({ competencyLevel: "PS", current: false });
  });
});

describe("history: complete, immutable, paginated without silent truncation", () => {
  it("pages of `limit`, an opaque cursor, totalRecords over all pages, no overlap; invalid parameters are 422", async () => {
    const k = await kid("Rosalinde");
    const made: string[] = [];
    for (const d of ["2026-10-19", "2026-10-20", "2026-10-21"]) made.push((await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: d })))).observationId);
    const p1 = await body<ObservationHistory>(await api.observations(w.ownerA, k, "?limit=2"));
    expect([p1.observations.length, p1.totalRecords, typeof p1.nextCursor]).toEqual([2, 3, "string"]);
    const p2 = await body<ObservationHistory>(await api.observations(w.ownerA, k, `?limit=2&cursor=${p1.nextCursor}`));
    expect([p2.observations.length, p2.totalRecords, p2.nextCursor]).toEqual([1, 3, null]);
    expect([...p1.observations, ...p2.observations].map((x) => x.observationId)).toEqual([...made].reverse());
    const ranged = await body<ObservationHistory>(await api.observations(w.ownerA, k, "?from=2026-10-20&to=2026-10-20"));
    expect(ranged.observations.map((x) => x.observationId)).toEqual([made[1]]);
    for (const q of ["?limit=0", "?limit=51", "?from=2026-02-30", "?cursor=bm9wZQ", "?competencyId=x"]) expect((await api.observations(w.ownerA, k, q)).status, q).toBe(422);
  });

  const fieldError = async (r: Response) => {
    const b = await body<{ code: string; errors?: { field: string; code: string }[] }>(r);
    return { status: r.status, code: b.code, errors: b.errors };
  };

  it("C3-CURSOR-CALENDAR-VALIDATION: hand-crafted cursors with impossible or year-0000 dates are 422 invalid_cursor before any SQL; zero-year and inverted bounds are 422; a zero-year lesson is 404; nothing written", async () => {
    const k = await kid("Théodora");
    await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-21" })));
    const i = randomUUID();
    registerPrivate(i);
    const craft = (o: string, r: string) => {
      const c = Buffer.from(JSON.stringify([o, r, i]), "utf8").toString("base64url");
      registerPrivate(c);
      return c;
    };
    const r = "2026-10-21T10:00:00.123456Z";
    const crafted = {
      observedDay: craft("2026-02-30", r),
      observedMonth: craft("2026-13-01", r),
      observedYear0: craft("0000-01-01", r),
      recordedDay: craft("2026-10-21", "2026-02-30T10:00:00.123456Z"),
      recordedMonth: craft("2026-10-21", "2026-13-01T10:00:00.123456Z"),
      recordedHour: craft("2026-10-21", "2026-10-21T25:00:00.123456Z"),
      recordedMinute: craft("2026-10-21", "2026-10-21T10:60:00.123456Z"),
      recordedSecond: craft("2026-10-21", "2026-10-21T10:00:60.123456Z"),
      recordedYear0: craft("2026-10-21", "0000-01-01T00:00:00.000000Z"),
    };
    const invalid = (field: string, code: string) => ({ status: 422, code: "validation_failed", errors: [{ field, code }] });
    await unchanged(w.t, async () => {
      for (const [name, c] of Object.entries(crafted)) expect(await fieldError(await api.observations(w.ownerA, k, `?cursor=${c}`)), name).toEqual(invalid("cursor", "invalid_cursor"));
      // A well-formed crafted cursor is an ordinary (empty) page: the check is not over-strict.
      const ok = await api.observations(w.ownerA, k, `?cursor=${craft("2026-10-20", r)}`);
      expect(ok.status).toBe(200);
      expect((await body<ObservationHistory>(ok)).observations).toEqual([]);
      for (const route of ["observations", "sessions"] as const) {
        const get = (q: string) => api[route](w.ownerA, k, q);
        expect(await fieldError(await get("?from=0000-01-01")), route).toEqual(invalid("from", "invalid_date"));
        expect(await fieldError(await get("?to=0000-12-31")), route).toEqual(invalid("to", "invalid_date"));
        expect(await fieldError(await get("?from=2026-02-30")), route).toEqual(invalid("from", "invalid_date"));
        expect(await fieldError(await get("?from=2026-10-22&to=2026-10-21")), route).toEqual(invalid("to", "invalid_range"));
        expect((await get("?from=0001-01-01&to=9999-12-31")).status, route).toBe(200);
        expect((await get("?from=2026-10-21&to=2026-10-21")).status, route).toBe(200);
      }
      for (const lv of ["PS", "GS"]) expect(await problemCode(await api.lesson(w.ownerA, lv, "0000-01-01")), lv).toEqual({ status: 404, code: "lesson_not_available" });
    });
  });

  it("records tied to the microsecond (same day, same recorded_at) and records microseconds apart paginate at every page size with no duplicate and no gap", async () => {
    const k = await kid("Ursule");
    // One statement: the four rows share statement_timestamp() exactly; the id breaks the tie.
    const tie = `insert into observation (household_id, child_id, curriculum_revision_id, competency_id, competency_level, language_guard, context_guard, kind, observed_on,
                                          concept, comprehension, production, help, evidence_scope, recorded_by_user_id)
                 select $1, $2, $3, $4, $5, $6, $7, 'spontaneous', '2026-10-21', 'developing', 'understood', 'words', 'prompted', 'home', $8 from generate_series(1, 4)`;
    expect(await rowCount(app, ids(w.ownerA), tie, [w.hidA, k, C.plainPS.rev, C.plainPS.id, C.plainPS.level, C.plainPS.lg, C.plainPS.cg, w.ownerA.actor.userId])).toBe(4);
    for (let n = 0; n < 3; n++) await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-21" })));
    await recorded(await api.observe(w.ownerA, k, ob(C.plainPS.id, { observedOn: "2026-10-20" })));
    const expected = await fx<{ id: string; at: string }>(
      w.t,
      `select id::text as id, to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') as at from observation where child_id = $1
        order by observed_on desc, recorded_at desc, id desc`,
      [k],
    );
    for (const x of expected) registerPrivate(x.id);
    expect(expected).toHaveLength(8);
    expect(new Set(expected.slice(0, 7).map((x) => x.at)).size).toBeLessThan(7); // the exact microsecond tie exists
    for (const limit of [1, 2, 3, 5, 8]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const res = await api.observations(w.ownerA, k, `?limit=${limit}${cursor ? `&cursor=${cursor}` : ""}`);
        expect(res.status).toBe(200);
        const page: ObservationHistory = await body<ObservationHistory>(res);
        if (page.nextCursor) registerPrivate(page.nextCursor);
        expect(page.totalRecords).toBe(8);
        seen.push(...page.observations.map((x) => x.observationId));
        cursor = page.nextCursor;
        pages++;
      } while (cursor && pages < 20);
      expect(seen, `limit ${limit}`).toEqual(expected.map((x) => x.id));
      expect(pages, `limit ${limit}`).toBe(Math.ceil(8 / limit));
    }
  });
});

describe("C3-R41: private references are refused BEFORE any key (restricted runtime SQL)", () => {
  const EVENT = `insert into activity_event (household_id, child_id, session_id, planned_lesson_revision_id, kind, activity_index, actual_local_date, recorded_by_user_id)
                 values ($1, $2, $3, $4, $5, $6, $7, $8)`;
  let hidden: { sid: string; rev: string };
  let otherHh: { sid: string; rev: string };
  let ownKid: string;
  let own: { sid: string; rev: string };

  beforeAll(async () => {
    // The hidden child: psB (household A), NO grant for the recording caregiver; a partial session: slot 1 done, slot 2 not.
    const sid = await started(w.ownerA, w.psB, "2026-10-21");
    registerPrivate(sid);
    expect((await api.event(w.ownerA, sid, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-21" })).status).toBe(201);
    const v = (await fx<{ v: number }>(w.t, "select version as v from learning_session where id = $1", [sid]))[0]!.v;
    expect((await api.complete(w.ownerA, sid, { actualDate: "2026-10-21", selfReportedMinutes: null, expectedVersion: v })).status).toBe(200);
    hidden = { sid, rev: (await fx<{ rev: string }>(w.t, "select planned_lesson_revision_id::text as rev from learning_session where id = $1", [sid]))[0]!.rev };
    const osid = await started(w.ownerB, w.psOther, "2026-10-21");
    registerPrivate(osid);
    expect((await api.event(w.ownerB, osid, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-21" })).status).toBe(201);
    otherHh = { sid: osid, rev: (await fx<{ rev: string }>(w.t, "select planned_lesson_revision_id::text as rev from learning_session where id = $1", [osid]))[0]!.rev };
    ownKid = await kid("Sidonie-Ève");
    const s = await started(w.careRecord, ownKid, "2026-10-21");
    registerPrivate(s);
    expect((await api.event(w.careRecord, s, { kind: "activity_done", activityIndex: 1, actualDate: "2026-10-21" })).status).toBe(201);
    own = { sid: s, rev: (await fx<{ rev: string }>(w.t, "select planned_lesson_revision_id::text as rev from learning_session where id = $1", [s]))[0]!.rev };
    // The route already hides the session from this caregiver.
    expect(await problemCode(await api.session(w.careRecord, sid))).toEqual({ status: 404, code: "not_found" });
  });

  it("activity_event: a recorder of child A naming child B's session gets 42501 whether B's slot is done or not (was 23505 / 23503); same for start/close keys and another household", async () => {
    const by = w.careRecord.actor.userId;
    const before = await fingerprint(w.t);
    const forged = (target: { sid: string; rev: string }, kind: string, slot: number | null) => [w.hidA, ownKid, target.sid, target.rev, kind, slot, "2026-10-21", by];
    const outcomes = {
      doneSlot: await failsWith(app, ids(w.careRecord), EVENT, forged(hidden, "activity_done", 1)),
      openSlot: await failsWith(app, ids(w.careRecord), EVENT, forged(hidden, "activity_done", 2)),
      startKey: await failsWith(app, ids(w.careRecord), EVENT, forged(hidden, "session_started", null)),
      closeKey: await failsWith(app, ids(w.careRecord), EVENT, forged(hidden, "session_closed", null)),
      otherHouseholdDone: await failsWith(app, ids(w.careRecord), EVENT, forged(otherHh, "activity_done", 1)),
      otherHouseholdOpen: await failsWith(app, ids(w.careRecord), EVENT, forged(otherHh, "activity_done", 2)),
      hiddenChildItself: await failsWith(app, ids(w.careRecord), EVENT, [w.hidA, w.psB, hidden.sid, hidden.rev, "activity_done", 1, "2026-10-21", by]),
    };
    expect(outcomes).toEqual({ doneSlot: "42501", openSlot: "42501", startKey: "42501", closeKey: "42501", otherHouseholdDone: "42501", otherHouseholdOpen: "42501", hiddenChildItself: "42501" });
    // Bindings: the same reference rule.
    const BIND = "insert into session_day_binding (child_id, actual_local_date, session_id, household_id) values ($1, $2, $3, $4)";
    expect(await failsWith(app, ids(w.careRecord), BIND, [ownKid, "2026-10-22", hidden.sid, w.hidA])).toBe("42501");
    expect(await failsWith(app, ids(w.careRecord), BIND, [ownKid, "2026-10-21", hidden.sid, w.hidA])).toBe("42501");
    // Own-scope controls: the keys still act (exactly one DONE; an unbound day).
    expect(await failsWith(app, ids(w.careRecord), EVENT, [w.hidA, ownKid, own.sid, own.rev, "activity_done", 1, "2026-10-21", by])).toBe("23505");
    expect(await failsWith(app, ids(w.careRecord), EVENT, [w.hidA, ownKid, own.sid, own.rev, "activity_done", 2, "2026-10-22", by])).toBe("23503");
    // A runtime writer cannot choose a session or event id.
    expect(await failsWith(app, ids(w.careRecord), EVENT.replace("(household_id,", "(id, household_id,").replace("values ($1,", "values (gen_random_uuid(), $1,"), forged(own, "activity_done", 2))).toBe("42501");
    expect(await fingerprint(w.t)).toEqual(before);
    // The hidden private event data stays unreadable to the caller.
    expect(await rows(app, ids(w.careRecord), "select count(*)::int as n from activity_event where session_id = $1", [hidden.sid])).toEqual([{ n: 0 }]);
    // Backstop: without any policy (privileged fixture DML) the composite key still refuses.
    expect(await fixtureOutcome(EVENT, forged(hidden, "activity_done", 2))).toMatch(/^23503:activity_event_(session|binding)_fk$/);
  });

  it("the reference helpers are not an oracle when called directly: false for a hidden child's REAL session, true only for a child the caller reads", async () => {
    const q = "select teka_rls_learning_session_ref($1, $2, $3, $4) as exact, teka_rls_learning_session_ref($1, $2, $5, null) as as_own_child";
    expect(await rows(app, ids(w.careRecord), q, [hidden.sid, w.hidA, w.psB, hidden.rev, ownKid])).toEqual([{ exact: false, as_own_child: false }]);
    expect(await rows(app, ids(w.ownerB), q, [hidden.sid, w.hidA, w.psB, hidden.rev, ownKid])).toEqual([{ exact: false, as_own_child: false }]);
    expect(await rows(app, null, q, [hidden.sid, w.hidA, w.psB, hidden.rev, ownKid])).toEqual([{ exact: false, as_own_child: false }]);
    // Positive control: the owner reads psB, so the exact reference is true (and only the exact one).
    expect(await rows(app, ids(w.ownerA), q, [hidden.sid, w.hidA, w.psB, hidden.rev, ownKid])).toEqual([{ exact: true, as_own_child: false }]);
  });

  it("observation: a forged session or correction target of a hidden child is 42501 whether that target is superseded or not; own scope keeps the scoped no-fork key", async () => {
    const by = w.careRecord.actor.userId;
    const t1 = await recorded(await api.observe(w.ownerA, w.psB, ob(C.plainPS.id, { observedOn: "2026-10-20" })));
    await recorded(await api.observe(w.ownerA, w.psB, ob(C.plainPS.id, { observedOn: "2026-10-20", help: "independent", supersedesObservationId: t1.observationId })));
    const t2 = await recorded(await api.observe(w.ownerA, w.psB, ob(C.plainPS.id, { observedOn: "2026-10-21" })));
    const t3 = await recorded(await api.observe(w.ownerB, w.psOther, ob(C.plainPS.id)));
    const before = await fingerprint(w.t);
    const forge = (supersedes: string | null, session: string | null = null) => rawObs({ hid: w.hidA, cid: ownKid, comp: C.plainPS, by, supersedes, session });
    const outcomes = {
      supersededTarget: await failsWith(app, ids(w.careRecord), INSERT_OBS, forge(t1.observationId)),
      openTarget: await failsWith(app, ids(w.careRecord), INSERT_OBS, forge(t2.observationId)),
      otherHouseholdTarget: await failsWith(app, ids(w.careRecord), INSERT_OBS, forge(t3.observationId)),
      unknownTarget: await failsWith(app, ids(w.careRecord), INSERT_OBS, forge(randomUUID())),
      hiddenSession: await failsWith(app, ids(w.careRecord), INSERT_OBS, forge(null, hidden.sid)),
      otherHouseholdSession: await failsWith(app, ids(w.careRecord), INSERT_OBS, forge(null, otherHh.sid)),
    };
    expect(outcomes).toEqual({ supersededTarget: "42501", openTarget: "42501", otherHouseholdTarget: "42501", unknownTarget: "42501", hiddenSession: "42501", otherHouseholdSession: "42501" });
    expect(await fingerprint(w.t)).toEqual(before);
    expect(await rows(app, ids(w.careRecord), "select count(*)::int as n from observation where child_id = $1", [w.psB])).toEqual([{ n: 0 }]);
    // Own scope: a raw correction of the caregiver's own record succeeds once; the second is the scoped key (23505).
    const mine = await recorded(await api.observe(w.careRecord, ownKid, ob(C.plainPS.id)));
    expect(await rowCount(app, ids(w.careRecord), INSERT_OBS, forge(mine.observationId))).toBe(1);
    expect(await failsWith(app, ids(w.careRecord), INSERT_OBS, forge(mine.observationId))).toBe("23505");
    // A target recorded in the SAME transaction is never a target (committed history only).
    await app.query("begin");
    try {
      await setContext(app, ids(w.careRecord));
      const fresh = (await app.query<{ id: string }>(`${INSERT_OBS} returning id::text as id`, forge(null))).rows[0]!.id;
      registerPrivate(fresh);
      const code = await app.query(INSERT_OBS, forge(fresh)).then(
        () => "inserted",
        (e: { code?: string }) => e.code,
      );
      expect(code).toBe("42501");
    } finally {
      await app.query("rollback");
    }
    // Backstops without policies (privileged fixture DML): the composite self-FK and session FK.
    expect(await fixtureOutcome(INSERT_OBS, forge(t2.observationId))).toBe("23503:observation_supersedes_fk");
    expect(await fixtureOutcome(INSERT_OBS, forge(null, hidden.sid))).toBe("23503:observation_session_fk");
  });

  it("21/22: no context, a stale or a forged context see no observation and write none; a pool of one connection keeps no context", async () => {
    expect(await rows(app, null, "select count(*)::int as n from observation")).toEqual([{ n: 0 }]);
    expect(await failsWith(app, null, INSERT_OBS, rawObs({ hid: w.hidA, cid: w.psA, comp: C.plainPS, by: w.ownerA.actor.userId }))).toBe("42501");
    await app.query("begin");
    try {
      await app.query("select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true), set_config('teka.ctx_xact', pg_current_xact_id()::text, true)", [
        w.careRead.actor.sessionId,
        w.ownerA.actor.userId,
      ]);
      expect((await app.query("select count(*)::int as n from observation")).rows).toEqual([{ n: 0 }]);
    } finally {
      await app.query("rollback");
    }
    const handle = createDbHandle(w.t.appUrl, 1);
    try {
      const identity = { sessionId: w.ownerA.actor.sessionId, userId: w.ownerA.actor.userId };
      const inside = await withRequestContext(handle.db, identity, async (tx) => (await tx.execute<{ n: number }>(sql`select count(*)::int as n from observation`)).rows[0]!.n);
      expect(inside).toBeGreaterThan(0);
      expect((await handle.pool.query("select count(*)::int as n from observation")).rows).toEqual([{ n: 0 }]);
    } finally {
      await handle.pool.end();
    }
  });
});
