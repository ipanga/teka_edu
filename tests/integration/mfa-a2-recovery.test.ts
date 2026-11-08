/**
 * Phase 4 Stage 4.0: owner-approved A2 staff MFA recovery (owner decision 2026-11-08; Root
 * D1-D5, C1-C6) on the REAL routes, the pinned library and real PostgreSQL 17 as teka_app, on
 * DISPOSABLE databases only (teka_test_*), fictional .test accounts only. Nothing here touches
 * teka_dev or any genuine account.
 *
 * Covered (owner's mandatory cases): correct password + valid A2 code for every staff role;
 * invalid / stale password; invalid codes; expired challenges; reuse; concurrent redemption;
 * brute-force budgets; legacy staff refusal and the A2 regeneration escape; successful and
 * failed new-TOTP verification; atomic replacement under a failed COMMIT; session and
 * step-up revocation; rotation; no privilege from a recovery challenge; no access while a
 * replacement is incomplete (independently authenticated sessions stay until a SUCCESSFUL
 * replacement revokes them all); all-factor loss; rollback; fresh sign-in with the new
 * factor; privacy of audit, mail and outbox. A SEALED canonical_rehearsal disposable database
 * proves that an operator authorisation row is denied on a canonical-shaped database while
 * the A2 possession path still works (Root C1).
 *
 * Privacy (Root C3): every live code, typed variant, bank, digest, secret and cookie is
 * registered BEFORE it is sent or asserted on, and compared as a boolean only.
 */
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE } from "@/server/config/cookies";
import type { Tx } from "@/server/db/client";
import { a2Digest, A2_BANK_PREFIX, parseA2Bank } from "@/server/mfa/recovery-codes";
import { currentTotpSlot } from "@/server/mfa/totp";
import { normalizeA2RecoveryCode } from "@/shared/recovery-code-format";
import { authorizeMfaReplacement } from "../../scripts/operator/authorize-mfa-lib";
import { sealDatabasePurpose } from "../../scripts/operator/seal-purpose-lib";
import { createHarness, GOOD_PASSWORD, type Harness } from "./helpers/auth-harness";
import { actorFor, resetRateLimits, resolutionFor } from "./helpers/flows";
import {
  a2Variant,
  advanceSlots,
  bankFormatOf,
  codeAt,
  codeAtSlot,
  enrol,
  factorSecret,
  installLegacyBank,
  mfaCookieOf,
  mfaSignIn,
  passwordStep,
  pendingSecret,
  remainingCodesOf,
  staffAdult,
  storedBankOf,
  writeBank,
  wrongTotpFor,
  type StaffRoleName,
} from "./helpers/mfa";
import { registerSecret, same } from "./helpers/secrets";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
let hi: Harness; // the same database, with the labelled injection hooks
const injected: { beforeCommit: ((tx: Tx) => Promise<void>) | null } = { beforeCommit: null };

beforeAll(async () => {
  t = await createTestDb("mfaa2");
  h = createHarness(t);
  hi = createHarness(t, {
    testHooks: {
      beforeCommit: async (tx) => {
        const f = injected.beforeCommit;
        injected.beforeCommit = null;
        if (f) await f(tx);
      },
    },
  });
  // A qualified Superadmin that no test touches (revocations never hit the backstop).
  await enrol(h, await staffAdult(h, t, "a2.anchor"));
});
afterAll(async () => t?.drop());
beforeEach(async () => {
  injected.beforeCommit = null;
  await resetRateLimits(h);
});
afterEach(() => {
  vi.useRealTimers();
});

const json = async <T = Record<string, unknown>>(r: Response) => (await r.clone().json()) as T;
const code = async (r: Response) => [r.status, ((await r.clone().json()) as { code?: string }).code];
const q = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) => (await h.db.execute<T>(query)).rows;
const mig = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) => (await t.migratorHandle().db.execute<T>(query)).rows;
const epochOf = async (userId: string) => Number((await q<{ e: string }>(sql`select security_epoch::text as e from auth_security_state where user_id = ${userId}`))[0]!.e);
const sessions = async (userId: string) => (await q<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${userId}`))[0]!.n;
const failedCount = async (userId: string) => (await q<{ n: number }>(sql`select failed_count as n from auth_mfa_state where user_id = ${userId}`))[0]!.n;
const qualified = async (userId: string) => (await mig<{ q: boolean }>(sql`select ${userId}::uuid in (select teka_qualified_superadmin_ids()) as q`))[0]!.q;
const remaining = async (userId: string) => remainingCodesOf(h, userId);
const authorize = (tdb: TestDb, email: string) =>
  authorizeMfaReplacement({ migratorUrl: tdb.migratorUrl, email, reason: "Fictional fixture authorisation (test)", operator: "local-test-operator", execute: true, confirm: email });
const recover = (harness: Harness, cookie: string, value: string) => harness.call("POST", "/api/v1/mfa/recovery", { cookie, body: { code: value } });
const hasSessionCookie = (r: Response) => r.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`));
/** The digest of a live displayed code for this account (registered; compared as a boolean). */
const digestOf = (userId: string, displayed: string) => registerSecret(a2Digest(userId, normalizeA2RecoveryCode(displayed) ?? ""));

