/**
 * Phase 3B.3 staff MFA through the REAL handlers (native wrapper, /api/v1/mfa/*, account
 * routes), the real pinned library and real PostgreSQL 17 as the restricted runtime role
 * teka_app (disposable database). Controlled test clock: vi.setSystemTime on the JS Date
 * (TOTP slots only; every expiry is decided by the database clock). Live TOTP secrets,
 * codes, recovery codes and challenge tokens are registered and compared as booleans only.
 */
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { decideStaffArea } from "@/server/authz/policy";
import { SESSION_COOKIE } from "@/server/config/cookies";
import { bankFormat, parseA2Bank } from "@/server/mfa/recovery-codes";
import { A2_DISPLAY_FORMAT } from "@/shared/recovery-code-format";
import { cookieJar, createHarness, type Harness } from "./helpers/auth-harness";
import { actorFor, resetRateLimits, resolutionFor, signIn, verifiedAdult } from "./helpers/flows";
import { advanceSlots, base32Decode, clearsMfaCookie, codeAt, enrol, factorSecret, mfaSignIn, passwordStep, pendingSecret, staffAdult, storedBankOf } from "./helpers/mfa";
import { noRegisteredSecret, registerSecret, same } from "./helpers/secrets";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
beforeAll(async () => {
  t = await createTestDb("mfaflows");
  h = createHarness(t);
});
afterAll(async () => t?.drop());
beforeEach(async () => resetRateLimits(h));
afterEach(() => {
  vi.useRealTimers();
});

