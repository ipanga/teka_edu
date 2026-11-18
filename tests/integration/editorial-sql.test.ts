/**
 * Phase 3D.2 authoritative editorial SQL functions called DIRECTLY as the restricted runtime role
 * teka_app (PREPARED for Root's D2 SQL gate; not run before it). The route layer is bypassed on
 * purpose: SQL alone must refuse a missing context, a non-editorial adult, the wrong capability, a
 * missing / foreign / old / wrong-method / stale-epoch step-up proof, and must decide time on a
 * FRESH clock taken after its lock waits. Deterministic interleavings use the labelled superuser
 * fixture connection of THIS disposable database to hold a lock (helpers/race.ts) and
 * pg_stat_activity to observe waiters; it is never an authorisation assertion.
 *
 * ONE lock order (migration 0018): adult -> session -> proof -> package key [-> media keys] ->
 * fresh clock -> writes. Races covered: two decisions, two imports, same-actor import vs decision
 * (one session and two sessions), decision vs safety withdrawal, a committed session revocation
 * while a request waits, a staff-grant revocation that itself has to wait for the request
 * (reported linearisation: the request commits FIRST), proof / session lifetimes that expire
 * DURING a wait, and (corrected source, Root's source review 01):
 * - D2-EDITORIAL-ACTOR-FK-LOCK-ORDER: the REAL operator provisioning (adult FOR UPDATE, then
 *   session deletion) against an editorial actor-FK insert, in both linearisations;
 * - D2-IDEMPOTENT-REPLAY-FRESH-AUTH: a stored answer replayed through the REAL handler while a
 *   revocation commits / the session expiry (capped at the absolute lifetime) passes during the
 *   idempotency wait;
 * - D2-IMPORT-POST-ASSET-WAIT-SESSION: two packages / two adults sharing one new image;
 * - the fixture-only consolidation rule and the QA method domain (pure SQL / labelled inserts);
 * - Phase 3E (AUTHORED, prepared for Root's SQL gate): the teka-lesson-rules/2 helper (0020) on all
 *   426 slots, and the EFFECTIVE policy (0021): the import definer refuses 0 / 3 / duplicate
 *   priorities on a direct teka_app call, the policy is stamped in the manifest, the computed
 *   report and the presentation, legacy fixture manifests keep rules/1, unknown versions fail closed.
 * No 40P01 deadlock may appear anywhere, and none is caught or retried.
 *
 * Lifecycle (Root's 08 diagnosis, test harness only): each describe block runs in its OWN fresh
 * disposable world (September accepted and published, October created, one ready October
 * revision), the TOTP test clock is monotonic (helpers/editorial.ts advanceTotp), the proof-age
 * cases use their own editorial owner, and every lock holder / open transaction is a tracked
 * client closed after each test and before the drop.
 */
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { provisionStaff } from "../../scripts/operator/provision-lib";
import { LESSON_RULES_CONSOLIDATION, lessonContent, validateLesson, type LessonContent, type SlotTag } from "@/shared/contracts/lesson";
import { syntheticLesson } from "../fixtures/editorial/package";
import { seedFictionalLessons } from "../fixtures/learning/seed";
import { resolutionFor } from "./helpers/flows";
import { mfaSignIn } from "./helpers/mfa";
import { setContext } from "./helpers/rls";
import { waitForLockWaiters } from "./helpers/race";
import {
  acceptedMonth,
  advanceTotp,
  age as ageFixture,
  ASSET,
  assetBody,
  closeTrackedClients,
  code,
  ed,
  endTracked,
  fx,
  holdTracked,
  importMonth,
  isolatedWorld,
  json,
  makeReady,
  makeStaff,
  monthLessons,
  OWNER_WORDS,
  present,
  stepUp,
  trackedClient,
  unchangedEditorial,
  type EdWorld,
  type Revision,
  type Staff,
} from "./helpers/editorial";

let w: EdWorld;
let oct: Revision;
let octNo = 0;

/** The block's own world: September accepted + published, October created, one ready October revision. */
function octoberWorld(label: string): void {
  isolatedWorld(label, async (world) => {
    w = world;
    octNo = 0;
    await acceptedMonth(w, "2026-09");
    expect((await ed.post(w.ped, "/packages", { month: "2026-10", levels: ["PS", "GS"] })).status).toBe(201);
    await freshOctober();
    return true;
  });
}
afterEach(async () => {
  await closeTrackedClients();
  vi.useRealTimers();
});

type Outcome = { ok: true; r: Record<string, unknown> } | { ok: false; code: string; constraint?: string };

/** One transaction of teka_app with the context of `who` (or none) calling one SQL expression. */
async function call(who: Staff | { userId: string; sessionId: string } | null, expr: string, params: unknown[] = []): Promise<Outcome> {
  const c = new pg.Client({ connectionString: w.t.appUrl });
  await c.connect();
  try {
    await c.query("begin");
    if (who) await setContext(c, who);
    const r = await c.query<{ r: Record<string, unknown> }>(`select ${expr} as r`, params);
    await c.query("commit");
    return { ok: true, r: r.rows[0]!.r };
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    const x = e as { code?: string; constraint?: string };
    return { ok: false, code: x.code ?? "error", constraint: x.constraint };
  } finally {
    await c.end();
  }
}
const refused = (o: Outcome) => (o.ok ? "ok" : `${o.code}:${o.constraint ?? ""}`);

const DECIDE = "public.teka_editorial_decide($1::uuid, $2, 'accepted', null, 'family_app', $3)";
const IMPORT = "public.teka_editorial_import_revision('TK-PKG-2026-10-FICTIF', $1::int, $2::jsonb, '[]'::jsonb)";
const FINDING = "public.teka_editorial_record_finding($1::uuid, $2, 'minor', 'other', null, null, null, '[FICTIF] Remarque de test (ordre des verrous)')";
const holdKey = (label: string) => holdTracked(w.t, "select pg_advisory_xact_lock(hashtextextended($1, 0))", [label]);
/** A raster asset of the import contract (header dimensions given; SQL re-checks them). */
const rasterAsset = (b: Buffer, type: string, width: number, height: number) => ({
  ...assetBody(),
  mediaType: type,
  bytesBase64: b.toString("base64"),
  mediaSha256: createHash("sha256").update(b).digest("hex"),
  width,
  height,
});
/** A second password_totp session of the same staff adult (real MFA sign-in route). */
async function secondSession(s: Staff): Promise<Staff> {
  advanceTotp(1);
  const s2 = await mfaSignIn(w.h, s.email, s.secret, 1);
  const r2 = await resolutionFor(w.h, s2.cookie);
  if (r2.kind !== "actor") throw new Error("second session expected");
  return { ...s, cookie: s2.cookie, sessionId: r2.actor.sessionId };
}
/** The REAL operator provisioning (scripts/operator/provision-lib.ts), outcome or SQLSTATE. */
const provision = (s: Staff) =>
  provisionStaff({ migratorUrl: w.t.migratorUrl, email: s.email, role: "superadmin", reason: "Phase 3D.2 lock-order test (fixture)", operator: "local-test-operator", execute: true, confirm: s.email }).then(
    (r) => ({ ok: true as const, r }),
    (e: { code?: string }) => ({ ok: false as const, code: e.code ?? "error" }),
  );