/** LABELLED FIXTURE: bypasses row triggers to age rows (disposable database only). */
async function age(tdb: TestDb, statement: string, params: unknown[]): Promise<void> {
  const c = new pg.Client({ connectionString: tdb.fixtureUrl });
  await c.connect();
  try {
    await c.query("set session_replication_role = replica");
    await c.query(statement, params);
  } finally {
    await c.end();
  }
}

/** Every audit row and outbox row of the adult, as text (read with the labelled superuser fixture). */
async function evidenceText(tdb: TestDb, userId: string): Promise<string> {
  const f = tdb.fixtureHandle().db;
  const a = await f.execute<{ x: string }>(sql`select coalesce(string_agg(row_to_json(e)::text, ' '), '') as x from audit_event e where e.actor_user_id = ${userId}`);
  const o = await f.execute<{ x: string }>(sql`select coalesce(string_agg(row_to_json(m)::text, ' '), '') as x from mail_outbox m`);
  return `${a.rows[0]!.x} ${o.rows[0]!.x}`;
}

/**
 * enrolment start -> pending secret -> FIRST code of the new secret (two slots later). With
 * `unambiguous`, the controlled clock moves on (one slot at a time, at most 16) until the
 * predicate holds for the new secret at the enrolment slot, so that later negative TOTP
 * assertions cannot coincide with a valid code (Root T2); never found -> throws (no skip).
 */
async function finishReplacement(
  harness: Harness,
  mfa: string,
  userId: string,
  unambiguous?: (secret: string, enrolSlot: number) => Promise<boolean>,
): Promise<{ status: number; secret: string; codes: string[] }> {
  const start = await harness.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfa, body: {} });
  if (start.status !== 200) return { status: start.status, secret: "", codes: [] };
  registerSecret((await json<{ manualKey: string }>(start)).manualKey);
  const secret = await pendingSecret(harness, userId);
  advanceSlots(2);
  if (unambiguous) {
    let found = false;
    for (let i = 0; i < 16 && !found; i++) {
      found = await unambiguous(secret, currentTotpSlot());
      if (!found) advanceSlots(1);
    }
    if (!found) throw new Error("no unambiguous enrolment slot within 16 slots");
  }
  const v = await harness.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: mfa, body: { code: await codeAt(secret) } });
  const codes = v.status === 200 ? (await json<{ recoveryCodes: string[] }>(v)).recoveryCodes.map((c) => registerSecret(c)) : [];
  return { status: v.status, secret, codes };
}