const json = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;
const code = async (r: Response) => [r.status, ((await r.clone().json()) as { code?: string }).code];
const q = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) => (await h.db.execute<T>(query)).rows;
const sessionCount = async (userId: string) => (await q<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${userId}`))[0]!.n;
const epochOf = async (userId: string) => Number((await q<{ e: string }>(sql`select security_epoch::text as e from auth_security_state where user_id = ${userId}`))[0]!.e);
const mfaState = async (userId: string) => (await q<{ failed_count: number; locked: boolean; last: string | null }>(sql`
  select failed_count, (locked_until is not null and locked_until > statement_timestamp()) as locked, last_totp_counter::text as last from auth_mfa_state where user_id = ${userId}`))[0];

describe("staff enrolment (pending staff bootstrap)", () => {
  it("a provisioned Superadmin's correct password yields ONLY a limited enrolment challenge: no session, one path-scoped strict cookie", async () => {
    const a = await staffAdult(h, t, "mfa.enrol.ch");
    const { res, mfa, status } = await passwordStep(h, a.email);
    expect([res.status, status]).toEqual([200, "mfa_enrollment_required"]);
    expect(res.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`))).toBe(false);
    expect(mfa).not.toBe("");
    expect(await sessionCount(a.userId)).toBe(0);
    const rows = await q<{ purpose: string; epoch_ok: boolean; ttl_ok: boolean }>(sql`
      select ch.purpose, ch.security_epoch = st.security_epoch as epoch_ok,
        ch.expires_at - ch.created_at = interval '15 minutes' as ttl_ok
      from auth_mfa_challenge ch join auth_security_state st on st.user_id = ch.user_id where ch.user_id = ${a.userId} and ch.consumed_at is null`);
    expect(rows).toEqual([{ purpose: "enrollment", epoch_ok: true, ttl_ok: true }]);
    // The challenge is not a session anywhere: no actor, account routes 401, no family context.
    expect(await actorFor(h, mfa)).toBeNull();
    expect(await code(await h.call("GET", "/api/v1/account", { cookie: mfa }))).toEqual([401, "unauthenticated"]);
    expect(await code(await h.call("GET", "/api/v1/account/sessions", { cookie: mfa }))).toEqual([401, "unauthenticated"]);
    // Wrong password: the generic answer, no challenge.
    const wrong = await passwordStep(h, a.email, "ce nest pas le bon mot de passe du tout");
    expect([wrong.res.status, wrong.mfa]).toEqual([401, ""]);
    const state = await h.call("POST", "/api/v1/mfa/state", { cookie: mfa, body: {} });
    expect(await json(state)).toMatchObject({ purpose: "enrollment", step: "start", staff: true });
  });

  it("enrolment start shows the key once (no-store) and the manual key is the stored secret; the FIRST code is verified before activation; no session is created", async () => {
    const a = await staffAdult(h, t, "mfa.enrol.ok");
    const { mfa } = await passwordStep(h, a.email);
    const start = await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfa, body: {} });
    expect(start.status).toBe(200);
    expect(start.headers.get("cache-control")).toContain("no-store");
    const body = await json<{ qrSvg: string; manualKey: string; issuer: string; restartsLeft: number }>(start);
    registerSecret(body.manualKey);
    expect(body.qrSvg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect([body.issuer, body.restartsLeft]).toEqual(["Teka Edu", 2]);
    const secret = await pendingSecret(h, a.userId);
    expect(same(base32Decode(body.manualKey).toString("utf8"), secret)).toBe(true);
    // Not active yet: no factor row, flag false; the plugin table never holds a pending row.
    expect(await q(sql`select id from auth_two_factor where user_id = ${a.userId}`)).toEqual([]);
    // A wrong first code: refused, counted (challenge attempt + account-global failure).
    const bad = await h.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: mfa, body: { code: "000000" } });
    expect(await code(bad)).toEqual([401, "mfa_code_invalid"]);
    expect((await mfaState(a.userId))!.failed_count).toBe(1);
    const epochBefore = await epochOf(a.userId);
    const ok = await h.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: mfa, body: { code: await codeAt(secret) } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toContain("no-store");
    const done = await json<{ status: string; recoveryCodes: string[] }>(ok);
    done.recoveryCodes.forEach((c) => registerSecret(c));
    expect(done.status).toBe("enrolled");
    expect(done.recoveryCodes).toHaveLength(10);
    // Phase 4 Stage 4.0: A2 display form only; the stored bank is hash-only (no code in it).
    expect(done.recoveryCodes.every((c) => A2_DISPLAY_FORMAT.test(c))).toBe(true);
    const bank = await storedBankOf(h, a.userId);
    expect(bankFormat(bank) === "a2" && parseA2Bank(bank)?.length === 10).toBe(true);
    expect(done.recoveryCodes.some((c) => bank.includes(c) || bank.includes(registerSecret(c.replace(/-/g, ""))))).toBe(false);
    expect(clearsMfaCookie(ok)).toBe(true);
    expect(ok.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`))).toBe(false);
    const f = await q<{ verified: boolean; enabled: boolean }>(sql`select f.verified, u.two_factor_enabled as enabled from auth_two_factor f join auth_user u on u.id = f.user_id where f.user_id = ${a.userId}`);
    expect(f).toEqual([{ verified: true, enabled: true }]);
    expect(same(await factorSecret(h, a.userId), secret)).toBe(true);
    expect(await epochOf(a.userId)).toBe(epochBefore + 1);
    expect(await sessionCount(a.userId)).toBe(0);
    expect(await q(sql`select id from auth_mfa_challenge where user_id = ${a.userId}`)).toEqual([]);
    expect(h.mailer.last("notice", a.email)?.notice).toBe("mfa_enrolled");
    // Audit and mail carry no secret, key or code.
    const audit = await t.migratorHandle().db.execute<{ m: string }>(sql`select coalesce(metadata::text, '') || action as m from audit_event where actor_user_id = ${a.userId}`);
    expect(audit.rows.every((r) => noRegisteredSecret(r.m))).toBe(true);
    // Mails legitimately carry their own (registered) links: check the MFA material itself.
    const material = [secret, body.manualKey, mfa.slice(mfa.indexOf("=") + 1), ...done.recoveryCodes];
    const mails = JSON.stringify(h.mailer.sent);
    expect(material.every((v) => v.length > 0 && !mails.includes(v))).toBe(true);
    // The used challenge cookie is now invalid.
    expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfa, body: {} }))).toEqual([410, "mfa_challenge_invalid"]);
  });

  it("the enrolment code's slot is claimed: the same code cannot sign in; the NEXT code opens a password_totp staff session (8 h absolute) with the MFA-verified safe state", async () => {
    advanceSlots(0); // TD-19 (07-C): frozen clock, the replay is the EXACT enrolment code (no boundary can make it a new one)
    const a = await staffAdult(h, t, "mfa.enrol.next");
    const { secret } = await enrol(h, a);
    const { mfa, status } = await passwordStep(h, a.email);
    expect(status).toBe("mfa_required");
    const replay = await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, 0) } });
    expect(await code(replay)).toEqual([401, "mfa_code_invalid"]);
    expect(await sessionCount(a.userId)).toBe(0);
    const ok = await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, 1) } });
    expect(ok.status).toBe(200);
    expect(await json(ok)).toEqual({ status: "signed_in" });
    expect(clearsMfaCookie(ok)).toBe(true);
    const cookie = cookieJar(ok);
    const rows = await q<{ assurance: string; lifetime: string; absolute_ok: boolean; proof_ok: boolean }>(sql`
      select s.teka_assurance as assurance, s.teka_lifetime as lifetime,
        s.expires_at <= s.teka_authenticated_at + interval '8 hours' as absolute_ok,
        s.teka_proof_security_epoch = st.security_epoch as proof_ok
      from auth_session s join auth_security_state st on st.user_id = s.user_id where s.user_id = ${a.userId}`);
    expect(rows).toEqual([{ assurance: "password_totp", lifetime: "staff_absolute", absolute_ok: true, proof_ok: true }]);
    const r = await resolutionFor(h, cookie);
    expect(r.kind).toBe("actor");
    if (r.kind !== "actor") return;
    expect([r.actor.staffRoles, r.actor.assurance, r.actor.memberships]).toEqual([["superadmin"], "password_totp", []]);
    expect(decideStaffArea(r, "admin")).toEqual({ allow: false, status: 403, code: "staff_functions_unavailable" });
    // A Superadmin is NOT the editorial owner.
    expect(decideStaffArea(r, "pedagogie")).toEqual({ allow: false, status: 403, code: "forbidden" });
    // The used sign-in challenge is single-use.
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, 1) } }))).toEqual([410, "mfa_challenge_invalid"]);
  });

  it("every global role requires MFA: pedagogical admin and editorial owner get an enrolment challenge, never a password session", async () => {
    for (const role of ["pedagogical_admin", "editorial_owner"] as const) {
      const a = await staffAdult(h, t, `mfa.role.${role.slice(0, 5)}`, role);
      const { res, status } = await passwordStep(h, a.email);
      expect([role, res.status, status]).toEqual([role, 200, "mfa_enrollment_required"]);
      expect(await sessionCount(a.userId)).toBe(0);
    }
  });

  it("restarts are bounded (3 keys per challenge); a pending key never authenticates; a pending row is replaced, never verified=false in the plugin table", async () => {
    const a = await staffAdult(h, t, "mfa.restart");
    const { mfa } = await passwordStep(h, a.email);
    const keys: string[] = [];
    for (let i = 0; i < 3; i++) {
      const s = await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfa, body: {} });
      expect(s.status).toBe(200);
      keys.push(registerSecret((await json<{ manualKey: string }>(s)).manualKey));
    }
    expect(new Set(keys).size).toBe(3);
    expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfa, body: {} }))).toEqual([409, "mfa_enrollment_restart_limit"]);
    const pending = await pendingSecret(h, a.userId);
    // The pending key's code is useless on the sign-in route (purpose mismatch consumes the challenge).
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(pending) } }))).toEqual([410, "mfa_challenge_invalid"]);
    expect(await q(sql`select id from auth_two_factor where user_id = ${a.userId}`)).toEqual([]);
    expect(await sessionCount(a.userId)).toBe(0);
  });

  it("role revoked mid-enrolment: the challenge is invalid at its next step and STAYS invalid after a regrant (epoch flip-back); the adult then signs in as a parent", async () => {
    const a = await staffAdult(h, t, "mfa.revoke.mid");
    const { mfa } = await passwordStep(h, a.email);
    expect((await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfa, body: {} })).status).toBe(200);
    const owner = t.migratorHandle();
    await owner.db.execute(sql`update staff_role_grant set revoked_at = now(), revoked_by_operator = 'test', revoke_reason = 'mid-enrolment test' where user_id = ${a.userId} and revoked_at is null`);
    // Without a grant the adult now signs in as a parent (no factor): family access works.
    const parent = await signIn(h, a.email);
    expect(parent.res.status).toBe(200);
    expect((await resolutionFor(h, parent.cookie)).kind).toBe("actor");
    // Regrant (a new grant row: revocation is final): the old enrolment challenge stays dead.
    await owner.db.execute(sql`insert into staff_role_grant (user_id, role, granted_by_operator, reason) values (${a.userId}, 'superadmin', 'test', 'regrant')`);
    expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: mfa, body: { code: "123456" } }))).toEqual([410, "mfa_challenge_invalid"]);
    expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfa, body: {} }))).toEqual([410, "mfa_challenge_invalid"]);
    // The regrant deleted the parent session (grant change: all sessions).
    expect(await sessionCount(a.userId)).toBe(0);
    expect((await resolutionFor(h, parent.cookie)).kind).toBe("denied");
  });
});

describe("MFA sign-in: replay, window, attempts and account lockout", () => {
  it("a replayed code is refused on every MFA path (account-global counter); a code two slots ahead is outside the window", async () => {
    advanceSlots(0); // TD-19 (07-C): frozen clock, so codeAt(secret, 1) below is the EXACT code already used
    const a = await staffAdult(h, t, "mfa.replay");
    const { secret } = await enrol(h, a);
    const first = await mfaSignIn(h, a.email, secret, 1);
    expect(first.res.status).toBe(200);
    // Same code (slot +1) again on a new challenge: replay.
    const { mfa } = await passwordStep(h, a.email);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, 1) } }))).toEqual([401, "mfa_code_invalid"]);
    // Two slots ahead: outside the explicit window (+-1).
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, 2) } }))).toEqual([401, "mfa_code_invalid"]);
    // Malformed codes are failures too (never a 422 that would skip the counter).
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: "12 34" } }))).toEqual([401, "mfa_code_invalid"]);
    advanceSlots(1);
    expect((await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, 1) } })).status).toBe(200);
  });

  it("5 failures burn a challenge; 10 consecutive failures lock MFA for the account (even the right code is refused), and every failure increment is committed", async () => {
    const a = await staffAdult(h, t, "mfa.lock");
    const { secret } = await enrol(h, a);
    let { mfa } = await passwordStep(h, a.email);
    for (let i = 1; i <= 10; i++) {
      if (i === 6) mfa = (await passwordStep(h, a.email)).mfa;
      const r = await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: "000000" } });
      const expected = i === 5 ? [410, "mfa_challenge_invalid"] : i === 10 ? [429, "mfa_locked"] : [401, "mfa_code_invalid"];
      expect([i, ...(await code(r))]).toEqual([i, ...expected]);
      // Persisted: the refusal committed its counter (reset to 0 when the lock starts).
      const st = await mfaState(a.userId);
      expect([i, st!.failed_count, st!.locked]).toEqual([i, i === 10 ? 0 : i, i === 10]);
      await resetRateLimits(h);
    }
    const again = await passwordStep(h, a.email);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: again.mfa, body: { code: await codeAt(secret, 1) } }))).toEqual([429, "mfa_locked"]);
    expect(await sessionCount(a.userId)).toBe(0);
  });

  it("concurrent identical codes on one challenge: exactly one session", async () => {
    const a = await staffAdult(h, t, "mfa.race");
    const { secret } = await enrol(h, a);
    const { mfa } = await passwordStep(h, a.email);
    const c = await codeAt(secret, 1);
    const all = await Promise.all(Array.from({ length: 5 }, () => h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: c } })));
    expect(all.filter((r) => r.status === 200)).toHaveLength(1);
    expect(all.every((r) => r.status === 200 || r.status === 401 || r.status === 410)).toBe(true);
    expect(await sessionCount(a.userId)).toBe(1);
  });

  it("strict bodies: no method, trustDevice, userId or purpose can be chosen by the client", async () => {
    const a = await staffAdult(h, t, "mfa.strict");
    const { mfa } = await passwordStep(h, a.email);
    for (const extra of [{ method: "otp" }, { trustDevice: true }, { userId: a.userId }, { purpose: "sign_in" }]) {
      expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: "123456", ...extra } }))).toEqual([422, "unknown_field"]);
    }
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: "123456" }, headers: { origin: "https://evil.example" } }))).toEqual([403, "origin_mismatch"]);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { body: { code: "123456" } }))).toEqual([410, "mfa_challenge_invalid"]);
  });
});

describe("purpose and cookie confusion", () => {
  it("a parent A's session cookie never completes or influences B's challenge; B's challenge cookie is useless on A's routes; only B's session is issued", async () => {
    await resetRateLimits(h);
    const parentA = await verifiedAdult(h, `mfa.confusion.a.${Date.now()}@exemple.test`);
    const b = await staffAdult(h, t, "mfa.confusion.b");
    const { secret } = await enrol(h, b);
    const { mfa } = await passwordStep(h, b.email);
    // B's challenge on A's account routes: A's session is used, B's challenge ignored.
    const asA = await h.call("GET", "/api/v1/account", { cookie: `${parentA.cookie}; ${mfa}` });
    expect(((await json<{ email: string }>(asA)).email)).toBe(parentA.actor.email);
    // A's session + B's challenge on the MFA route: B's session only (A's cookie ignored).
    const r = await h.call("POST", "/api/v1/mfa/totp", { cookie: `${parentA.cookie}; ${mfa}`, body: { code: await codeAt(secret, 1) } });
    expect(r.status).toBe(200);
    const issued = await resolutionFor(h, cookieJar(r));
    expect(issued.kind === "actor" ? issued.actor.userId : null).toBe(b.userId);
    expect((await resolutionFor(h, parentA.cookie)).kind).toBe("actor");
    expect(await sessionCount(parentA.actor.userId)).toBe(1);
    // Two challenge cookies of the same name: refused (no ambiguity).
    const second = await passwordStep(h, b.email);
    expect(await code(await h.call("POST", "/api/v1/mfa/state", { cookie: `${mfa}; ${second.mfa}`, body: {} }))).toEqual([410, "mfa_challenge_invalid"]);
  });

  it("a moved challenge cookie still needs a fresh TOTP and is single-use; cancel consumes it", async () => {
    const a = await staffAdult(h, t, "mfa.cancel");
    await enrol(h, a);
    const { mfa } = await passwordStep(h, a.email);
    const c = await h.call("POST", "/api/v1/mfa/cancel", { cookie: mfa, body: {} });
    expect([c.status, clearsMfaCookie(c)]).toEqual([200, true]);
    expect(await code(await h.call("POST", "/api/v1/mfa/state", { cookie: mfa, body: {} }))).toEqual([410, "mfa_challenge_invalid"]);
  });
});

describe("former staff and suspended adults", () => {
  it("a former Superadmin with an enrolled factor completes an ordinary family MFA sign-in with zero global scope (parent lifetime)", async () => {
    const a = await staffAdult(h, t, "mfa.former");
    const { secret } = await enrol(h, a);
    // Another qualified Superadmin, so that this revocation passes the last-Superadmin backstop.
    await enrol(h, await staffAdult(h, t, "mfa.former.other"));
    await t.migratorHandle().db.execute(sql`update staff_role_grant set revoked_at = now(), revoked_by_operator = 'test', revoke_reason = 'former staff' where user_id = ${a.userId} and revoked_at is null`);
    const { res, cookie } = await mfaSignIn(h, a.email, secret, 1);
    expect(res.status).toBe(200);
    const r = await resolutionFor(h, cookie);
    expect(r.kind).toBe("actor");
    if (r.kind !== "actor") return;
    expect([r.actor.staffRoles, r.actor.assurance, r.actor.lifetime]).toEqual([[], "password_totp", "parent_sliding"]);
    expect(decideStaffArea(r, "admin")).toEqual({ allow: false, status: 403, code: "forbidden" });
  });

  it("a suspended adult is refused at every step (password step, pending challenge), and reactivation does not revive the challenge", async () => {
    const a = await staffAdult(h, t, "mfa.susp");
    const { secret } = await enrol(h, a);
    const { mfa } = await passwordStep(h, a.email);
    const owner = t.migratorHandle();
    // A second qualified Superadmin keeps the backstop satisfied for this suspension.
    const other = await staffAdult(h, t, "mfa.susp.other");
    await enrol(h, other);
    await owner.db.execute(sql`update auth_user set status = 'suspended' where id = ${a.userId}`);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, 1) } }))).toEqual([410, "mfa_challenge_invalid"]);
    const blocked = await passwordStep(h, a.email);
    expect(await code(blocked.res)).toEqual([403, "account_suspended"]);
    await owner.db.execute(sql`update auth_user set status = 'active' where id = ${a.userId}`);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, 1) } }))).toEqual([410, "mfa_challenge_invalid"]);
    expect((await mfaSignIn(h, a.email, secret, 1)).res.status).toBe(200);
  });
});