const count = async (statement: string, params: unknown[]) => (await fx<{ n: number }>(w.t, statement, params))[0]!.n;
const PACKAGE_KEY = (p: string) => `teka.editorial.v1:package:${p}`;
const holdPackage = (p: string) => holdTracked(w.t, "select pg_advisory_xact_lock(hashtextextended($1, 0))", [PACKAGE_KEY(p)]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** LABELLED PRIVILEGED ARRANGEMENT of the age tests (helpers/editorial.ts age), on this block's database. */
const age = (statement: string, params: unknown[]) => ageFixture(w.t, statement, params);

/** A NEW ready_for_owner revision of October (each one supersedes the previous one). */
async function freshOctober(): Promise<Revision> {
  const rev = await importMonth(w, "2026-10", { variant: `r${octNo + 1}`, expected: octNo, create: false });
  octNo = rev.revisionNo;
  await makeReady(w, rev);
  oct = rev;
  return rev;
}

describe("the actor is re-derived by SQL from the request context, never from an argument", () => {
  octoberWorld("edsqlactor");

  it("no context: every entry point refuses (and the role probe is empty)", async () => {
    await unchangedEditorial(w.t, async () => {
      for (const expr of [
        "public.teka_editorial_create_package('2026-11', array['PS','GS'])",
        `public.teka_editorial_present('${oct.revisionId}'::uuid, '${oct.sha}')`,
        `public.teka_editorial_withdraw('${oct.revisionId}'::uuid, '${oct.sha}', null, 'x')`,
      ]) {
        expect([expr.slice(7, 40), refused(await call(null, expr))]).toEqual([expr.slice(7, 40), "TKE01:editorial_unauthenticated"]);
      }
      expect(await call(null, "public.teka_editorial_roles()")).toEqual({ ok: true, r: [] });
    });
  });

  it("parents, the household owner and the Superadmin hold no editorial capability; each role keeps its own", async () => {
    await unchangedEditorial(w.t, async () => {
      for (const who of [w.parentA.actor, w.parentB.actor, w.superadmin]) {
        expect(await call(who, "public.teka_editorial_roles()")).toEqual({ ok: true, r: [] });
        expect(refused(await call(who, `public.teka_editorial_present('${oct.revisionId}'::uuid, '${oct.sha}')`))).toBe("TKE01:editorial_forbidden");
      }
      expect(refused(await call(w.owner, `public.teka_editorial_import_revision('TK-PKG-2026-10-FICTIF', ${octNo}, '[]'::jsonb, '[]'::jsonb)`))).toBe("TKE01:editorial_forbidden");
      expect(refused(await call(w.ped, `public.teka_editorial_present('${oct.revisionId}'::uuid, '${oct.sha}')`))).toBe("TKE01:editorial_forbidden");
      expect(await call(w.both, "public.teka_editorial_roles()")).toEqual({ ok: true, r: ["editorial_owner", "pedagogical_admin"] });
    });
  });

  it("the runtime role can neither call an internal helper nor write any content or editorial row", async () => {
    for (const expr of [
      "public.teka_editorial_actor(array['editorial_owner'], true)",
      "public.teka_editorial_lock_actor(true)",
      `public.teka_editorial_publish('${oct.revisionId}'::uuid, gen_random_uuid(), gen_random_uuid(), 'published', gen_random_uuid(), 'editorial_owner', gen_random_uuid(), gen_random_uuid(), null)`,
      "public.teka_editorial_lesson_issues('{}'::jsonb, 'x', 'PS', '2026-09-01')",
      "public.teka_editorial_technical_report(gen_random_uuid())",
    ]) {
      const o = await call(w.owner, expr);
      expect([expr.slice(7, 40), o.ok ? "ok" : o.code]).toEqual([expr.slice(7, 40), "42501"]);
    }
    const c = new pg.Client({ connectionString: w.t.appUrl });
    await c.connect();
    try {
      for (const stmt of [
        "insert into editorial_workflow_event (package_revision_id, to_state, manifest_sha256, actor_user_id, actor_role) values (gen_random_uuid(), 'draft', repeat('a', 64), gen_random_uuid(), 'pedagogical_admin')",
        "insert into published_lesson (academic_year_id, level, lesson_date, lesson_revision_id, content_origin, package_revision_id, owner_decision_id) values ('2026-2027', 'PS', '2026-09-01', gen_random_uuid(), 'fictional_fixture', gen_random_uuid(), gen_random_uuid())",
        "update owner_decision set owner_words = 'x'",
        "delete from editorial_publication_event",
      ]) {
        let e = "";
        try {
          await c.query(stmt);
        } catch (x) {
          e = (x as { code?: string }).code ?? "";
        }
        expect([stmt.slice(0, 40), e]).toEqual([stmt.slice(0, 40), "42501"]);
      }
    } finally {
      await c.end();
    }
  });
});

describe("the decision validates and CONSUMES a fresh password_totp proof inside SQL (Root Q10)", () => {
  octoberWorld("edsqlproof");

  it("without a proof, with a password-only proof, or with a proof of ANOTHER session of the same owner: refused, nothing kept", async () => {
    const pid = await present(w, oct);
    await unchangedEditorial(w.t, async () => {
      expect(refused(await call(w.owner, DECIDE, [pid, oct.sha, OWNER_WORDS]))).toBe("TKE01:editorial_step_up_required");
    });
    // A password-only proof of this session (labelled fixture row): not enough for staff.
    await fx(w.t, "insert into auth_step_up (session_id, user_id, method, security_epoch) select $1, $2, 'password', st.security_epoch from auth_security_state st where st.user_id = $2", [w.owner.sessionId, w.owner.userId]);
    expect(refused(await call(w.owner, DECIDE, [pid, oct.sha, OWNER_WORDS]))).toBe("TKE01:editorial_step_up_required");
    // A SECOND session of the same owner with a valid proof: the proof belongs to THAT session only.
    advanceTotp(1);
    const s2 = await mfaSignIn(w.h, w.owner.email, w.owner.secret, 1);
    const r2 = await resolutionFor(w.h, s2.cookie);
    if (r2.kind !== "actor") throw new Error("second session expected");
    const second: Staff = { ...w.owner, cookie: s2.cookie, sessionId: r2.actor.sessionId };
    await stepUp(w, second);
    expect(refused(await call(w.owner, DECIDE, [pid, oct.sha, OWNER_WORDS]))).toBe("TKE01:editorial_step_up_required");
    // ... and the presentation belongs to the FIRST session: the second one cannot use it either.
    expect(refused(await call(second, DECIDE, [pid, oct.sha, OWNER_WORDS]))).toBe("TKE01:editorial_presentation_invalid");
    expect((await fx(w.t, "select count(*)::int as n from auth_step_up where session_id = $1 and consumed_at is null and method = 'password_totp'", [second.sessionId]))[0]).toEqual({ n: 1 });
  });

  // The two proof-AGE cases each use their OWN editorial owner (real enrolment, sign-in and
  // presentation): proofs of earlier cases on a shared session would otherwise also match the
  // age arrangements below (a new step-up does not supersede an older unconsumed proof).
  it("a proof older than 600 s or of an earlier security epoch is refused", async () => {
    const o = await makeStaff(w.h, w.t, "edsql.age.epoch", ["editorial_owner"]);
    const pid = await present(w, oct, o);
    await stepUp(w, o);
    expect(await age("update auth_step_up set verified_at = verified_at - interval '601 seconds' where session_id = $1 and consumed_at is null", [o.sessionId])).toBeGreaterThan(0);
    expect(refused(await call(o, DECIDE, [pid, oct.sha, OWNER_WORDS]))).toBe("TKE01:editorial_step_up_required");
    await stepUp(w, o);
    expect(await age("update auth_step_up set security_epoch = security_epoch - 1 where session_id = $1 and consumed_at is null and verified_at > now() - interval '60 seconds'", [o.sessionId])).toBe(1);
    expect(refused(await call(o, DECIDE, [pid, oct.sha, OWNER_WORDS]))).toBe("TKE01:editorial_step_up_required");
  });

  it("FRESH CLOCK: a proof that expires WHILE the decision waits for the package lock is refused after the wait (and not consumed); positive control just inside the window", async () => {
    const o = await makeStaff(w.h, w.t, "edsql.age.wait", ["editorial_owner"]);
    const pid = await present(w, oct, o);
    await stepUp(w, o);
    // Valid when the call STARTS (596 s), invalid once the lock is granted (>= 602 s).
    expect(
      await age(
        "update auth_step_up set verified_at = clock_timestamp() - interval '596 seconds' where session_id = $1 and consumed_at is null and method = 'password_totp' and security_epoch = (select security_epoch from auth_security_state where user_id = $2)",
        [o.sessionId, o.userId],
      ),
    ).toBeGreaterThan(0);
    const lock = await holdPackage(oct.packageId);
    const pending = call(o, DECIDE, [pid, oct.sha, OWNER_WORDS]);
    await waitForLockWaiters(w.t, 1);
    await sleep(6_000); // the proof turns >= 602 s old DURING the wait
    await lock.release();
    expect(refused(await pending)).toBe("TKE01:editorial_step_up_required");
    // Rolled back: the expired proof was not consumed, and no decision exists.
    expect((await fx<{ n: number }>(w.t, "select count(*)::int as n from auth_step_up where session_id = $1 and method = 'password_totp' and consumed_at is null and verified_at <= now() - interval '600 seconds'", [o.sessionId]))[0]!.n).toBeGreaterThan(0);
    expect((await fx(w.t, "select count(*)::int as n from owner_decision where package_revision_id = $1", [oct.revisionId]))[0]).toEqual({ n: 0 });
    // Positive control: a proof 590 s old and a 1 s wait -> accepted (the fixture authorisation is recorded).
    await stepUp(w, o);
    expect(await age("update auth_step_up set verified_at = clock_timestamp() - interval '590 seconds' where session_id = $1 and consumed_at is null and verified_at > now() - interval '60 seconds'", [o.sessionId])).toBe(1);
    const lock2 = await holdPackage(oct.packageId);
    const ok = call(o, DECIDE, [pid, oct.sha, OWNER_WORDS]);
    await waitForLockWaiters(w.t, 1);
    await sleep(1_000);
    await lock2.release();
    const r = await ok;
    expect(r.ok && r.r.decisionKind).toBe("fixture_authorization");
  });

  it("FRESH CLOCK: a staff session that crosses its 30-minute idle limit during a wait is refused after the wait", async () => {
    const rev = await freshOctober();
    expect(await age("update auth_session set teka_last_activity_at = clock_timestamp() - interval '1796 seconds' where id = $1", [w.owner.sessionId])).toBe(1);
    const lock = await holdPackage(rev.packageId);
    const pending = call(w.owner, `public.teka_editorial_present('${rev.revisionId}'::uuid, '${rev.sha}')`);
    await waitForLockWaiters(w.t, 1);
    await sleep(6_000);
    await lock.release();
    expect(refused(await pending)).toBe("TKE01:editorial_session_expired");
    // Arrangement undone (activity only moves forward; the guard allows it).
    await fx(w.t, "update auth_session set teka_last_activity_at = clock_timestamp() where id = $1", [w.owner.sessionId]);
  });
});

describe("races: one lock order, a single winner, never a deadlock", () => {
  octoberWorld("edsqlraces");

  it("a session deleted (sign-out / revocation) and COMMITTED while the decision waits on that session: 401 after the wait", async () => {
    const victim = await makeStaff(w.h, w.t, "edsql.victim", ["editorial_owner"]);
    const pid = await present(w, oct, victim);
    await stepUp(w, victim);
    const c = await trackedClient(w.t.fixtureUrl);
    await c.query("begin");
    await c.query("select 1 from auth_session where id = $1 for update", [victim.sessionId]);
    const pending = call(victim, DECIDE, [pid, oct.sha, OWNER_WORDS]);
    await waitForLockWaiters(w.t, 1);
    await c.query("delete from auth_session where id = $1", [victim.sessionId]);
    await endTracked(c, "commit");
    expect(refused(await pending)).toBe("TKE01:editorial_unauthenticated");
  });

  it("LINEARISATION: a staff-grant revocation that starts while the decision holds the session row WAITS for it; the decision commits FIRST, then the revocation removes the session", async () => {
    const rev = await freshOctober();
    const revokee = await makeStaff(w.h, w.t, "edsql.revokee", ["editorial_owner"]);
    const pid = await present(w, rev, revokee);
    await stepUp(w, revokee);
    const lock = await holdPackage(rev.packageId);
    const decision = call(revokee, DECIDE, [pid, rev.sha, OWNER_WORDS]);
    await waitForLockWaiters(w.t, 1); // the decision holds adult + session + proof, waits for the package key
    const migrator = await trackedClient(w.t.migratorUrl);
    const revocation = migrator.query(
      "update staff_role_grant set revoked_at = now(), revoked_by_operator = 'local-test-operator', revoke_reason = 'Phase 3D.2 race test (fixture)' where user_id = $1 and role = 'editorial_owner' and revoked_at is null",
      [revokee.userId],
    );
    await waitForLockWaiters(w.t, 2); // the revoker's session delete waits for the decision's session lock
    await lock.release();
    const d = await decision;
    const rv = await revocation;
    await endTracked(migrator);
    expect(d.ok && d.r.decisionKind).toBe("fixture_authorization");
    expect(rv.rowCount).toBe(1);
    // After the revocation: no session, no capability.
    expect((await fx(w.t, "select count(*)::int as n from auth_session where user_id = $1", [revokee.userId]))[0]).toEqual({ n: 0 });
    expect(await call(revokee, "public.teka_editorial_roles()")).toEqual({ ok: true, r: [] });
    // The revocation could only delete the session after the decision released it: the decision
    // (with its consumed proof and attestation) is in the history, the session is gone.
    expect((await fx(w.t, "select count(*)::int as n from owner_decision_attestation where actor_user_id = $1", [revokee.userId]))[0]).toEqual({ n: 1 });
  });

  it("two decisions of the same owner on the same revision: exactly one wins", async () => {
    const rev = await freshOctober();
    const p1 = await present(w, rev);
    const p2 = await present(w, rev);
    await stepUp(w, w.owner);
    await stepUp(w, w.owner);
    const lock = await holdPackage(rev.packageId);
    const a = call(w.owner, DECIDE, [p1, rev.sha, OWNER_WORDS]);
    await waitForLockWaiters(w.t, 1);
    const b = call(w.owner, DECIDE, [p2, rev.sha, OWNER_WORDS]);
    await waitForLockWaiters(w.t, 2);
    await lock.release();
    const out = [refused(await a), refused(await b)].sort();
    expect(out).toEqual(["TKE01:editorial_state_conflict", "ok"]);
    expect((await fx(w.t, "select count(*)::int as n from owner_decision where package_revision_id = $1", [rev.revisionId]))[0]).toEqual({ n: 1 });
  });

  it("two imports expecting the same latest revision: one new revision, the other 409 (consecutive numbers kept)", async () => {
    const lessons = JSON.stringify(await monthLessons(w.t, "2026-10", { variant: "concurrent" }));
    const imp = () => call(w.ped, "public.teka_editorial_import_revision('TK-PKG-2026-10-FICTIF', $1::int, $2::jsonb, '[]'::jsonb)", [octNo, lessons]);
    const lock = await holdPackage("TK-PKG-2026-10-FICTIF");
    const a = imp();
    await waitForLockWaiters(w.t, 1);
    const b = imp();
    await waitForLockWaiters(w.t, 2);
    await lock.release();
    expect([refused(await a), refused(await b)].sort()).toEqual(["TKE01:editorial_revision_not_latest", "ok"]);
    octNo += 1;
    const nos = await fx<{ n: number }>(w.t, "select revision_no as n from package_revision where package_id = 'TK-PKG-2026-10-FICTIF' order by 1");
    expect(nos.map((x) => x.n)).toEqual(Array.from({ length: octNo }, (_, i) => i + 1));
  });

  it("SAME ACTOR import vs decision (one adult holding both roles, one session): serialised on the adult row, no deadlock; the decision sees the newer revision and refuses", async () => {
    const rev = await freshOctober();
    const pid = await present(w, rev, w.both);
    await stepUp(w, w.both);
    const lessons = JSON.stringify(await monthLessons(w.t, "2026-10", { variant: "same-actor" }));
    const lock = await holdPackage(rev.packageId);
    const imp = call(w.both, "public.teka_editorial_import_revision('TK-PKG-2026-10-FICTIF', $1::int, $2::jsonb, '[]'::jsonb)", [octNo, lessons]);
    await waitForLockWaiters(w.t, 1); // holds the adult and session rows, waits for the package key
    const dec = call(w.both, DECIDE, [pid, rev.sha, OWNER_WORDS]);
    await waitForLockWaiters(w.t, 2); // waits for the adult row (adult -> session BEFORE package everywhere)
    await lock.release();
    expect(refused(await imp)).toBe("ok");
    expect(refused(await dec)).toBe("TKE01:editorial_revision_not_latest");
    octNo += 1;
  });

  it("SAME ACTOR, TWO SESSIONS: an import from one session and a decision from another serialise on the ADULT row, no deadlock; the refused decision consumed nothing", async () => {
    const rev = await freshOctober();
    const second = await secondSession(w.both);
    const pid = await present(w, rev, second);
    await stepUp(w, second);
    const lessons = JSON.stringify(await monthLessons(w.t, "2026-10", { variant: "two-sessions" }));
    const lock = await holdPackage(rev.packageId);
    const imp = call(w.both, IMPORT, [octNo, lessons]);
    await waitForLockWaiters(w.t, 1); // adult + session 1 held, waits for the package key
    const dec = call(second, DECIDE, [pid, rev.sha, OWNER_WORDS]);
    await waitForLockWaiters(w.t, 2); // its OWN session row is free: it waits for the adult row
    await lock.release();
    expect(refused(await imp)).toBe("ok");
    expect(refused(await dec)).toBe("TKE01:editorial_revision_not_latest");
    octNo += 1;
    expect(await count("select count(*)::int as n from auth_step_up where session_id = $1 and consumed_at is null and method = 'password_totp'", [second.sessionId])).toBe(1);
  });

  // LAST in this block: it supersedes September's first revision (later October imports of this
  // block would otherwise depend on its outcome).
  it("decision vs safety withdrawal on the same package: serialised by the package key, both outcomes consistent", async () => {
    const sept1 = (await fx<{ id: string; sha: string }>(w.t, "select id::text, manifest_sha256 as sha from package_revision where package_id = 'TK-PKG-2026-09-FICTIF' and revision_no = 1"))[0]!;
    const sept2 = await importMonth(w, "2026-09", { variant: "r2", expected: 1, create: false });
    await makeReady(w, sept2);
    const pid = await present(w, sept2);
    await stepUp(w, w.owner);
    await stepUp(w, w.ped);
    const lock = await holdPackage("TK-PKG-2026-09-FICTIF");
    const withdrawal = call(w.ped, "public.teka_editorial_withdraw($1::uuid, $2, null, '[FICTIF] retrait concurrent')", [sept1.id, sept1.sha]);
    await waitForLockWaiters(w.t, 1);
    const decision = call(w.owner, DECIDE, [pid, sept2.sha, OWNER_WORDS]);
    await waitForLockWaiters(w.t, 2);
    await lock.release();
    // FIFO on the advisory lock: the withdrawal (queued first) runs first, then the decision.
    expect([refused(await withdrawal), refused(await decision)]).toEqual(["ok", "ok"]);
    expect((await fx(w.t, "select count(*)::int as n from published_lesson where package_revision_id = $1", [sept2.revisionId]))[0]).toEqual({ n: 44 });
    expect((await fx(w.t, "select count(*)::int as n from editorial_publication_event where package_revision_id = $1 and kind = 'withdrawn'", [sept1.id]))[0]).toEqual({ n: 44 });
  });
});

describe("actor-FK lock order (D2-EDITORIAL-ACTOR-FK-LOCK-ORDER): the adult row first everywhere, as operator provisioning and the account paths", () => {
  // Before the correction the editorial functions locked the SESSION first and then inserted rows
  // whose actor_user_id FK takes KEY SHARE on auth_user: against provisioning (adult FOR UPDATE,
  // then session deletion) that was a lock cycle (Root's generic PG17 probe: 40P01). Both
  // linearisations below must finish without any 40P01, with the outcome of the actual order.
  octoberWorld("edsqlactorfk");

  it("EDITORIAL FIRST: the call holds the adult and session rows; the REAL provisioning waits on the adult row; the finding commits, THEN provisioning revokes the sessions", async () => {
    const victim = await makeStaff(w.h, w.t, "edsql.fk.first", ["pedagogical_admin"]);
    const lock = await holdPackage(oct.packageId);
    const finding = call(victim, FINDING, [oct.revisionId, oct.sha]);
    await waitForLockWaiters(w.t, 1); // adult + session held, waits for the package key
    const provisioning = provision(victim);
    await waitForLockWaiters(w.t, 2); // Phase 3E adult-first: auth_user FOR UPDATE (before staff_guard) waits for the editorial adult lock
    await lock.release();
    const f = await finding;
    const p = await provisioning;
    expect(refused(f)).toBe("ok");
    if (!p.ok || p.r.status !== "granted") throw new Error(`provisioning did not complete: ${p.ok ? p.r.status : p.code}`);
    expect(p.r.sessionsRevoked).toBeGreaterThanOrEqual(1);
    // The immutable actor FK names the victim; its sessions are gone only afterwards.
    expect(await count("select count(*)::int as n from editorial_finding where actor_user_id = $1", [victim.userId])).toBe(1);
    expect(await count("select count(*)::int as n from auth_session where user_id = $1", [victim.userId])).toBe(0);
  });

  for (const mode of ["for update", "for no key update"] as const) {
    it(`OPERATOR / ACCOUNT FIRST (adult ${mode.toUpperCase()}, then session deletion, as provision-lib / lockAdult): the call waits on the ADULT row, never inside an actor-FK insert, and is refused 401 after the commit`, async () => {
      const victim = await makeStaff(w.h, w.t, `edsql.fk.${mode.replace(/ /g, "")}`, ["pedagogical_admin"]);
      const op = await trackedClient(w.t.migratorUrl);
      try {
        await op.query("begin");
        await op.query(`select id from auth_user where id = $1 ${mode}`, [victim.userId]);
        const finding = call(victim, FINDING, [oct.revisionId, oct.sha]);
        await waitForLockWaiters(w.t, 1);
        // Under the old session-first order this delete waited for the editorial session lock while
        // the editorial FK insert waited for this adult lock (40P01). Now it does not wait at all.
        const deleted = await op.query("delete from auth_session where user_id = $1", [victim.userId]);
        expect(deleted.rowCount).toBeGreaterThanOrEqual(1);
        await op.query("commit");
        expect(refused(await finding)).toBe("TKE01:editorial_unauthenticated");
      } finally {
        await op.query("rollback").catch(() => undefined);
        await endTracked(op);
      }
      expect(await count("select count(*)::int as n from editorial_finding where actor_user_id = $1", [victim.userId])).toBe(0);
    });
  }

  it("DECISION (proof + attestation + publication FKs) FIRST vs the REAL provisioning: the decision commits with its consumed proof, then the sessions are revoked; no duplicate decision", async () => {
    const rev = await freshOctober();
    const victim = await makeStaff(w.h, w.t, "edsql.fk.decision", ["editorial_owner"]);
    const pid = await present(w, rev, victim);
    await stepUp(w, victim);
    const lock = await holdPackage(rev.packageId);
    const decision = call(victim, DECIDE, [pid, rev.sha, OWNER_WORDS]);
    await waitForLockWaiters(w.t, 1);
    const provisioning = provision(victim);
    await waitForLockWaiters(w.t, 2);
    await lock.release();
    const d = await decision;
    const p = await provisioning;
    expect(d.ok && d.r.decisionKind).toBe("fixture_authorization");
    expect(p.ok && p.r.status).toBe("granted");
    expect(await count("select count(*)::int as n from owner_decision where package_revision_id = $1", [rev.revisionId])).toBe(1);
    expect(await count("select count(*)::int as n from owner_decision_attestation where actor_user_id = $1", [victim.userId])).toBe(1);
    expect(await count("select count(*)::int as n from auth_session where user_id = $1", [victim.userId])).toBe(0);
  });
});

describe("idempotent replay (D2-IDEMPOTENT-REPLAY-FRESH-AUTH): SQL re-authorises AFTER the idempotency wait, BEFORE any stored answer", () => {
  octoberWorld("edsqlreplay");
  const label = (s: Staff, key: string) => `teka.idem.v1:${s.userId}:editorial.finding.record:${oct.revisionId}:${key}`;
  const body = () => ({ manifestSha256: oct.sha, severity: "minor", category: "other", body: "[FICTIF] Remarque rejouée (test)" });
  const post = (s: Staff, key: string) => ed.post(s, `/revisions/${oct.revisionId}/findings`, body(), key);

  it("positive control: a still-authorised replay that WAITED on the key returns the identical stored answer; nothing is created or consumed", async () => {
    const s = await makeStaff(w.h, w.t, "edsql.replay.ok", ["pedagogical_admin"]);
    const key = randomUUID();
    const first = await post(s, key);
    expect(first.status).toBe(201);
    const answer = await json(first);
    await unchangedEditorial(w.t, async () => {
      const lock = await holdKey(label(s, key));
      const replay = post(s, key);
      await waitForLockWaiters(w.t, 1);
      await lock.release();
      const r = await replay;
      expect([r.status, r.headers.get("idempotent-replay"), await json(r)]).toEqual([201, "true", answer]);
    });
  });

  it("a staff-grant revocation COMMITTED while the replay waits: 401 after the wait, no stored data in the answer", async () => {
    const s = await makeStaff(w.h, w.t, "edsql.replay.revoked", ["pedagogical_admin"]);
    const key = randomUUID();
    const first = await post(s, key);
    expect(first.status).toBe(201);
    const { findingId } = await json<{ findingId: string }>(first);
    const lock = await holdKey(label(s, key));
    const replay = post(s, key);
    await waitForLockWaiters(w.t, 1); // the role probe passed BEFORE the wait
    const migrator = new pg.Client({ connectionString: w.t.migratorUrl });
    await migrator.connect();
    try {
      const rv = await migrator.query(
        "update staff_role_grant set revoked_at = now(), revoked_by_operator = 'local-test-operator', revoke_reason = 'Phase 3D.2 replay test (fixture)' where user_id = $1 and role = 'pedagogical_admin' and revoked_at is null",
        [s.userId],
      );
      expect(rv.rowCount).toBe(1); // committed (autocommit) while the replay still waits
    } finally {
      await migrator.end();
    }
    await lock.release();
    const r = await replay;
    expect(await code(r)).toEqual([401, "unauthenticated"]);
    expect(r.headers.get("idempotent-replay")).toBeNull();
    expect(await r.clone().text()).not.toContain(findingId);
  });

  // Root's replay-expiry review: the REAL pre-wait staff touch (actor.ts evaluateSession) runs
  // through the 0008 guard, which caps expires_at at teka_authenticated_at + 8 h. The session
  // therefore EXPIRES during the wait, and 0018 teka_editorial_session_facts checks expires_at
  // first: editorial_unauthenticated (401 unauthenticated), before its lifetime branch. The
  // session_expired branch itself is covered by the direct SQL lifetime tests above.
  it("the session expiry (capped at the 8-hour lifetime by the pre-wait touch) passes WHILE the replay waits: 401 unauthenticated after the wait, no stored data", async () => {
    const s = await makeStaff(w.h, w.t, "edsql.replay.expiring", ["pedagogical_admin"]);
    const key = randomUUID();
    const first = await post(s, key);
    expect(first.status).toBe(201);
    const { findingId } = await json<{ findingId: string }>(first);
    const timing = async () =>
      (
        await fx<{ capped: boolean; future: boolean }>(
          w.t,
          "select expires_at <= teka_authenticated_at + interval '8 hours' as capped, expires_at > clock_timestamp() as future from auth_session where id = $1",
          [s.sessionId],
        )
      )[0];
    const lock = await holdKey(label(s, key));
    // Valid when the request starts (8 h - 4 s); not yet capped, as the labelled arrangement bypasses the guard.
    expect(await age("update auth_session set teka_authenticated_at = clock_timestamp() - interval '28796 seconds' where id = $1", [s.sessionId])).toBe(1);
    expect(await timing()).toEqual({ capped: false, future: true });
    await unchangedEditorial(w.t, async () => {
      const replay = post(s, key);
      await waitForLockWaiters(w.t, 1);
      // Blocked on the key: the HTTP touch has already capped expires_at, which is still in the future.
      expect(await timing()).toEqual({ capped: true, future: true });
      await sleep(6_000);
      // Still blocked: the stored expiry has actually passed before the key is released.
      await waitForLockWaiters(w.t, 1);
      expect(await timing()).toEqual({ capped: true, future: false });
      await lock.release();
      const r = await replay;
      expect(await code(r)).toEqual([401, "unauthenticated"]);
      expect(r.headers.get("idempotent-replay")).toBeNull();
      const text = await r.clone().text();
      expect(text).not.toContain(findingId);
      expect(text).not.toContain("[FICTIF] Remarque rejouée (test)");
    });
  });

  it("a replay of a DECISION needs no new step-up: the owner's replay returns the committed answer and consumes no proof", async () => {
    const rev = await freshOctober();
    const s = await makeStaff(w.h, w.t, "edsql.replay.owner", ["editorial_owner"]);
    const pid = await present(w, rev, s);
    await stepUp(w, s);
    const key = randomUUID();
    const b = { manifestSha256: rev.sha, decision: "accepted", acceptedScope: null, visibility: "hidden", ownerWords: OWNER_WORDS };
    const first = await ed.post(s, `/presentations/${pid}/decision`, b, key);
    expect(first.status).toBe(201);
    await stepUp(w, s); // an UNUSED proof exists: the replay must leave it unconsumed
    await unchangedEditorial(w.t, async () => {
      const r = await ed.post(s, `/presentations/${pid}/decision`, b, key);
      expect([r.status, r.headers.get("idempotent-replay"), await json(r)]).toEqual([201, "true", await json(first)]);
    });
  });
});

describe("SQL-level asset and coverage guards (a direct caller bypassing the application decode)", () => {
  octoberWorld("edsqlassets");
  const lessonsWith = async (sha: string) => JSON.stringify(await monthLessons(w.t, "2026-10", { illustrate: sha }));
  const importWith = async (asset: Record<string, unknown>) =>
    refused(await call(w.ped, "public.teka_editorial_import_revision('TK-PKG-2026-10-FICTIF', $1::int, $2::jsonb, $3::jsonb)", [octNo, await lessonsWith(String(asset.mediaSha256)), JSON.stringify([asset])]));
  const bytesAsset = rasterAsset;

  it("an animated PNG (acTL chunk), a declared size that is not the header's, SVG labelled PNG and > 512 KiB are refused by SQL", async () => {
    const png = await sharp({ create: { width: 4, height: 3, channels: 3, background: "#123456" } }).png().toBuffer();
    const acTL = Buffer.concat([Buffer.from([0, 0, 0, 8]), Buffer.from("acTL"), Buffer.alloc(8), Buffer.alloc(4)]);
    const apng = Buffer.concat([png.subarray(0, 33), acTL, png.subarray(33)]);
    await unchangedEditorial(w.t, async () => {
      expect(await importWith(bytesAsset(apng, "image/png", 4, 3))).toBe("TKE01:editorial_asset_invalid");
      expect(await importWith(bytesAsset(png, "image/png", 5, 3))).toBe("TKE01:editorial_asset_invalid");
      expect(await importWith(bytesAsset(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'.padEnd(64, " ")), "image/png", 1, 1))).toBe("TKE01:editorial_asset_invalid");
      // 512 KiB + 1 byte: within the base64 length bound, refused by the size bound.
      expect(await importWith(bytesAsset(Buffer.concat([ASSET.bytes, Buffer.alloc(512 * 1024 + 1 - ASSET.bytes.length)]), "image/webp", 1, 1))).toBe("TKE01:editorial_asset_too_large");
      expect(await importWith({ ...bytesAsset(png, "image/png", 4, 3), altFr: "sans mention" })).toBe("TKE01:editorial_fixture_label_required");
    });
    // Positive control: the same PNG, correct header size, labelled -> accepted.
    expect(await importWith(bytesAsset(png, "image/png", 4, 3))).toBe("ok");
    octNo += 1;
  });

  it("an incomplete month is imported as a draft, but its COMPUTED technical gate fails and it can never be ready", async () => {
    const psOnly = JSON.stringify(await monthLessons(w.t, "2026-10", { levels: ["PS"] }));
    const r = await call(w.ped, "public.teka_editorial_import_revision('TK-PKG-2026-10-FICTIF', $1::int, $2::jsonb, '[]'::jsonb)", [octNo, psOnly]);
    expect(r.ok && r.r.technicalGate).toBe(false);
    octNo += 1;
    const rev = { packageId: "TK-PKG-2026-10-FICTIF", revisionId: String((r as { r: Record<string, unknown> }).r.packageRevisionId), sha: String((r as { r: Record<string, unknown> }).r.manifestSha256), revisionNo: octNo };
    const [report] = await fx<{ report: { missing: string[]; pass: boolean } }>(w.t, "select report from editorial_qa_gate where package_revision_id = $1 and gate = 'technical'", [rev.revisionId]);
    expect(report!.report.pass).toBe(false);
    expect(report!.report.missing.every((m) => m.startsWith("GS:"))).toBe(true);
    expect((await ed.post(w.ped, `/revisions/${rev.revisionId}/transitions`, { manifestSha256: rev.sha, action: "submit_for_review" })).status).toBe(200);
    for (const gate of ["pedagogical", "linguistic", "media"]) {
      await ed.post(w.ped, `/revisions/${rev.revisionId}/gates`, { manifestSha256: rev.sha, gate, outcome: "pass", evidenceSha256: "1".repeat(64), evidenceReference: "[FICTIF] x", declaration: "[FICTIF] x" });
    }
    const ready = await ed.post(w.ped, `/revisions/${rev.revisionId}/transitions`, { manifestSha256: rev.sha, action: "mark_ready_for_owner" }, randomUUID());
    expect([ready.status, ((await ready.json()) as { code: string }).code]).toEqual([409, "gates_not_passed"]);
  });
});

describe("the fixture-only consolidation rule (D2-CONSOLIDATION-CANONICAL-SCOPE): SQL and Node agree; pure function calls, NO content inserted", () => {
  octoberWorld("edsqlconsol");

  it("a CANONICAL document on a review-only slot is refused by the accepted rule in BOTH validators; the same FICTIONAL document passes only with the fixture rule; a normal slot is unchanged", async () => {
    const crev = (await fx<{ id: string }>(w.t, "select id from curriculum_revision where sealed order by imported_at desc limit 1"))[0]!.id;
    const tagsOf = async (level: string, date: string): Promise<SlotTag[]> =>
      (await fx<{ kind: SlotTag["kind"]; competency_id: string; readiness_check: boolean }>(w.t, "select kind, competency_id, readiness_check from lesson_slot_tag where curriculum_revision_id = $1 and level = $2 and date = $3::date", [crev, level, date])).map(
        (x) => ({ kind: x.kind, competencyId: x.competency_id, readinessCheck: x.readiness_check }),
      );
    // LABELLED fixture connection: the internal helper is not executable by teka_app (never an authorisation assertion).
    const sqlIssues = async (doc: LessonContent) =>
      (await fx<{ i: string[] }>(w.t, "select public.teka_editorial_lesson_issues($1::jsonb, $2, $3, $4::date) as i", [JSON.stringify(doc), crev, doc.level, doc.date]))[0]!.i;
    const before = await count("select count(*)::int as n from lesson_revision", []);
    const sept = await monthLessons(w.t, "2026-09");
    const fictional = sept.find((l) => l.level === "PS" && l.date === "2026-09-21")!;
    const { fixtureNotice: _notice, ...rest } = fictional;
    void _notice;
    const canonical: LessonContent = { ...rest, contentOrigin: "canonical", title: "Leçon de consolidation" };
    const tags = await tagsOf("PS", "2026-09-21");
    expect(tags.every((t) => t.kind === "review")).toBe(true);
    expect(await sqlIssues(canonical)).toEqual(["observation_not_planned"]);
    expect(validateLesson(canonical, tags)).toEqual(["observation_not_planned"]);
    expect(validateLesson(canonical, tags, { fixtureConsolidationFallback: true })).toEqual(["observation_not_planned"]);
    expect(await sqlIssues(fictional)).toEqual([]);
    expect(validateLesson(fictional, tags, { fixtureConsolidationFallback: true })).toEqual([]);
    expect(validateLesson(fictional, tags)).toEqual(["observation_not_planned"]);
    // A slot with focus / observe ids: identical answers, fallback irrelevant.
    const normal = sept.find((l) => l.level === "GS" && l.competencyLinks.focus.length > 0)!;
    expect([await sqlIssues(normal), validateLesson(normal, await tagsOf("GS", normal.date))]).toEqual([[], []]);
    expect(await count("select count(*)::int as n from lesson_revision", [])).toBe(before);
    expect(await count("select count(*)::int as n from monthly_package where content_origin = 'canonical'", [])).toBe(0);
  });
});

/**
 * Phase 3E E1 (TK-PED-ADD-0001 v1): the five-argument helper of the AUTHORED migration 0020
 * (teka-lesson-rules/2) against validateLesson(..., { rules: "teka-lesson-rules/2" }). PREPARED for
 * Root's SQL gate, NOT run before it. Pure function calls through the LABELLED fixture connection
 * (the internal helpers are not executable by teka_app; never an authorisation assertion); the
 * documents are canonical-SHAPED synthetic contract witnesses, never genuine lessons, and nothing
 * is inserted. Issue codes are compared as sets (Node and SQL list them in different orders).
 */
describe("teka-lesson-rules/2 (migration 0020): SQL and Node agree on all 426 slots; the frozen four-argument helper is the rules/1 control; pure calls, NO content inserted", () => {
  octoberWorld("edsqlrules2");
  type Level = "PS" | "GS";
  const RULES2 = { rules: LESSON_RULES_CONSOLIDATION } as const;
  const sorted = (xs: readonly string[]) => [...xs].sort();
  const crevOf = async () => (await fx<{ id: string }>(w.t, "select id from curriculum_revision where sealed order by imported_at desc limit 1"))[0]!.id;
  const slotTags = async (crev: string) => {
    const rows = await fx<{ level: Level; date: string; kind: SlotTag["kind"]; competency_id: string; readiness_check: boolean }>(
      w.t,
      "select level, date::text as date, kind, competency_id, readiness_check from lesson_slot_tag where curriculum_revision_id = $1 order by level, date, kind, position",
      [crev],
    );
    const out = new Map<string, SlotTag[]>();
    for (const r of rows) {
      const k = `${r.level}:${r.date}`;
      out.set(k, [...(out.get(k) ?? []), { kind: r.kind, competencyId: r.competency_id, readinessCheck: r.readiness_check }]);
    }
    return out;
  };
  /**
   * The context-guarded competency ids of the SEALED projection (competency.context_guard: the
   * derived context_limited / SR-COLL guard). Root gate 02 item 7: a guarded observation priority
   * of a witness is watched as home-preparatory evidence only; test data, no new lesson rule.
   */
  const guardedOf = async (crev: string) =>
    new Set((await fx<{ id: string }>(w.t, "select id from competency where curriculum_revision_id = $1 and context_guard order by id", [crev])).map((x) => x.id));
  /**
   * A canonical-SHAPED synthetic witness (never a genuine lesson; pure calls only, never imported,
   * never reused by a future rehearsal import); `observe` overrides the priorities. Every priority,
   * the builder's default one included, is home_preparatory when its id is context-guarded.
   */
  const witness = (guarded: Set<string>, level: Level, date: string, tags: SlotTag[], observe?: string[]): LessonContent => {
    const { fixtureNotice: _notice, ...rest } = syntheticLesson(level, date, tags);
    void _notice;
    const l: LessonContent = { ...rest, contentOrigin: "canonical", title: `Témoin de contrat synthétique ${level} ${date}` };
    const scope = (id: string) => (guarded.has(id) ? ("home_preparatory" as const) : ("home" as const));
    l.observation = observe
      ? observe.map((id) => ({ competencyId: id, watchFor: "Témoin synthétique.", evidenceScope: scope(id) }))
      : l.observation.map((o) => ({ ...o, evidenceScope: scope(o.competencyId) }));
    return l;
  };
  const sqlV2 = async (crev: string, doc: LessonContent, rules: string | null = LESSON_RULES_CONSOLIDATION) =>
    (await fx<{ i: string[] }>(w.t, "select public.teka_editorial_lesson_issues($1::jsonb, $2, $3, $4::date, $5) as i", [JSON.stringify(doc), crev, doc.level, doc.date, rules]))[0]!.i;
  const sqlV1 = async (crev: string, doc: LessonContent) =>
    (await fx<{ i: string[] }>(w.t, "select public.teka_editorial_lesson_issues($1::jsonb, $2, $3, $4::date) as i", [JSON.stringify(doc), crev, doc.level, doc.date]))[0]!.i;
  const isConsolidation = (tags: SlotTag[]) => tags.length > 0 && tags.every((t) => t.kind === "review");

  it("every slot's canonical-shaped witness passes rules/2 in BOTH validators (426 / 426); the frozen four-argument helper equals rules/1 and refuses exactly the 19 consolidation witnesses", async () => {
    const crev = await crevOf();
    const all = await slotTags(crev);
    expect(all.size).toBe(426);
    const g = await guardedOf(crev);
    expect(g.size).toBeGreaterThan(0);
    const before = await count("select count(*)::int as n from lesson_revision", []);
    const refusedByLegacy: string[] = [];
    for (const [k, tags] of all) {
      const [level, date] = k.split(":") as [Level, string];
      const doc = witness(g, level, date, tags);
      expect([k, await sqlV2(crev, doc), validateLesson(doc, tags, RULES2)]).toEqual([k, [], []]);
      const legacy = await sqlV1(crev, doc);
      expect([k, sorted(legacy)]).toEqual([k, sorted(validateLesson(doc, tags))]);
      if (legacy.length > 0) {
        expect([k, legacy]).toEqual([k, ["observation_not_planned"]]);
        refusedByLegacy.push(k);
      }
    }
    expect(refusedByLegacy.length).toBe(19);
    expect(refusedByLegacy.every((k) => isConsolidation(all.get(k)!))).toBe(true);
    expect(await count("select count(*)::int as n from lesson_revision", [])).toBe(before);
    expect(await count("select count(*)::int as n from monthly_package where content_origin = 'canonical'", [])).toBe(0);
  });

  it("on the 19: every review id and distinct pair passes; 0 / 3 / duplicate / foreign priorities and tampered links are refused identically by SQL and Node; eligibility comes from the trusted slot tags", async () => {
    const crev = await crevOf();
    const all = await slotTags(crev);
    const consolidation = [...all].filter(([, tags]) => isConsolidation(tags));
    expect(consolidation).toHaveLength(19);
    const g = await guardedOf(crev);
    const agree = async (k: string, tags: SlotTag[], doc: LessonContent, expected: string[]) => {
      expect([k, sorted(await sqlV2(crev, doc)), sorted(validateLesson(doc, tags, RULES2))]).toEqual([k, sorted(expected), sorted(expected)]);
    };
    for (const [k, tags] of consolidation) {
      const [level, date] = k.split(":") as [Level, string];
      const review = tags.filter((t) => t.kind === "review").map((t) => t.competencyId);
      for (const id of review) await agree(k, tags, witness(g, level, date, tags, [id]), []);
      for (let i = 0; i < review.length; i++) for (let j = i + 1; j < review.length; j++) await agree(k, tags, witness(g, level, date, tags, [review[i]!, review[j]!]), []);
      await agree(k, tags, witness(g, level, date, tags, []), ["observation_count"]);
      await agree(k, tags, witness(g, level, date, tags, [review[0]!, review[0]!]), ["observation_duplicate"]);
      await agree(k, tags, witness(g, level, date, tags, [review[0]!, review[0]!, review[0]!]), ["observation_count", "observation_duplicate"]);
      const foreign = [...all].find(([k2, t2]) => k2 !== k && k2.startsWith(level) && t2.some((t) => t.kind !== "review" && !review.includes(t.competencyId)))!;
      const foreignId = foreign[1].find((t) => t.kind !== "review" && !review.includes(t.competencyId))!.competencyId;
      await agree(k, tags, witness(g, level, date, tags, [foreignId]), ["observation_not_planned"]);
      // Tampered links: an extra review id in the document is neither matrix-exact nor eligible.
      // Root gate 03 (E-A-MULTIPLICITY): the embedded revisits are now also checked against the
      // TRUSTED review tags, so the extra revisit adds embedded_revision_not_one_per_review (the E1
      // expectation listed only the first and last code; stricter, both validators).
      const base = witness(g, level, date, tags, [foreignId]);
      const tampered: LessonContent = {
        ...base,
        competencyLinks: { ...base.competencyLinks, review: [...base.competencyLinks.review, foreignId] },
        embeddedRevision: [...base.embeddedRevision, { competencyId: foreignId, minutes: 2, how: "Témoin synthétique." }],
      };
      await agree(k, tags, tampered, ["matrix_links_not_exact", "embedded_revision_not_one_per_review", "observation_not_planned"]);
    }
  });

  /**
   * Root gate 03 (finding E-A-MULTIPLICITY, R92): rules/2 enforces the exact one-per-id
   * multiplicity the accepted rules already require; the frozen four-argument helper keeps its
   * set answer (historical control). Every mutant is accepted by the FULL Zod contract first and
   * is built without mutating its witness; SQL and Node must give the same answer (as sets).
   *
   * Test harness only (CI run 44370760365, attempts 1 and 2: the single serial test exceeded the
   * unchanged 60 s Vitest timeout with no assertion failure): the exhaustive enumeration is split
   * MECHANICALLY into one test per level (PS, GS) plus one control test. The mutant builder, the
   * witness and every per-mutant assertion are unchanged; no timeout or retry is changed. The
   * original combined minimum (more than 426 cases over the 426 slots) is checked in the control
   * test from the SAME pure builder over the SAME two-level partition, and each level test pins
   * that it executed exactly the builder's planned cases for its 213 slots (no shared state).
   */
  const MULTIPLICITY_LEVELS: readonly Level[] = ["PS", "GS"];
  const SLOTS_PER_LEVEL = 213;
  const dup = (xs: readonly string[]) => [...xs, xs[0]!];
  const ifs = (id: string) => ({ competencyId: id, ifNotYetSeen: "Témoin synthétique." });
  const rev = (id: string) => ({ competencyId: id, minutes: 2, how: "Témoin synthétique." });
  const ind = (id: string) => ({ competencyId: id, indicators: ["Témoin synthétique 1.", "Témoin synthétique 2."] });
  /** The duplicate-per-constrained-structure mutants of one witness (pure; never mutates `doc`). */
  const multiplicityMutants = (doc: LessonContent): [string, LessonContent][] => {
    const mutants: [string, LessonContent][] = [];
    for (const kind of ["focus", "review", "observe"] as const)
      if (doc.competencyLinks[kind].length > 0) mutants.push(["matrix_links_not_exact", { ...doc, competencyLinks: { ...doc.competencyLinks, [kind]: dup(doc.competencyLinks[kind]) } }]);
    if (doc.competencyLinks.readinessChecks.length > 0)
      mutants.push(["readiness_checks_not_exact", { ...doc, competencyLinks: { ...doc.competencyLinks, readinessChecks: dup(doc.competencyLinks.readinessChecks.map((r) => r.competencyId)).map(ifs) } }]);
    if (doc.embeddedRevision.length > 0) mutants.push(["embedded_revision_not_one_per_review", { ...doc, embeddedRevision: dup(doc.embeddedRevision.map((r) => r.competencyId)).map(rev) }]);
    if (doc.successIndicators.length > 0) mutants.push(["success_indicators_not_one_per_focus", { ...doc, successIndicators: dup(doc.successIndicators.map((r) => r.competencyId)).map(ind) }]);
    return mutants;
  };
  /** The slots of one level, in the original enumeration order (level, date). */
  const levelSlots = (all: Map<string, SlotTag[]>, level: Level) => [...all].filter(([k]) => k.split(":")[0] === level);
  /** The planned number of mutants of one level (pure; same builder, same witnesses). */
  const plannedCases = (g: Set<string>, slots: [string, SlotTag[]][]) =>
    slots.reduce((n, [k, tags]) => {
      const [level, date] = k.split(":") as [Level, string];
      return n + multiplicityMutants(witness(g, level, date, tags)).length;
    }, 0);

  for (const lvl of MULTIPLICITY_LEVELS) {
    it(`exact multiplicity (${lvl}, all ${SLOTS_PER_LEVEL} slots): a duplicate in every constrained structure of every ${lvl} slot is refused by rules/2 in BOTH validators with exactly its code; the frozen helper and rules/1 keep the historical answer`, async () => {
      const crev = await crevOf();
      const all = await slotTags(crev);
      expect(all.size).toBe(426);
      const slots = levelSlots(all, lvl);
      expect(slots).toHaveLength(SLOTS_PER_LEVEL);
      const g = await guardedOf(crev);
      const planned = plannedCases(g, slots);
      expect(planned).toBeGreaterThan(0);
      const before = await count("select count(*)::int as n from lesson_revision", []);
      let cases = 0;
      let visited = 0;
      for (const [k, tags] of slots) {
        const [level, date] = k.split(":") as [Level, string];
        const doc = witness(g, level, date, tags);
        const snapshot = JSON.stringify(doc);
        const legacy = validateLesson(doc, tags);
        const mutants = multiplicityMutants(doc);
        for (const [code, m] of mutants) {
          expect([k, code, lessonContent.safeParse(m).success]).toEqual([k, code, true]);
          expect([k, code, await sqlV2(crev, m), validateLesson(m, tags, RULES2)]).toEqual([k, code, [code], [code]]);
          expect([k, code, sorted(await sqlV1(crev, m)), sorted(validateLesson(m, tags))]).toEqual([k, code, sorted(legacy), sorted(legacy)]);
          cases++;
        }
        expect([k, JSON.stringify(doc) === snapshot]).toEqual([k, true]);
        visited++;
      }
      expect(visited).toBe(SLOTS_PER_LEVEL);
      expect(cases).toBe(planned);
      expect(await count("select count(*)::int as n from lesson_revision", [])).toBe(before);
      expect(await count("select count(*)::int as n from monthly_package where content_origin = 'canonical'", [])).toBe(0);
    });
  }

  it("exact multiplicity (coverage and controls): the two level partitions cover all 426 slots with more than 426 cases; missing / wrong ids are refused with exactly their code; order and repeated service stay accepted", async () => {
    const crev = await crevOf();
    const all = await slotTags(crev);
    const g = await guardedOf(crev);
    const before = await count("select count(*)::int as n from lesson_revision", []);
    // Total coverage of the split: PS and GS are disjoint, 213 each, and together are exactly the 426 slots;
    // the original combined minimum holds over the same pure builder the level tests execute.
    expect(all.size).toBe(426);
    const parts = MULTIPLICITY_LEVELS.map((l) => levelSlots(all, l));
    expect(parts.map((p) => p.length)).toEqual([SLOTS_PER_LEVEL, SLOTS_PER_LEVEL]);
    expect(new Set(parts.flatMap((p) => p.map(([k]) => k)))).toEqual(new Set(all.keys()));
    expect(parts.reduce((n, p) => n + plannedCases(g, p), 0)).toBeGreaterThan(426);
    // Missing / wrong ids and a duplicate that also breaks the set: the same answers, each code once.
    const gs = all.get("GS:2026-09-02")!;
    const gsDoc = witness(g, "GS", "2026-09-02", gs);
    const b = gsDoc.competencyLinks.readinessChecks.map((r) => r.competencyId);
    for (const ids of [b.slice(1), [b[0]!, b[0]!, ...b.slice(2)]]) {
      const m: LessonContent = { ...gsDoc, competencyLinks: { ...gsDoc.competencyLinks, readinessChecks: ids.map(ifs) } };
      expect([ids, sorted(await sqlV2(crev, m)), sorted(validateLesson(m, gs, RULES2))]).toEqual([ids, ["readiness_checks_not_exact"], ["readiness_checks_not_exact"]]);
    }
    const ps = all.get("PS:2026-09-21")!;
    const psDoc = witness(g, "PS", "2026-09-21", ps);
    const r = psDoc.embeddedRevision.map((x) => x.competencyId);
    for (const ids of [r.slice(1), [r[0]!, r[0]!, ...r.slice(2)]]) {
      const m: LessonContent = { ...psDoc, embeddedRevision: ids.map(rev) };
      expect([ids, sorted(await sqlV2(crev, m)), sorted(validateLesson(m, ps, RULES2))]).toEqual([ids, ["embedded_revision_not_one_per_review"], ["embedded_revision_not_one_per_review"]]);
    }
    // Any order of the records, and one competency served by EVERY activity, stay accepted.
    for (const [k, tags] of [["PS:2026-09-02", all.get("PS:2026-09-02")!], ["GS:2026-09-02", gs]] as const) {
      const [level, date] = k.split(":") as [Level, string];
      const doc = witness(g, level, date, tags);
      const t0 = tags[0]!;
      const m: LessonContent = {
        ...doc,
        competencyLinks: {
          focus: [...doc.competencyLinks.focus].reverse(),
          review: [...doc.competencyLinks.review].reverse(),
          observe: [...doc.competencyLinks.observe].reverse(),
          readinessChecks: [...doc.competencyLinks.readinessChecks].reverse(),
        },
        embeddedRevision: [...doc.embeddedRevision].reverse(),
        successIndicators: [...doc.successIndicators].reverse(),
        activities: doc.activities.map((a) =>
          a.competencies.some((c) => c.tagKind === t0.kind && c.competencyId === t0.competencyId) ? a : { ...a, competencies: [...a.competencies, { tagKind: t0.kind, competencyId: t0.competencyId }] },
        ),
      };
      expect([k, lessonContent.safeParse(m).success, await sqlV2(crev, m), validateLesson(m, tags, RULES2)]).toEqual([k, true, [], []]);
    }
    expect(await count("select count(*)::int as n from lesson_revision", [])).toBe(before);
    expect(await count("select count(*)::int as n from monthly_package where content_origin = 'canonical'", [])).toBe(0);
  });

  it("the same rule for FICTIONAL content in this disposable database (no fixture-only branch in rules/2); the frozen rules/1 fixture accommodation is unchanged", async () => {
    const crev = await crevOf();
    const sept = await monthLessons(w.t, "2026-09");
    const all = await slotTags(crev);
    for (const doc of sept) {
      const tags = all.get(`${doc.level}:${doc.date}`)!;
      expect([doc.level, doc.date, await sqlV2(crev, doc), validateLesson(doc, tags, RULES2)]).toEqual([doc.level, doc.date, [], []]);
      expect([doc.level, doc.date, await sqlV1(crev, doc)]).toEqual([doc.level, doc.date, []]);
    }
  });

  it("only teka-lesson-rules/2 is accepted by the five-argument helper; an ill-typed document is answered exactly as the frozen helper answers it", async () => {
    const crev = await crevOf();
    const doc = witness(await guardedOf(crev), "PS", "2026-09-21", (await slotTags(crev)).get("PS:2026-09-21")!);
    for (const rules of ["teka-lesson-rules/1", "teka-lesson-rules/3", "", null]) {
      expect([rules, await sqlV2(crev, doc, rules)]).toEqual([rules, ["lesson_rules_version"]]);
    }
    const illTyped = (await fx<{ a: string[]; b: string[] }>(
      w.t,
      "select public.teka_editorial_lesson_issues('{\"observation\": 1}'::jsonb, $1, 'PS', '2026-09-21'::date, 'teka-lesson-rules/2') as a, public.teka_editorial_lesson_issues('{\"observation\": 1}'::jsonb, $1, 'PS', '2026-09-21'::date) as b",
      [crev],
    ))[0]!;
    expect(illTyped.a).toContain("schema_types");
    expect(illTyped.a).toEqual(illTyped.b);
  });

  it("ACL: neither overload is executable by teka_app or PUBLIC; both by teka_editor; the new one is an invoker owned like the frozen one; the runtime role's call is refused (42501)", async () => {
    const acl = await fx<{ sig: string; definer: boolean; vol: string; app: boolean; pub: boolean; editor: boolean; owner: string; cfg: string[] }>(
      w.t,
      `select pg_get_function_identity_arguments(p.oid) as sig, p.prosecdef as definer, p.provolatile::text as vol, has_function_privilege('teka_app', p.oid, 'EXECUTE') as app,
              has_function_privilege('public', p.oid, 'EXECUTE') as pub, has_function_privilege('teka_editor', p.oid, 'EXECUTE') as editor, pg_get_userbyid(p.proowner) as owner, p.proconfig as cfg
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'teka_editorial_lesson_issues' order by 1`,
    );
    expect(acl.map((x) => [x.sig, x.definer, x.vol, x.app, x.pub, x.editor, x.cfg])).toEqual([
      ["c jsonb, crev text, lvl text, d date", false, "s", false, false, true, ["search_path=pg_catalog, pg_temp"]],
      ["c jsonb, crev text, lvl text, d date, rules text", false, "s", false, false, true, ["search_path=pg_catalog, pg_temp"]],
    ]);
    expect(acl[0]!.owner).toBe(acl[1]!.owner);
    const o = await call(w.owner, "public.teka_editorial_lesson_issues('{}'::jsonb, 'x', 'PS', '2026-09-01', 'teka-lesson-rules/2')");
    expect(o.ok ? "ok" : o.code).toBe("42501");
    expect((await fx<{ n: number }>(w.t, "select count(*)::int as n from pg_proc where pg_get_userbyid(proowner) = 'teka_editor'"))[0]!.n).toBe(13);
  });
});

/**
 * Phase 3E A2 (migration 0021, AUTHORED, prepared for Root's SQL gate): the EFFECTIVE policy of
 * every new editorial revision is teka-lesson-rules/2. The import definer is called DIRECTLY as
 * teka_app with the pedagogical admin's controlled password_totp context (no Node / Zod parsing
 * in between); fictional synthetic content of this disposable database only; no owner acceptance.
 */
describe("effective teka-lesson-rules/2 (migration 0021): the import definer, the manifest, the computed report and the presentation state the SAME policy", () => {
  octoberWorld("edsqlrules2eff");
  const technical = async (rev: string) =>
    (await fx<{ report: Record<string, unknown> }>(w.t, "select report from editorial_qa_gate where package_revision_id = $1 and gate = 'technical' order by id", [rev])).map((x) => x.report);
  const manifestRules = async (rev: string) =>
    (await fx<{ k: boolean; v: unknown }>(w.t, "select manifest ? 'lessonRules' as k, manifest->'lessonRules' as v from package_revision where id = $1", [rev]))[0]!;

  it("the definer refuses 0 / 3 / duplicate / non-eligible observation priorities that the frozen rules/1 helper let through (cardinality, N00-SQL-OBS-CARDINALITY); writes nothing; the valid month then imports", async () => {
    const base = await monthLessons(w.t, "2026-10", { variant: "a2" });
    const i = base.findIndex((l) => l.level === "PS" && l.competencyLinks.review.length > 0 && l.competencyLinks.focus.length + l.competencyLinks.observe.length > 0);
    expect(i).toBeGreaterThanOrEqual(0);
    const one = base[i]!.observation[0]!;
    const other = [...base[i]!.competencyLinks.observe, ...base[i]!.competencyLinks.focus].find((id) => id !== one.competencyId) ?? one.competencyId;
    const reviewId = base[i]!.competencyLinks.review[0]!;
    const withObservation = (observation: LessonContent["observation"]) => JSON.stringify(base.map((l, j) => (j === i ? { ...l, observation } : l)));
    await unchangedEditorial(w.t, async () => {
      for (const [label, observation] of [
        ["zero", []],
        ["three", [one, { ...one, competencyId: other }, { ...one, watchFor: "[FICTIF] Encore." }]],
        ["duplicate", [one, { ...one, watchFor: "[FICTIF] Encore." }]],
        ["review id on a slot with focus / observe ids", [{ ...one, competencyId: reviewId }]],
      ] as [string, LessonContent["observation"]][]) {
        expect([label, refused(await call(w.ped, IMPORT, [octNo, withObservation(observation)]))]).toEqual([label, "TKE01:editorial_import_invalid"]);
      }
    });
    // The legacy helper alone would NOT have refused the zero / three / duplicate documents (membership only).
    const crev = (await fx<{ id: string }>(w.t, "select id from curriculum_revision where sealed order by imported_at desc limit 1"))[0]!.id;
    for (const observation of [[], [one, one]]) {
      const doc = { ...base[i]!, observation };
      expect((await fx<{ v1: string[] }>(w.t, "select public.teka_editorial_lesson_issues($1::jsonb, $2, $3, $4::date) as v1", [JSON.stringify(doc), crev, doc.level, doc.date]))[0]!.v1).toEqual([]);
    }
    const ok = await call(w.ped, IMPORT, [octNo, JSON.stringify(base)]);
    expect(refused(ok)).toBe("ok");
    octNo += 1;
    const rev = String((ok as { r: Record<string, unknown> }).r.packageRevisionId);
    expect(await manifestRules(rev)).toEqual({ k: true, v: "teka-lesson-rules/2" });
    expect((await technical(rev)).map((r) => [r.lessonRules, r.lessonRulesSource, r.pass])).toEqual([["teka-lesson-rules/2", "manifest", true]]);
  });

  it("Root gate 03 (E-A-MULTIPLICITY): the definer refuses a duplicate focus link, indicator group, embedded revisit or readiness check that the frozen rules/1 helper lets through; writes nothing", async () => {
    const base = await monthLessons(w.t, "2026-10", { variant: "a3" });
    const at = (pred: (l: LessonContent) => boolean) => {
      const i = base.findIndex(pred);
      expect(i).toBeGreaterThanOrEqual(0);
      return i;
    };
    const f = at((l) => l.competencyLinks.focus.length > 0);
    const r = at((l) => l.embeddedRevision.length > 0);
    const b = at((l) => l.level === "GS" && l.competencyLinks.readinessChecks.length > 0);
    const mutants: [string, number, LessonContent][] = [
      ["duplicate focus link", f, { ...base[f]!, competencyLinks: { ...base[f]!.competencyLinks, focus: [...base[f]!.competencyLinks.focus, base[f]!.competencyLinks.focus[0]!] } }],
      ["duplicate indicator group", f, { ...base[f]!, successIndicators: [...base[f]!.successIndicators, base[f]!.successIndicators[0]!] }],
      ["duplicate embedded revisit", r, { ...base[r]!, embeddedRevision: [...base[r]!.embeddedRevision, base[r]!.embeddedRevision[0]!] }],
      [
        "duplicate readiness check",
        b,
        { ...base[b]!, competencyLinks: { ...base[b]!.competencyLinks, readinessChecks: [...base[b]!.competencyLinks.readinessChecks, base[b]!.competencyLinks.readinessChecks[0]!] } },
      ],
    ];
    const crev = (await fx<{ id: string }>(w.t, "select id from curriculum_revision where sealed order by imported_at desc limit 1"))[0]!.id;
    for (const [label, , doc] of mutants) {
      // Accepted by the full Zod contract and by the frozen four-argument helper (set comparison).
      expect([label, lessonContent.safeParse(doc).success]).toEqual([label, true]);
      expect([label, (await fx<{ v1: string[] }>(w.t, "select public.teka_editorial_lesson_issues($1::jsonb, $2, $3, $4::date) as v1", [JSON.stringify(doc), crev, doc.level, doc.date]))[0]!.v1]).toEqual([label, []]);
    }
    await unchangedEditorial(w.t, async () => {
      for (const [label, i, doc] of mutants) {
        const lessons = JSON.stringify(base.map((l, j) => (j === i ? doc : l)));
        expect([label, refused(await call(w.ped, IMPORT, [octNo, lessons]))]).toEqual([label, "TKE01:editorial_import_invalid"]);
      }
    });
  });

  it("the September revision (route import; 6 consolidation slots observing a review id) states rules/2 in its manifest and in its stored computed report, which passed; no caller could choose another version", async () => {
    const [sept] = await fx<{ id: string }>(w.t, "select r.id from package_revision r where r.package_id = 'TK-PKG-2026-09-FICTIF' order by r.revision_no");
    expect(await manifestRules(sept!.id)).toEqual({ k: true, v: "teka-lesson-rules/2" });
    const [report] = await technical(sept!.id);
    expect([report!.lessonRules, report!.lessonRulesSource, report!.pass, report!.lessonIssues]).toEqual(["teka-lesson-rules/2", "manifest", true, []]);
    // Every revision of this world was imported after 0021: every manifest carries rules/2.
    expect(await fx(w.t, "select distinct manifest->>'lessonRules' as v from package_revision")).toEqual([{ v: "teka-lesson-rules/2" }]);
    // A recomputation of the stored report gives the same policy and the same answer.
    const again = (await fx<{ r: Record<string, unknown> }>(w.t, "select public.teka_editorial_technical_report($1::uuid) as r", [sept!.id]))[0]!.r;
    expect(again).toEqual(report);
  });

  it("a NEW presentation states the policy of the exact stored manifest (lessonRules + source), bound by the summary digest", async () => {
    const rev = await freshOctober();
    const pid = await present(w, rev);
    const [p] = await fx<{ s: Record<string, unknown>; h: string; ok: boolean }>(
      w.t,
      "select summary as s, summary_sha256 as h, summary_sha256 = public.teka_jsonb_sha256(summary) as ok from editorial_presentation where id = $1",
      [pid],
    );
    expect([p!.s.lessonRules, p!.s.lessonRulesSource, p!.s.manifestSha256, p!.ok]).toEqual(["teka-lesson-rules/2", "manifest", rev.sha, true]);
  });

  it("the new helper and the guard are internal: the runtime role cannot call the helper (42501); still exactly the 13 teka_editor definers", async () => {
    const o = await call(w.owner, "public.teka_editorial_manifest_rules('{}'::jsonb)");
    expect(o.ok ? "ok" : o.code).toBe("42501");
    const acl = await fx<{ n: string; sd: boolean; app: boolean; editor: boolean; pub: boolean; trig: boolean }>(
      w.t,
      `select p.proname as n, p.prosecdef as sd, has_function_privilege('teka_app', p.oid, 'EXECUTE') as app, has_function_privilege('teka_editor', p.oid, 'EXECUTE') as editor,
              has_function_privilege('public', p.oid, 'EXECUTE') as pub, p.prorettype = 'trigger'::regtype as trig
         from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'teka\\_editorial\\_manifest\\_rules%' order by 1`,
    );
    expect(acl).toEqual([
      { n: "teka_editorial_manifest_rules", sd: false, app: false, editor: true, pub: false, trig: false },
      { n: "teka_editorial_manifest_rules_guard", sd: false, app: false, editor: false, pub: false, trig: true },
    ]);
    expect((await fx<{ n: number }>(w.t, "select count(*)::int as n from pg_proc where pg_get_userbyid(proowner) = 'teka_editor'"))[0]!.n).toBe(13);
  });
});

/**
 * Phase 3E A2: the manifest policy FAILS CLOSED. LABELLED PRIVILEGED ARRANGEMENTS on the superuser
 * fixture connection of this disposable database, each inside a transaction that is ROLLED BACK
 * (nothing is ever committed; the canonical-shaped rows below are negative controls, never content).
 */
describe("the manifest lesson-rules guard: unknown, ill-typed or explicit rules/1 versions and canonical manifests without rules/2 are refused; legacy fictional manifests keep rules/1", () => {
  octoberWorld("edsqlrulesguard");
  const crevOf = async () => (await fx<{ id: string }>(w.t, "select id from curriculum_revision where sealed order by imported_at desc limit 1"))[0]!.id;
  /** One rolled-back transaction of the fixture connection; the SQLSTATE:constraint of its first error, or "ok". */
  const rolledBack = async (fn: (c: pg.Client) => Promise<unknown>): Promise<string> => {
    const c = await trackedClient(w.t.fixtureUrl);
    try {
      await c.query("begin");
      return await fn(c).then(
        () => "ok",
        (e: { code?: string; constraint?: string }) => `${e.code ?? "error"}:${e.constraint ?? ""}`,
      );
    } finally {
      await endTracked(c, "rollback");
    }
  };
  /** A package revision row whose manifest passes the 0012 scope guard; `rules` = the lessonRules entry (absent when undefined). */
  const insertRevision = async (c: pg.Client, pkg: string, origin: string, month: string, rules: { value: unknown } | undefined) => {
    const crev = await crevOf();
    const next = 1 + (await c.query<{ n: number }>("select coalesce(max(revision_no), 0)::int as n from package_revision where package_id = $1", [pkg])).rows[0]!.n;
    const manifest: Record<string, unknown> = {
      packageId: pkg,
      revisionNo: next,
      contentOrigin: origin,
      curriculumRevisionId: crev,
      month,
      levels: ["PS", "GS"],
      lessons: [{ level: "PS", date: `${month}-13`, contentSha256: "0".repeat(64) }],
    };
    if (rules) manifest.lessonRules = rules.value;
    return c.query<{ id: string }>(
      "insert into package_revision (package_id, content_origin, curriculum_revision_id, academic_year_id, revision_no, manifest, manifest_sha256) values ($1, $2, $3, '2026-2027', $4, $5::jsonb, public.teka_jsonb_sha256($5::jsonb)) returning id",
      [pkg, origin, crev, next, JSON.stringify(manifest)],
    );
  };
  const FICTIF = "TK-PKG-2026-10-FICTIF";

  it("fictional: unknown, ill-typed, empty, null and explicit rules/1 values are refused (23514 package_revision_lesson_rules); rules/2 and the legacy absent key are accepted", async () => {
    for (const value of ["teka-lesson-rules/3", "teka-lesson-rules/1", "", null, 2, ["teka-lesson-rules/2"], { v: "teka-lesson-rules/2" }, "TEKA-LESSON-RULES/2", "teka-lesson-rules/2 "]) {
      expect([value, await rolledBack((c) => insertRevision(c, FICTIF, "fictional_fixture", "2026-10", { value }))]).toEqual([value, "23514:package_revision_lesson_rules"]);
    }
    expect(await rolledBack((c) => insertRevision(c, FICTIF, "fictional_fixture", "2026-10", { value: "teka-lesson-rules/2" }))).toBe("ok");
    expect(await rolledBack((c) => insertRevision(c, FICTIF, "fictional_fixture", "2026-10", undefined))).toBe("ok");
  });

  // Phase 3E (migration 0022) changes ONE outcome below, by design: the 0021 lesson-rules guard still fires
  // first (trigger name order) and keeps refusing a canonical manifest without the key or with rules/1
  // (unchanged); a canonical rules/2 manifest that passed it in 0021 is now refused by the 0022 scope guard
  // (package_revision_execution_scope), because canonical content needs a manifest executionScope equal to
  // the class of a SEALED database, and this disposable database is unsealed (class fictional_fixture).
  // The positive canonical path is covered by tests/integration/editorial-canonical.test.ts (sealed rehearsal).
  it("canonical (negative controls, rolled back): a manifest without the key or with rules/1 is refused (0021); a rules/2 manifest, with or without a scope, is refused on this unsealed database (0022); nothing canonical remains", async () => {
    const canonical = async (c: pg.Client, rules: { value: unknown } | undefined, scope?: string) => {
      await c.query(
        "insert into monthly_package (id, academic_year_id, curriculum_revision_id, month, levels, content_origin) values ('TK-PKG-2026-11', '2026-2027', $1, '2026-11', array['PS','GS'], 'canonical')",
        [await crevOf()],
      );
      if (scope === undefined) return insertRevision(c, "TK-PKG-2026-11", "canonical", "2026-11", rules);
      // Same row with an executionScope in the manifest (still hash-bound by the 0012 guard).
      const crev = await crevOf();
      const manifest = { packageId: "TK-PKG-2026-11", revisionNo: 1, contentOrigin: "canonical", curriculumRevisionId: crev, month: "2026-11", levels: ["PS", "GS"], lessons: [{ level: "PS", date: "2026-11-13", contentSha256: "0".repeat(64) }], lessonRules: rules?.value, executionScope: scope };
      return c.query(
        "insert into package_revision (package_id, content_origin, curriculum_revision_id, academic_year_id, revision_no, manifest, manifest_sha256) values ('TK-PKG-2026-11', 'canonical', $1, '2026-2027', 1, $2::jsonb, public.teka_jsonb_sha256($2::jsonb))",
        [crev, JSON.stringify(manifest)],
      );
    };
    expect(await rolledBack((c) => canonical(c, undefined))).toBe("23514:package_revision_lesson_rules");
    expect(await rolledBack((c) => canonical(c, { value: "teka-lesson-rules/1" }))).toBe("23514:package_revision_lesson_rules");
    expect(await rolledBack((c) => canonical(c, { value: "teka-lesson-rules/2" }))).toBe("23514:package_revision_execution_scope");
    expect(await rolledBack((c) => canonical(c, { value: "teka-lesson-rules/2" }, "canonical_rehearsal"))).toBe("23514:package_revision_execution_scope");
    expect(await rolledBack((c) => canonical(c, { value: "teka-lesson-rules/2" }, "canonical_local"))).toBe("23514:package_revision_execution_scope");
    expect(await count("select count(*)::int as n from monthly_package where content_origin = 'canonical'", [])).toBe(0);
    expect(await count("select count(*)::int as n from package_revision where content_origin = 'canonical'", [])).toBe(0);
  });

  it("the computed report fails closed on a stored manifest with an unsupported version (row forced past the guard with session_replication_role = replica, rolled back)", async () => {
    const outcome = await rolledBack(async (c) => {
      await c.query("set local session_replication_role = replica");
      const r = await insertRevision(c, FICTIF, "fictional_fixture", "2026-10", { value: "teka-lesson-rules/3" });
      await c.query("set local session_replication_role = origin");
      await c.query("select public.teka_editorial_technical_report($1::uuid)", [r.rows[0]!.id]);
    });
    expect(outcome).toBe("23514:package_revision_lesson_rules");
    expect(await count("select count(*)::int as n from package_revision where manifest->>'lessonRules' = 'teka-lesson-rules/3'", [])).toBe(0);
  });
});

/**
 * Phase 3E A2: the LEGACY fixture path is preserved. The test-only seeder (tests/fixtures/learning,
 * validateLesson default = rules/1, a manifest WITHOUT lessonRules) still writes its six fictional
 * October lessons through the new guard, and a recomputed technical report keeps their historical
 * rule (rules/1, legacy_default): old evidence is never relabelled as rules/2.
 */
describe("legacy fictional fixture manifests (the test-only seeder) keep teka-lesson-rules/1", () => {
  const legacy = isolatedWorld("edsqllegacyrules", async (world) => {
    w = world;
    return seedFictionalLessons(world.t.fixtureUrl, { decision: null });
  });

  it("the seeded manifest has no lessonRules; its recomputed report states rules/1 from the legacy default and the frozen helper's (empty) issues", async () => {
    const rev = legacy.s.packageRevisionId;
    expect((await fx<{ k: boolean }>(w.t, "select manifest ? 'lessonRules' as k from package_revision where id = $1", [rev]))[0]!.k).toBe(false);
    const r = (await fx<{ r: Record<string, unknown> }>(w.t, "select public.teka_editorial_technical_report($1::uuid) as r", [rev]))[0]!.r;
    expect([r.lessonRules, r.lessonRulesSource, r.lessonIssues]).toEqual(["teka-lesson-rules/1", "legacy_default", []]);
    expect(await fx<{ v: string }>(w.t, "select public.teka_editorial_manifest_rules(manifest) as v from package_revision where id = $1", [rev])).toEqual([{ v: "teka-lesson-rules/1" }]);
  });
});

describe("QA gate method domain (D2-QA-METHOD-DOMAIN): exactly computed / declared", () => {
  octoberWorld("edsqlqamethod");

  it("any other method is refused by the 0018 guard AND by the 0017 CHECK (labelled privileged fixture inserts, rolled back); positive control 'declared'", async () => {
    const insert = (method: string) =>
      `insert into editorial_qa_gate (package_revision_id, manifest_sha256, gate, outcome, method, evidence_sha256, evidence_reference, declaration, report, actor_user_id, actor_role)
       values ($1, $2, 'pedagogical', 'pass', '${method}', repeat('1', 64), '[FICTIF] x', '[FICTIF] Déclaration de test', null, $3, 'pedagogical_admin')`;
    const attempt = async (method: string, triggers: boolean): Promise<string> => {
      const c = new pg.Client({ connectionString: w.t.fixtureUrl });
      await c.connect();
      try {
        await c.query("begin");
        if (!triggers) await c.query("set local session_replication_role = replica");
        await c.query(insert(method), [oct.revisionId, oct.sha, w.ped.userId]);
        return "inserted";
      } catch (e) {
        const x = e as { code?: string; constraint?: string };
        return `${x.code ?? "error"}:${x.constraint ?? ""}`;
      } finally {
        await c.query("rollback").catch(() => undefined);
        await c.end();
      }
    };
    await unchangedEditorial(w.t, async () => {
      for (const m of ["declared-by-script", "Declared", "human"]) {
        expect([m, await attempt(m, true)]).toEqual([m, "23514:editorial_qa_gate_method_check"]); // the guard
        expect([m, await attempt(m, false)]).toEqual([m, "23514:editorial_qa_gate_method_check"]); // the CHECK alone
      }
      expect(await attempt("declared", true)).toBe("inserted");
    });
  });
});

describe("shared media across packages (D2-IMPORT-POST-ASSET-WAIT-SESSION): the media keys are waited for BEFORE the fresh clock", () => {
  // The positive control creates a new (undecided) September revision: this block has its own world.
  octoberWorld("edsqlmedia");
  const png = (rgb: string) => sharp({ create: { width: 3, height: 2, channels: 3, background: rgb } }).png().toBuffer();
  const latestOf = (pkg: string) => count("select coalesce(max(revision_no), 0)::int as n from package_revision where package_id = $1", [pkg]);

  /**
   * An October import of `asset` by the pedagogical admin, left OPEN (uncommitted) until commit().
   * Tracked: if the import itself fails, its client is rolled back and closed at once (Root's 08
   * diagnosis: that client stayed in a failed transaction until the FORCE drop -> 57P01).
   */
  async function openOctoberImport(asset: Record<string, unknown>): Promise<{ commit: () => Promise<void> }> {
    const lessons = JSON.stringify(await monthLessons(w.t, "2026-10", { illustrate: String(asset.mediaSha256), variant: `open-${String(asset.mediaSha256).slice(0, 6)}` }));
    const c = await trackedClient(w.t.appUrl);
    try {
      await c.query("begin");
      await setContext(c, w.ped);
      await c.query("select public.teka_editorial_import_revision('TK-PKG-2026-10-FICTIF', $1::int, $2::jsonb, $3::jsonb) as r", [octNo, lessons, JSON.stringify([asset])]);
    } catch (e) {
      await endTracked(c, "rollback").catch(() => undefined);
      throw e;
    }
    return {
      commit: async () => {
        await endTracked(c, "commit");
        octNo += 1;
      },
    };
  }

  it("another adult's import of ANOTHER package sharing the same new image waits on the media key; if its session crosses the idle limit meanwhile it is refused and keeps nothing; a valid delayed import succeeds", async () => {
    const other = await makeStaff(w.h, w.t, "edsql.media", ["pedagogical_admin"]);
    const SEPT = "TK-PKG-2026-09-FICTIF";

    // 1. Negative: valid when it starts (1796 s idle), > 30 min once the media key is granted.
    const a1 = rasterAsset(await png("#13579b"), "image/png", 3, 2);
    const sept1 = await latestOf(SEPT);
    const lessons1 = JSON.stringify(await monthLessons(w.t, "2026-09", { illustrate: String(a1.mediaSha256), variant: "media-wait-1" }));
    const holder1 = await openOctoberImport(a1);
    expect(await age("update auth_session set teka_last_activity_at = clock_timestamp() - interval '1796 seconds' where id = $1", [other.sessionId])).toBe(1);
    const late = call(other, `public.teka_editorial_import_revision('${SEPT}', $1::int, $2::jsonb, $3::jsonb)`, [sept1, lessons1, JSON.stringify([a1])]);
    await waitForLockWaiters(w.t, 1); // different package and adult: only the media key is shared
    await sleep(6_000);
    await holder1.commit();
    expect(refused(await late)).toBe("TKE01:editorial_session_expired");
    expect(await latestOf(SEPT)).toBe(sept1);
    expect(await count("select count(*)::int as n from editorial_asset_descriptor where created_by_user_id = $1", [other.userId])).toBe(0);
    expect(await count("select count(*)::int as n from editorial_media where sha256 = $1", [a1.mediaSha256])).toBe(1); // the holder's, once
    await fx(w.t, "update auth_session set teka_last_activity_at = clock_timestamp() where id = $1", [other.sessionId]); // arrangement undone (forward only)

    // 2. Positive control: same arrangement, a session that stays valid across the wait.
    const a2 = rasterAsset(await png("#2468ac"), "image/png", 3, 2);
    const lessons2 = JSON.stringify(await monthLessons(w.t, "2026-09", { illustrate: String(a2.mediaSha256), variant: "media-wait-2" }));
    const holder2 = await openOctoberImport(a2);
    const delayed = call(other, `public.teka_editorial_import_revision('${SEPT}', $1::int, $2::jsonb, $3::jsonb)`, [sept1, lessons2, JSON.stringify([a2])]);
    await waitForLockWaiters(w.t, 1);
    await sleep(1_000);
    await holder2.commit();
    const ok = await delayed;
    expect(refused(ok)).toBe("ok");
    expect(await latestOf(SEPT)).toBe(sept1 + 1);
    expect(await count("select count(*)::int as n from editorial_revision_asset a join package_revision r on r.id = a.package_revision_id where r.package_id = $1 and r.revision_no = $2 and a.media_sha256 = $3", [SEPT, sept1 + 1, a2.mediaSha256])).toBe(1);
    expect(await count("select count(*)::int as n from editorial_media where sha256 = $1", [a2.mediaSha256])).toBe(1);
  });
});