describe("staff self-recovery with a current A2 code (owner-approved A2)", () => {
  const roles: [StaffRoleName, string][] = [
    ["superadmin", "sa"],
    ["editorial_owner", "eo"],
    ["pedagogical_admin", "pa"],
  ];
  for (const [role, short] of roles) {
    it(`${role}: correct password + valid A2 code -> a recovery challenge ONLY (no session, no bump, no privilege), audited and notified without any code`, async () => {
      const a = await staffAdult(h, t, `a2.self.${short}`, role);
      const { recoveryCodes } = await enrol(h, a);
      expect([await bankFormatOf(h, a.userId), await remaining(a.userId)]).toEqual(["a2", 10]);
      const bank = await storedBankOf(h, a.userId);
      for (const d of parseA2Bank(bank) ?? []) registerSecret(d);
      const e0 = await epochOf(a.userId);
      const { mfa, status } = await passwordStep(h, a.email);
      expect(status).toBe("mfa_required");
      const rec = await recover(h, mfa, recoveryCodes[0]!);
      expect(await json(rec)).toEqual({ status: "recovery_accepted", next: "recovery", remainingRecoveryCodes: 9 });
      expect(hasSessionCookie(rec)).toBe(false);
      expect([await epochOf(a.userId), await sessions(a.userId)]).toEqual([e0, 0]);
      const recovery = mfaCookieOf(rec);
      expect(await json(await h.call("POST", "/api/v1/mfa/state", { cookie: recovery, body: {} }))).toMatchObject({ purpose: "recovery", step: "start", staff: true, operatorPath: true });
      const ch = await q<{ purpose: string; ttl_ok: boolean; auth: string | null }>(sql`
        select purpose, expires_at - created_at = interval '15 minutes' as ttl_ok, operator_authorization_id as auth from auth_mfa_challenge where user_id = ${a.userId} and consumed_at is null`);
      expect(ch).toEqual([{ purpose: "recovery", ttl_ok: true, auth: null }]);
      // No privilege from the challenge: no actor, no account route, no session-issuing route.
      expect(await actorFor(h, recovery)).toBeNull();
      expect(await code(await h.call("GET", "/api/v1/account", { cookie: recovery }))).toEqual([401, "unauthenticated"]);
      expect(await code(await h.call("GET", "/api/v1/account/security", { cookie: `${recovery}; ${mfa}` }))).toEqual([401, "unauthenticated"]);
      // Strict body: no field can choose a purpose, a path or an account.
      for (const extra of [{ purpose: "replacement" }, { staffRecovery: true }, { userId: a.userId }]) {
        expect(await code(await h.call("POST", "/api/v1/mfa/recovery", { cookie: mfa, body: { code: recoveryCodes[1]!, ...extra } }))).toEqual([422, "unknown_field"]);
      }
      expect(await remaining(a.userId)).toBe(9);
      const audit = await mig<{ m: Record<string, unknown> }>(sql`select metadata as m from audit_event where actor_user_id = ${a.userId} and action = 'auth.mfa.recovery_code_used'`);
      expect(audit.map((x) => x.m)).toEqual([{ remaining: 9, staff: true, format: "a2", path: "self" }]);
      expect(h.mailer.last("notice", a.email)?.notice).toBe("recovery_code_used");
      // Audit and outbox carry no code (any form), digest or bank.
      const evidence = await evidenceText(t, a.userId);
      const material = [bank, ...(parseA2Bank(bank) ?? []), ...recoveryCodes, ...recoveryCodes.map((c) => registerSecret(c.replace(/-/g, "")))];
      expect([material.some((m) => evidence.includes(m)), evidence.includes(A2_BANK_PREFIX)]).toEqual([false, false]);
      // /totp refuses a recovery challenge (purpose mismatch consumes it).
      expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: recovery, body: { code: "123456" } }))).toEqual([410, "mfa_challenge_invalid"]);
    });
  }

  it("full replacement (Superadmin): sessions of two devices and an unconsumed step-up revoked, epoch +1, rotation to a new A2 bank, qualification kept; fresh sign-in needs the NEXT code of the new factor; a privileged action still needs a fresh step-up", async () => {
    const a = await staffAdult(h, t, "a2.full");
    const { secret: oldSecret, recoveryCodes } = await enrol(h, a);
    expect(await qualified(a.userId)).toBe(true);
    const s1 = await mfaSignIn(h, a.email, oldSecret, 1);
    advanceSlots(1);
    const s2 = await mfaSignIn(h, a.email, oldSecret, 1);
    advanceSlots(1);
    expect((await h.call("POST", "/api/v1/account/step-up", { cookie: s1.cookie, body: { password: GOOD_PASSWORD, totpCode: await codeAt(oldSecret, 1) } })).status).toBe(200);
    expect((await q<{ n: number }>(sql`select count(*)::int as n from auth_step_up where user_id = ${a.userId} and consumed_at is null`))[0]!.n).toBe(1);
    const { mfa } = await passwordStep(h, a.email);
    const rec = await recover(h, mfa, a2Variant(recoveryCodes[1]!, "spaced"));
    expect((await json(rec)).next).toBe("recovery");
    // Incomplete replacement: the challenge grants nothing, the independently authenticated
    // sessions stay valid until a SUCCESSFUL replacement.
    expect((await resolutionFor(h, s1.cookie)).kind).toBe("actor");
    const epochBefore = await epochOf(a.userId);
    // Deterministic negatives below (Root T2): at enrolment slot e (claimed), the replayed code of
    // e must not ALSO be the new code of e+1, and the old factor's code of e+1 must not be a new
    // code of e+1 or e+2 (the window of slot e+1). Live codes registered, compared as booleans.
    const done = await finishReplacement(h, mfaCookieOf(rec), a.userId, async (secret, e) => {
      const [n0, n1, n2, o1] = [await codeAtSlot(secret, e), await codeAtSlot(secret, e + 1), await codeAtSlot(secret, e + 2), await codeAtSlot(oldSecret, e + 1)];
      return !same(n0, n1) && !same(o1, n1) && !same(o1, n2);
    });
    expect(done.status).toBe(200);
    const enrolSlot = currentTotpSlot();
    expect(done.codes.length === 10 && new Set(done.codes).size === 10).toBe(true);
    expect(await epochOf(a.userId)).toBe(epochBefore + 1);
    expect([(await resolutionFor(h, s1.cookie)).kind, (await resolutionFor(h, s2.cookie)).kind, await sessions(a.userId)]).toEqual(["denied", "denied", 0]);
    const left = await q<{ s: number; p: number; c: number; f: number; v: boolean }>(sql`
      select (select count(*)::int from auth_step_up where user_id = ${a.userId}) as s,
             (select count(*)::int from auth_session_permit where user_id = ${a.userId}) as p,
             (select count(*)::int from auth_mfa_challenge where user_id = ${a.userId}) as c,
             (select count(*)::int from auth_mfa_pending_factor where user_id = ${a.userId}) as f,
             (select verified from auth_two_factor where user_id = ${a.userId}) as v`);
    expect(left).toEqual([{ s: 0, p: 0, c: 0, f: 0, v: true }]);
    expect(await qualified(a.userId)).toBe(true);
    expect([same(await factorSecret(h, a.userId), done.secret), same(done.secret, oldSecret)]).toEqual([true, false]);
    // Rotation: the new bank holds exactly the new codes; the old remaining codes are dead.
    const bank = await storedBankOf(h, a.userId);
    const digests = parseA2Bank(bank) ?? [];
    expect(digests.length).toBe(10);
    expect(done.codes.every((c) => digests.includes(digestOf(a.userId, c)))).toBe(true);
    expect(recoveryCodes.some((c) => digests.includes(digestOf(a.userId, c)))).toBe(false);
    const replaced = await mig<{ m: Record<string, unknown> }>(sql`select metadata as m from audit_event where actor_user_id = ${a.userId} and action = 'auth.mfa.factor_replaced'`);
    expect(replaced.map((x) => x.m)).toEqual([{ purpose: "recovery", staff: true, format: "a2" }]);
    expect(h.mailer.last("notice", a.email)?.notice).toBe("mfa_replaced");
    // Fresh sign-in: the enrolment slot and the old factor are refused; the NEXT new code works.
    const again = await passwordStep(h, a.email);
    expect(await code(await recover(h, again.mfa, recoveryCodes[2]!))).toEqual([401, "mfa_code_invalid"]);
    // The enrolment slot was claimed by the replacement (counter = e): its code is a replay.
    expect((await q<{ c: string }>(sql`select last_totp_counter::text as c from auth_mfa_state where user_id = ${a.userId}`))[0]!.c).toBe(String(enrolSlot));
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: again.mfa, body: { code: await codeAtSlot(done.secret, enrolSlot) } }))).toEqual([401, "mfa_code_invalid"]);
    advanceSlots(1);
    expect(currentTotpSlot()).toBe(enrolSlot + 1);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: again.mfa, body: { code: await codeAtSlot(oldSecret, enrolSlot + 1) } }))).toEqual([401, "mfa_code_invalid"]);
    const fresh = await mfaSignIn(h, a.email, done.secret, 0);
    expect(await json(fresh.res)).toEqual({ status: "signed_in" });
    const r = await resolutionFor(h, fresh.cookie);
    expect(r.kind === "actor" ? [r.actor.assurance, r.actor.lifetime, r.actor.staffRoles] : null).toEqual(["password_totp", "staff_absolute", ["superadmin"]]);
    // Existing privileged-action safeguards: no step-up was carried over.
    expect(await code(await h.call("POST", "/api/v1/account/mfa/recovery-codes", { cookie: fresh.cookie, body: { totpCode: await codeAt(done.secret, 1) } }))).toEqual([403, "step_up_required"]);
  });

  it("A2 bank + a valid operator authorisation row: STILL a recovery challenge (Root D4); the authorisation is not used, and is dead after the replacement", async () => {
    const a = await staffAdult(h, t, "a2.d4");
    const { recoveryCodes } = await enrol(h, a);
    expect(await authorize(t, a.email)).toMatchObject({ status: "authorized" });
    const { mfa } = await passwordStep(h, a.email);
    const rec = await recover(h, mfa, recoveryCodes[0]!);
    expect((await json(rec)).next).toBe("recovery");
    const recovery = mfaCookieOf(rec);
    expect(await json(await h.call("POST", "/api/v1/mfa/state", { cookie: recovery, body: {} }))).toMatchObject({ purpose: "recovery" });
    expect(await mig<{ consumed: boolean }>(sql`select consumed_at is not null as consumed from auth_mfa_operator_authorization where user_id = ${a.userId}`)).toEqual([{ consumed: false }]);
    expect((await finishReplacement(h, recovery, a.userId)).status).toBe(200);
    const after = await passwordStep(h, a.email);
    expect(await code(await h.call("POST", "/api/v1/mfa/replacement/start", { cookie: after.mfa, body: {} }))).toEqual([409, "mfa_replacement_requires_authorization"]);
  });

  it("legacy staff bank: refused BEFORE any check; regeneration while the factor works issues an A2 bank, which then self-recovers (the legacy codes die)", async () => {
    const a = await staffAdult(h, t, "a2.escape", "editorial_owner");
    const { secret } = await enrol(h, a);
    const legacy = await installLegacyBank(h, t, a.userId);
    const first = await passwordStep(h, a.email);
    expect(await code(await recover(h, first.mfa, legacy[0]!))).toEqual([409, "mfa_replacement_requires_authorization"]);
    expect([await remaining(a.userId), await failedCount(a.userId)]).toEqual([10, 0]);
    const s = await mfaSignIn(h, a.email, secret, 1);
    advanceSlots(1);
    expect((await h.call("POST", "/api/v1/account/step-up", { cookie: s.cookie, body: { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) } })).status).toBe(200);
    advanceSlots(1);
    const regen = await h.call("POST", "/api/v1/account/mfa/recovery-codes", { cookie: s.cookie, body: { totpCode: await codeAt(secret, 1) } });
    expect(regen.status).toBe(200);
    const fresh = (await json<{ recoveryCodes: string[] }>(regen)).recoveryCodes.map((c) => registerSecret(c));
    expect(fresh.every((c) => /^[a-z0-9]{5}(?:-[a-z0-9]{5}){4}$/.test(c))).toBe(true);
    expect(await bankFormatOf(h, a.userId)).toBe("a2");
    const next = await passwordStep(h, a.email);
    expect(await code(await recover(h, next.mfa, legacy[1]!))).toEqual([401, "mfa_code_invalid"]);
    expect((await json(await recover(h, next.mfa, fresh[0]!))).next).toBe("recovery");
  });
});

