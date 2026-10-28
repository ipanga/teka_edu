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
 * - the fixture-only consolidation rule and the QA method domain (pure SQL / labelled inserts).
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
import { validateLesson, type LessonContent, type SlotTag } from "@/shared/contracts/lesson";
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
    await waitForLockWaiters(w.t, 2); // staff_guard, then auth_user FOR UPDATE: waits for the editorial adult lock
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