describe("refusals: counted against the challenge and account budgets; nothing consumed", () => {
  it("invalid codes (never issued, malformed, legacy-shaped on an A2 bank, another account's code) -> 401 counted; the 5th burns the challenge; accepted variants match", async () => {
    const a = await staffAdult(h, t, "a2.bad");
    const { recoveryCodes } = await enrol(h, a);
    const b = await staffAdult(h, t, "a2.bad.other");
    const other = await enrol(h, b);
    const { mfa } = await passwordStep(h, a.email);
    const bad = ["zzzzz-zzzzz-zzzzz-zzzzz-zzzzz", "pas un code du tout", "abCDe-12345", other.recoveryCodes[0]!];
    for (const v of bad) expect([v.length, ...(await code(await recover(h, mfa, v)))]).toEqual([v.length, 401, "mfa_code_invalid"]);
    expect([await failedCount(a.userId), await remaining(a.userId), await remaining(b.userId)]).toEqual([4, 10, 10]);
    const attempts = await q<{ n: number }>(sql`select attempts as n from auth_mfa_challenge where user_id = ${a.userId} and consumed_at is null`);
    expect(attempts).toEqual([{ n: 4 }]);
    expect(await code(await recover(h, mfa, "zzzzz-zzzzz-zzzzz-zzzzz-zzzzy"))).toEqual([410, "mfa_challenge_invalid"]);
    // Accepted variants of a listed code (registered first): full-width and upper-case.
    const second = await passwordStep(h, a.email);
    expect((await json(await recover(h, second.mfa, a2Variant(recoveryCodes[0]!, "fullwidth")))).next).toBe("recovery");
    const third = await passwordStep(h, a.email);
    expect((await json(await recover(h, third.mfa, a2Variant(recoveryCodes[1]!, "upper")))).next).toBe("recovery");
    expect(await remaining(a.userId)).toBe(8);
  });

  it("a used code is refused on a new challenge (replay), counted", async () => {
    const a = await staffAdult(h, t, "a2.replay");
    const { recoveryCodes } = await enrol(h, a);
    const { mfa } = await passwordStep(h, a.email);
    expect((await recover(h, mfa, recoveryCodes[0]!)).status).toBe(200);
    const again = await passwordStep(h, a.email);
    expect(await code(await recover(h, again.mfa, recoveryCodes[0]!))).toEqual([401, "mfa_code_invalid"]);
    expect(await code(await recover(h, again.mfa, a2Variant(recoveryCodes[0]!, "bare")))).toEqual([401, "mfa_code_invalid"]);
    expect([await failedCount(a.userId), await remaining(a.userId)]).toEqual([2, 9]);
  });

  it("brute force: 10 account-wide failures lock MFA for 15 minutes; a VALID code is then refused and NOT consumed; the route limit also applies", async () => {
    const a = await staffAdult(h, t, "a2.brute");
    const { recoveryCodes } = await enrol(h, a);
    const c1 = await passwordStep(h, a.email);
    for (let i = 0; i < 4; i++) expect((await recover(h, c1.mfa, `zzzzz-zzzzz-zzzzz-zzzzz-zzzz${i}`)).status).toBe(401);
    expect((await recover(h, c1.mfa, "zzzzz-zzzzz-zzzzz-zzzzz-zzzz4")).status).toBe(410);
    const c2 = await passwordStep(h, a.email);
    for (let i = 5; i < 9; i++) expect((await recover(h, c2.mfa, `zzzzz-zzzzz-zzzzz-zzzzz-zzzz${i}`)).status).toBe(401);
    expect(await code(await recover(h, c2.mfa, "zzzzz-zzzzz-zzzzz-zzzzz-zzzz9"))).toEqual([429, "mfa_locked"]);
    const c3 = await passwordStep(h, a.email);
    expect(await code(await recover(h, c3.mfa, recoveryCodes[0]!))).toEqual([429, "mfa_locked"]);
    expect(await remaining(a.userId)).toBe(10);
    // The per-adult MFA route limit (10 / 5 min, L0) is shared by every MFA route.
    await t.fixtureHandle().db.execute(sql`delete from auth_mfa_state where user_id = ${a.userId}`);
    const c4 = await passwordStep(h, a.email);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: c4.mfa, body: {} })).status);
    expect(statuses.includes(429)).toBe(true);
    expect(await remaining(a.userId)).toBe(10);
  });

  it("expired challenges: an expired sign-in challenge converts nothing (code intact); an expired recovery challenge opens nothing (the used code stays burnt)", async () => {
    const a = await staffAdult(h, t, "a2.expired");
    const { recoveryCodes } = await enrol(h, a);
    const { mfa } = await passwordStep(h, a.email);
    await age(t, "update auth_mfa_challenge set created_at = created_at - interval '20 minutes', expires_at = expires_at - interval '20 minutes' where user_id = $1 and consumed_at is null", [a.userId]);
    expect(await code(await recover(h, mfa, recoveryCodes[0]!))).toEqual([410, "mfa_challenge_invalid"]);
    expect(await remaining(a.userId)).toBe(10);
    const fresh = await passwordStep(h, a.email);
    const rec = await recover(h, fresh.mfa, recoveryCodes[0]!);
    expect(rec.status).toBe(200);
    await age(t, "update auth_mfa_challenge set created_at = created_at - interval '20 minutes', expires_at = expires_at - interval '20 minutes' where user_id = $1 and consumed_at is null", [a.userId]);
    expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfaCookieOf(rec), body: {} }))).toEqual([410, "mfa_challenge_invalid"]);
    expect(await remaining(a.userId)).toBe(9);
  });

  it("wrong or stale password: no challenge, no cookie; a password reset kills a pending recovery challenge for good", async () => {
    const a = await staffAdult(h, t, "a2.password");
    const { recoveryCodes } = await enrol(h, a);
    const wrong = await passwordStep(h, a.email, "ce nest pas le bon mot de passe du tout");
    expect([wrong.res.status, wrong.mfa]).toEqual([401, ""]);
    const { mfa } = await passwordStep(h, a.email);
    const recovery = mfaCookieOf(await recover(h, mfa, recoveryCodes[0]!));
    await h.call("POST", "/api/v1/auth/request-password-reset", { body: { email: a.email } });
    const landing = await h.call("GET", new URL(h.mailer.last("reset", a.email)?.url ?? "").pathname);
    const token = new URL(landing.headers.get("location") ?? "").searchParams.get("token") ?? "";
    const newPassword = "Une autre phrase pour la reinitialisation A2";
    expect((await h.call("POST", "/api/v1/auth/reset-password", { body: { token, newPassword } })).status).toBe(200);
    expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: recovery, body: {} }))).toEqual([410, "mfa_challenge_invalid"]);
    // The old password no longer yields a challenge; the reset gave no MFA bypass.
    expect((await passwordStep(h, a.email)).mfa).toBe("");
    expect((await passwordStep(h, a.email, newPassword)).status).toBe("mfa_required");
  });

  it("a corrupt A2 bank fails closed: generic counted 401, audited without detail, no 500; the account view counts it as unknown", async () => {
    const a = await staffAdult(h, t, "a2.corrupt");
    const { secret, recoveryCodes } = await enrol(h, a);
    await writeBank(t, a.userId, `${A2_BANK_PREFIX}corrupt-bank-fixture`);
    const { mfa } = await passwordStep(h, a.email);
    expect(await code(await recover(h, mfa, recoveryCodes[0]!))).toEqual([401, "mfa_code_invalid"]);
    expect(await failedCount(a.userId)).toBe(1);
    expect((await mig<{ m: Record<string, unknown> }>(sql`select metadata as m from audit_event where actor_user_id = ${a.userId} and action = 'auth.mfa.recovery_bank_unreadable'`)).map((x) => x.m)).toEqual([
      { format: "a2", staff: true },
    ]);
    const s = await mfaSignIn(h, a.email, secret, 1);
    const view = await h.call("GET", "/api/v1/account/security", { cookie: s.cookie });
    expect(view.status).toBe(200);
    expect((await json<{ mfa: { recoveryCodesRemaining: number | null } }>(view)).mfa.recoveryCodesRemaining).toBeNull();
  });

  it("a bank copied to another account never verifies the original account's codes there (account binding)", async () => {
    const a = await staffAdult(h, t, "a2.transplant.a");
    const { recoveryCodes } = await enrol(h, a);
    const b = await staffAdult(h, t, "a2.transplant.b");
    await enrol(h, b);
    await writeBank(t, b.userId, await storedBankOf(h, a.userId));
    const { mfa } = await passwordStep(h, b.email);
    expect(await code(await recover(h, mfa, recoveryCodes[0]!))).toEqual([401, "mfa_code_invalid"]);
    expect([await remaining(a.userId), await remaining(b.userId)]).toEqual([10, 10]);
  });

  it("all factors and codes lost (exhausted A2 bank, no authorisation): every route refuses; no bypass of any kind", async () => {
    const a = await staffAdult(h, t, "a2.alllost");
    const { recoveryCodes } = await enrol(h, a);
    await writeBank(t, a.userId, A2_BANK_PREFIX);
    expect(await remaining(a.userId)).toBe(0);
    const { mfa } = await passwordStep(h, a.email);
    expect(await code(await recover(h, mfa, recoveryCodes[0]!))).toEqual([401, "mfa_code_invalid"]);
    expect(await code(await h.call("POST", "/api/v1/mfa/replacement/start", { cookie: mfa, body: {} }))).toEqual([409, "mfa_replacement_requires_authorization"]);
    expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfa, body: {} }))).toEqual([410, "mfa_challenge_invalid"]);
    expect(await sessions(a.userId)).toBe(0);
  });
});

describe("atomicity, rollback and concurrency", () => {
  it("concurrent redemption of one code on 5 and then 2 parallel challenges: exactly one conversion each time", async () => {
    const a = await staffAdult(h, t, "a2.race");
    const { recoveryCodes } = await enrol(h, a);
    const five = [];
    for (let i = 0; i < 5; i++) five.push(await passwordStep(h, a.email));
    const r5 = await Promise.all(five.map((c) => recover(h, c.mfa, recoveryCodes[0]!)));
    expect(r5.map((r) => r.status).sort()).toEqual([200, 401, 401, 401, 401]);
    expect(await remaining(a.userId)).toBe(9);
    await resetRateLimits(h);
    const two = [await passwordStep(h, a.email), await passwordStep(h, a.email)];
    const r2 = await Promise.all(two.map((c) => recover(h, c.mfa, recoveryCodes[1]!)));
    expect(r2.map((r) => r.status).sort()).toEqual([200, 401]);
    expect(await remaining(a.userId)).toBe(8);
  });

  it("a rolled-back /mfa/recovery leaves the code unconsumed, the challenge unconverted, no cookie and no mail; a failed COMMIT is an unknown outcome with nothing persisted", async () => {
    const a = await staffAdult(h, t, "a2.rollback");
    const { recoveryCodes } = await enrol(h, a);
    const { mfa } = await passwordStep(h, a.email);
    const mails = h.mailer.sent.length + hi.mailer.sent.length;
    injected.beforeCommit = () => Promise.reject(new Error("labelled test rollback"));
    const rolled = await recover(hi, mfa, recoveryCodes[0]!);
    expect(rolled.status).toBe(500);
    expect(rolled.headers.getSetCookie().length).toBe(0);
    injected.beforeCommit = async (tx) => {
      // Deferred check fails at COMMIT: the adult's flag no longer matches its factor.
      await tx.execute(sql`update auth_user set two_factor_enabled = false where id = ${a.userId}`);
    };
    const unknown = await recover(hi, mfa, recoveryCodes[0]!);
    expect(await code(unknown)).toEqual([500, "unknown_outcome"]);
    expect(unknown.headers.getSetCookie().length).toBe(0);
    expect([await remaining(a.userId), await failedCount(a.userId), h.mailer.sent.length + hi.mailer.sent.length]).toEqual([10, 0, mails]);
    expect(await json(await h.call("POST", "/api/v1/mfa/state", { cookie: mfa, body: {} }))).toMatchObject({ purpose: "sign_in" });
    expect((await json(await recover(h, mfa, recoveryCodes[0]!))).next).toBe("recovery");
  });

  it("a failed COMMIT of the replacement keeps the old secret, bank, sessions and epoch; the already consumed code stays consumed; a retry completes", async () => {
    const a = await staffAdult(h, t, "a2.atomic");
    const { secret: oldSecret, recoveryCodes } = await enrol(h, a);
    const s1 = await mfaSignIn(h, a.email, oldSecret, 1);
    const { mfa } = await passwordStep(h, a.email);
    const recovery = mfaCookieOf(await recover(h, mfa, recoveryCodes[0]!));
    const start = await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: recovery, body: {} });
    registerSecret((await json<{ manualKey: string }>(start)).manualKey);
    const newSecret = await pendingSecret(h, a.userId);
    const bankBefore = await storedBankOf(h, a.userId);
    const epoch = await epochOf(a.userId);
    advanceSlots(2);
    injected.beforeCommit = async (tx) => {
      await tx.execute(sql`update auth_user set two_factor_enabled = false where id = ${a.userId}`);
    };
    const v = await hi.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: recovery, body: { code: await codeAt(newSecret) } });
    expect(await code(v)).toEqual([500, "unknown_outcome"]);
    expect(v.headers.getSetCookie().length).toBe(0);
    expect([same(await factorSecret(h, a.userId), oldSecret), same(await storedBankOf(h, a.userId), bankBefore)]).toEqual([true, true]);
    expect([await epochOf(a.userId), (await resolutionFor(h, s1.cookie)).kind, await remaining(a.userId)]).toEqual([epoch, "actor", 9]);
    const retry = await h.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: recovery, body: { code: await codeAt(newSecret) } });
    expect((await json(retry)).status).toBe("replaced");
    (await json<{ recoveryCodes: string[] }>(retry)).recoveryCodes.forEach((c) => registerSecret(c));
    expect(await sessions(a.userId)).toBe(0);
  });

  it("a wrong first code of the new application: 401 counted, old factor intact and still signing in, used code stays burnt; 5 failures burn the recovery challenge", async () => {
    const a = await staffAdult(h, t, "a2.firstcode");
    const { secret: oldSecret, recoveryCodes } = await enrol(h, a);
    const { mfa } = await passwordStep(h, a.email);
    const recovery = mfaCookieOf(await recover(h, mfa, recoveryCodes[0]!));
    const start = await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: recovery, body: {} });
    registerSecret((await json<{ manualKey: string }>(start)).manualKey);
    const pending = await pendingSecret(h, a.userId);
    // Deterministic wrong code (Root T2): clock frozen, then a NONSECRET value that is no code of
    // the ACTUAL pending secret in any slot within ±3 of now (the server accepts ±1).
    advanceSlots(0);
    const wrong = await wrongTotpFor(pending);
    expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: recovery, body: { code: wrong } }))).toEqual([401, "mfa_code_invalid"]);
    expect([same(await factorSecret(h, a.userId), oldSecret), await remaining(a.userId), await sessions(a.userId)]).toEqual([true, 9, 0]);
    for (let i = 0; i < 3; i++) expect((await h.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: recovery, body: { code: wrong } })).status).toBe(401);
    expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: recovery, body: { code: wrong } }))).toEqual([410, "mfa_challenge_invalid"]);
    expect(await remaining(a.userId)).toBe(9);
    // The old factor still works: the incomplete replacement changed nothing.
    expect((await mfaSignIn(h, a.email, oldSecret, 1)).res.status).toBe(200);
  });

  it("a recovery-code regeneration elsewhere (explicit epoch bump) kills a pending recovery challenge for good", async () => {
    const a = await staffAdult(h, t, "a2.regen");
    const { secret, recoveryCodes } = await enrol(h, a);
    const s = await mfaSignIn(h, a.email, secret, 1);
    const { mfa } = await passwordStep(h, a.email);
    const recovery = mfaCookieOf(await recover(h, mfa, recoveryCodes[0]!));
    advanceSlots(1);
    expect((await h.call("POST", "/api/v1/account/step-up", { cookie: s.cookie, body: { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) } })).status).toBe(200);
    advanceSlots(1);
    const regen = await h.call("POST", "/api/v1/account/mfa/recovery-codes", { cookie: s.cookie, body: { totpCode: await codeAt(secret, 1) } });
    expect(regen.status).toBe(200);
    (await json<{ recoveryCodes: string[] }>(regen)).recoveryCodes.forEach((c) => registerSecret(c));
    await resetRateLimits(h);
    expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: recovery, body: {} }))).toEqual([410, "mfa_challenge_invalid"]);
  });
});

describe("canonical-shaped database: a SEALED canonical_rehearsal disposable database (fictional .test accounts only)", () => {
  let tr: TestDb;
  let hr: Harness;
  beforeAll(async () => {
    tr = await createTestDb("mfaa2reh");
    expect((await sealDatabasePurpose({ migratorUrl: tr.migratorUrl, purpose: "canonical_rehearsal", execute: true })).status).toBe("sealed");
    hr = createHarness(tr);
  }, 300_000);
  afterAll(async () => tr?.drop());

  it("an operator authorisation row is DENIED there (no replacement with or without a legacy code), while the A2 possession path still works; operatorPath is false", async () => {
    const a = await staffAdult(hr, tr, "a2reh.sa");
    const { recoveryCodes } = await enrol(hr, a);
    expect(await authorize(tr, a.email)).toMatchObject({ status: "authorized" });
    const { mfa } = await passwordStep(hr, a.email);
    expect(await json(await hr.call("POST", "/api/v1/mfa/state", { cookie: mfa, body: {} }))).toMatchObject({ purpose: "sign_in", staff: true, operatorPath: false });
    expect(await code(await hr.call("POST", "/api/v1/mfa/replacement/start", { cookie: mfa, body: {} }))).toEqual([409, "mfa_replacement_requires_authorization"]);
    const rec = await recover(hr, mfa, recoveryCodes[0]!);
    expect(await json(rec)).toEqual({ status: "recovery_accepted", next: "recovery", remainingRecoveryCodes: 9 });
    expect((await finishReplacement(hr, mfaCookieOf(rec), a.userId)).status).toBe(200);
    const started = await tr.migratorHandle().db.execute<{ n: number }>(sql`select count(*)::int as n from audit_event where actor_user_id = ${a.userId} and action = 'auth.mfa.replacement_started'`);
    expect(started.rows[0]!.n).toBe(0);
  });

  it("a LEGACY staff bank with a valid authorisation row is refused BEFORE any check there (the fixture-only operator path is closed)", async () => {
    const a = await staffAdult(hr, tr, "a2reh.legacy");
    await enrol(hr, a);
    const legacy = await installLegacyBank(hr, tr, a.userId);
    expect(await authorize(tr, a.email)).toMatchObject({ status: "authorized" });
    const { mfa } = await passwordStep(hr, a.email);
    expect(await code(await recover(hr, mfa, legacy[0]!))).toEqual([409, "mfa_replacement_requires_authorization"]);
    expect(await remainingCodesOf(hr, a.userId)).toBe(10);
    const auth = await tr.migratorHandle().db.execute<{ consumed: boolean }>(sql`select consumed_at is not null as consumed from auth_mfa_operator_authorization where user_id = ${a.userId}`);
    expect(auth.rows).toEqual([{ consumed: false }]);
  });
});
