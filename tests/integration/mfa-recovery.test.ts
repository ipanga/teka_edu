/**
 * Phase 3B.3 lost factor, recovery codes and the guarded operator authorisation (note §6.1,
 * accepted AUTHENTICATION_SECURITY §5) on the REAL routes, library and PostgreSQL as
 * teka_app (disposable database). A staff member never self-replaces without the
 * project-owner-verified operator authorisation; a recovery code never opens a session;
 * a replacement keeps the factor verified (qualification never drops); B3-OWN-TRANSITION-
 * EPOCH positives (code consumption does not bump; completion consumes own proofs first).
 * Live codes and secrets are registered and compared as booleans only.
 *
 * Phase 4 Stage 4.0 (owner-approved A2): every bank the server issues is A2, and a staff A2
 * code self-recovers (tests/integration/mfa-a2-recovery.test.ts). The STAFF cases below keep
 * covering the LEGACY behaviour with a LABELLED legacy-bank fixture (installLegacyBank): the
 * 409 before any code check, and the operator path, which exists only on this disposable
 * fictional_fixture database for .test addresses (Root C1).
 */
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { authorizeMfaReplacement } from "../../scripts/operator/authorize-mfa-lib";
import { createHarness, type Harness } from "./helpers/auth-harness";
import { resetRateLimits, resolutionFor } from "./helpers/flows";
import {
  a2Variant,
  advanceSlots,
  bankFormatOf,
  codeAt,
  enrol,
  factorSecret,
  installLegacyBank,
  mfaCookieOf,
  mfaSignIn,
  passwordStep,
  pendingSecret,
  remainingCodesOf,
  staffAdult,
} from "./helpers/mfa";
import { registerSecret, same } from "./helpers/secrets";
import { createTestDb, type TestDb } from "./helpers/test-db";
import { swapLegacyCase, SYNTHETIC_LEGACY_RECOVERY_CODES } from "../support/legacy-recovery-codes";

let t: TestDb;
let h: Harness;
beforeAll(async () => {
  t = await createTestDb("mfarecov");
  h = createHarness(t);
  // A qualified Superadmin that no test touches: revocations below never hit the backstop.
  await enrol(h, await staffAdult(h, t, "recov.anchor"));
});
afterAll(async () => t?.drop());
beforeEach(async () => resetRateLimits(h));
afterEach(() => {
  vi.useRealTimers();
});

const json = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;
const code = async (r: Response) => [r.status, ((await r.clone().json()) as { code?: string }).code];
const q = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) => (await h.db.execute<T>(query)).rows;
/** Remaining codes of either format (A2 hash-only or a labelled legacy fixture). */
const remainingCodes = async (userId: string) => remainingCodesOf(h, userId);
const epochOf = async (userId: string) => Number((await q<{ e: string }>(sql`select security_epoch::text as e from auth_security_state where user_id = ${userId}`))[0]!.e);
const qualified = async (userId: string) => (await t.migratorHandle().db.execute<{ q: boolean }>(sql`select ${userId}::uuid in (select teka_qualified_superadmin_ids()) as q`)).rows[0]!.q;
const authorize = (email: string, notify?: (e: string) => Promise<void>) =>
  authorizeMfaReplacement({ migratorUrl: t.migratorUrl, email, reason: "Identity verified by the project owner (test)", operator: "local-test-operator", execute: true, confirm: email, notify });

async function finishReplacement(mfa: string, userId: string): Promise<{ status: number; secret: string; codes: string[] }> {
  const start = await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfa, body: {} });
  if (start.status !== 200) return { status: start.status, secret: "", codes: [] };
  registerSecret((await json<{ manualKey: string }>(start)).manualKey);
  const secret = await pendingSecret(h, userId);
  advanceSlots(2);
  const v = await h.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: mfa, body: { code: await codeAt(secret) } });
  const codes = v.status === 200 ? (await json<{ recoveryCodes: string[] }>(v)).recoveryCodes.map((c) => registerSecret(c)) : [];
  return { status: v.status, secret, codes };
}

describe("staff with a LEGACY bank (labelled fixture): a legacy code alone never replaces the factor", () => {
  it("without an authorisation: 409 BEFORE the code is checked (no code burnt, no attempt counted), audited, notified; no session", async () => {
    const a = await staffAdult(h, t, "recov.noauth");
    await enrol(h, a);
    const recoveryCodes = await installLegacyBank(h, t, a.userId);
    expect(await bankFormatOf(h, a.userId)).toBe("legacy");
    const { mfa } = await passwordStep(h, a.email);
    const r = await h.call("POST", "/api/v1/mfa/recovery", { cookie: mfa, body: { code: recoveryCodes[0]! } });
    expect(await code(r)).toEqual([409, "mfa_replacement_requires_authorization"]);
    expect(await remainingCodes(a.userId)).toBe(10);
    expect((await q<{ n: number }>(sql`select failed_count as n from auth_mfa_state where user_id = ${a.userId}`))[0]!.n).toBe(0);
    expect(await code(await h.call("POST", "/api/v1/mfa/replacement/start", { cookie: mfa, body: {} }))).toEqual([409, "mfa_replacement_requires_authorization"]);
    expect(h.mailer.last("notice", a.email)?.notice).toBe("mfa_recovery_requested");
    const audit = await t.migratorHandle().db.execute<{ n: number }>(sql`select count(*)::int as n from audit_event where actor_user_id = ${a.userId} and action = 'auth.mfa.recovery_requested'`);
    expect(audit.rows[0]!.n).toBe(2);
    // The 409 of the code route names the stored format (a label, never a value); the 409 of
    // replacement/start carries none. Two independent events: compared as a multiset (audit ids
    // are random UUIDs, so no SQL order is chronological), each with its exact key set.
    const meta = await t.migratorHandle().db.execute<{ f: string | null; s: string | null; k: string }>(sql`
      select metadata->>'format' as f, metadata->>'staff' as s,
             (select coalesce(string_agg(mk.name, ',' order by mk.name), '') from jsonb_object_keys(metadata) as mk(name)) as k
        from audit_event where actor_user_id = ${a.userId} and action = 'auth.mfa.recovery_requested'`);
    const events = meta.rows.map((x) => `${x.k}|${x.f ?? "-"}|${x.s ?? "-"}`).sort();
    expect(events).toEqual(["format,staff|legacy|true", "staff|-|true"]);
    expect((await q<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${a.userId}`))[0]!.n).toBe(0);
    // The sign-in challenge is still usable (nothing was consumed or counted).
    expect(await json(await h.call("POST", "/api/v1/mfa/state", { cookie: mfa, body: {} }))).toMatchObject({ purpose: "sign_in", staff: true, operatorPath: true });
  });

  it("with an authorisation (fixture-only operator path): code consumed WITHOUT an epoch bump (challenge and authorisation stay valid), replacement keeps verified=true and qualification, consumes the authorisation, revokes sessions; the new factor signs in, the old one no longer does", async () => {
    const a = await staffAdult(h, t, "recov.auth");
    const { secret: oldSecret } = await enrol(h, a);
    const recoveryCodes = await installLegacyBank(h, t, a.userId);
    expect(await qualified(a.userId)).toBe(true);
    const signedIn = await mfaSignIn(h, a.email, oldSecret, 1);
    expect(signedIn.res.status).toBe(200);
    const notices: string[] = [];
    const out = await authorize(a.email, (e) => {
      notices.push(e);
      return Promise.resolve();
    });
    expect(out).toMatchObject({ status: "authorized", sessionsRevoked: 1, notified: true });
    expect(notices).toEqual([a.email]);
    expect((await resolutionFor(h, signedIn.cookie)).kind).toBe("denied");
    const epochAuthorized = await epochOf(a.userId);
    const { mfa } = await passwordStep(h, a.email);
    const rec = await h.call("POST", "/api/v1/mfa/recovery", { cookie: mfa, body: { code: recoveryCodes[3]! } });
    expect(rec.status).toBe(200);
    expect(await json(rec)).toEqual({ status: "recovery_accepted", next: "replacement", remainingRecoveryCodes: 9 });
    expect(await epochOf(a.userId)).toBe(epochAuthorized); // one-code consumption: no bump
    const replacement = mfaCookieOf(rec);
    expect(await json(await h.call("POST", "/api/v1/mfa/state", { cookie: replacement, body: {} }))).toMatchObject({ purpose: "replacement", step: "start" });
    // The sign-in challenge was converted (consumed).
    expect(await code(await h.call("POST", "/api/v1/mfa/state", { cookie: mfa, body: {} }))).toEqual([410, "mfa_challenge_invalid"]);
    const done = await finishReplacement(replacement, a.userId);
    expect(done.status).toBe(200);
    expect(done.codes).toHaveLength(10);
    expect(await qualified(a.userId)).toBe(true);
    expect(same(await factorSecret(h, a.userId), done.secret)).toBe(true);
    expect(same(done.secret, oldSecret)).toBe(false);
    const auths = await q<{ consumed: boolean }>(sql`select consumed_at is not null as consumed from auth_mfa_operator_authorization where user_id = ${a.userId}`);
    expect(auths).toEqual([{ consumed: true }]);
    expect(await epochOf(a.userId)).toBe(epochAuthorized + 1); // the factor write bumped once, after own proofs were consumed
    expect(h.mailer.last("notice", a.email)?.notice).toBe("mfa_replaced");
    // The replacement issued a NEW A2 bank; the old legacy codes are gone with it: on an A2
    // bank a legacy-shaped code is simply wrong (401, counted), no longer a 409.
    expect(await bankFormatOf(h, a.userId)).toBe("a2");
    expect(await remainingCodes(a.userId)).toBe(10);
    const again = await passwordStep(h, a.email);
    expect(await code(await h.call("POST", "/api/v1/mfa/recovery", { cookie: again.mfa, body: { code: recoveryCodes[4]! } }))).toEqual([401, "mfa_code_invalid"]);
    // The old secret no longer signs in; the new one does (next slot).
    advanceSlots(1);
    expect(await code(await h.call("POST", "/api/v1/mfa/totp", { cookie: again.mfa, body: { code: await codeAt(oldSecret) } }))).toEqual([401, "mfa_code_invalid"]);
    expect((await h.call("POST", "/api/v1/mfa/totp", { cookie: again.mfa, body: { code: await codeAt(done.secret) } })).status).toBe(200);
  });

  it("lost factor AND no code: the authorisation alone opens a replacement challenge (password proof + project-owner verification)", async () => {
    const a = await staffAdult(h, t, "recov.nocode");
    await enrol(h, a);
    await authorize(a.email);
    const { mfa } = await passwordStep(h, a.email);
    const r = await h.call("POST", "/api/v1/mfa/replacement/start", { cookie: mfa, body: {} });
    expect(await json(r)).toEqual({ status: "replacement_ready" });
    const done = await finishReplacement(mfaCookieOf(r), a.userId);
    expect(done.status).toBe(200);
    expect(await qualified(a.userId)).toBe(true);
  });

  it("an authorisation dies with any later security event (a password reset) and with a second authorisation; a replacement challenge created before the event is refused", async () => {
    const a = await staffAdult(h, t, "recov.dies");
    await enrol(h, a);
    await authorize(a.email);
    const { mfa } = await passwordStep(h, a.email);
    const r = await h.call("POST", "/api/v1/mfa/replacement/start", { cookie: mfa, body: {} });
    const replacement = mfaCookieOf(r);
    // A second authorisation bumps the epoch: the first and its challenge are dead.
    await authorize(a.email);
    expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: replacement, body: {} }))).toEqual([410, "mfa_challenge_invalid"]);
    // A password reset (any security event) kills the second one too.
    await h.call("POST", "/api/v1/auth/request-password-reset", { body: { email: a.email } });
    const link = h.mailer.last("reset", a.email)?.url ?? "";
    const landing = await h.call("GET", new URL(link).pathname);
    const token = new URL(landing.headers.get("location") ?? "").searchParams.get("token") ?? "";
    const newPassword = "Une autre phrase pour la reinitialisation";
    expect((await h.call("POST", "/api/v1/auth/reset-password", { body: { token, newPassword } })).status).toBe(200);
    const after = await passwordStep(h, a.email, newPassword);
    expect(await code(await h.call("POST", "/api/v1/mfa/replacement/start", { cookie: after.mfa, body: {} }))).toEqual([409, "mfa_replacement_requires_authorization"]);
  });
});

describe("former staff (no grant): self-service replacement with a recovery code", () => {
  it("recovery code -> recovery challenge -> replacement; the code is single-use; no session from the code itself; then an MFA family sign-in", async () => {
    const a = await staffAdult(h, t, "recov.former");
    const { recoveryCodes } = await enrol(h, a);
    await t.migratorHandle().db.execute(sql`update staff_role_grant set revoked_at = now(), revoked_by_operator = 'test', revoke_reason = 'former' where user_id = ${a.userId} and revoked_at is null`);
    const { mfa } = await passwordStep(h, a.email);
    // A2 input is case-insensitive and ignores separators: the upper-case hyphenless form of a
    // listed code is accepted (registered before it is sent).
    const rec = await h.call("POST", "/api/v1/mfa/recovery", { cookie: mfa, body: { code: a2Variant(recoveryCodes[0]!, "upper_bare") } });
    expect(await json(rec)).toEqual({ status: "recovery_accepted", next: "recovery", remainingRecoveryCodes: 9 });
    expect((await q<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${a.userId}`))[0]!.n).toBe(0);
    // Single-use: the same code fails on a new challenge (constant-time comparison), in any form.
    const other = await passwordStep(h, a.email);
    expect(await code(await h.call("POST", "/api/v1/mfa/recovery", { cookie: other.mfa, body: { code: recoveryCodes[0]! } }))).toEqual([401, "mfa_code_invalid"]);
    // A well-formed code that was never issued (NONSECRET sentinel) is wrong, counted.
    expect(await code(await h.call("POST", "/api/v1/mfa/recovery", { cookie: other.mfa, body: { code: "zzzzz-zzzzz-zzzzz-zzzzz-zzzzz" } }))).toEqual([401, "mfa_code_invalid"]);
    const done = await finishReplacement(mfaCookieOf(rec), a.userId);
    expect(done.status).toBe(200);
    advanceSlots(1);
    const signed = await mfaSignIn(h, a.email, done.secret, 0);
    expect(signed.res.status).toBe(200);
    const r = await resolutionFor(h, signed.cookie);
    expect(r.kind === "actor" ? [r.actor.staffRoles, r.actor.lifetime] : null).toEqual([[], "parent_sliding"]);
  });

  it("concurrent use of the same recovery code: exactly one conversion", async () => {
    const a = await staffAdult(h, t, "recov.race");
    const { recoveryCodes } = await enrol(h, a);
    await t.migratorHandle().db.execute(sql`update staff_role_grant set revoked_at = now(), revoked_by_operator = 'test', revoke_reason = 'former' where user_id = ${a.userId} and revoked_at is null`);
    const c1 = await passwordStep(h, a.email);
    const c2 = await passwordStep(h, a.email);
    const [r1, r2] = await Promise.all([
      h.call("POST", "/api/v1/mfa/recovery", { cookie: c1.mfa, body: { code: recoveryCodes[2]! } }),
      h.call("POST", "/api/v1/mfa/recovery", { cookie: c2.mfa, body: { code: recoveryCodes[2]! } }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 401]);
    expect(await remainingCodes(a.userId)).toBe(9);
  });

  it("LEGACY bank of a non-staff adult (labelled fixture): legacy behaviour preserved, case-sensitive; the remainder stays legacy; the replacement then issues an A2 bank", async () => {
    const a = await staffAdult(h, t, "recov.legacy");
    await enrol(h, a);
    await t.migratorHandle().db.execute(sql`update staff_role_grant set revoked_at = now(), revoked_by_operator = 'test', revoke_reason = 'former' where user_id = ${a.userId} and revoked_at is null`);
    // LABELLED deterministic SYNTHETIC legacy bank (NONSECRET, mixed case; Root T2): the
    // case-sensitivity assertion always runs, never depending on a random draw.
    const legacy = await installLegacyBank(h, t, a.userId, SYNTHETIC_LEGACY_RECOVERY_CODES);
    const { mfa } = await passwordStep(h, a.email);
    // Case-sensitive: the case-swapped form of a listed legacy code is a different, well-formed, unlisted code -> wrong, counted.
    const target = legacy[0]!;
    const swapped = registerSecret(swapLegacyCase(target));
    expect([same(swapped, target), legacy.includes(swapped)]).toEqual([false, false]);
    expect(await code(await h.call("POST", "/api/v1/mfa/recovery", { cookie: mfa, body: { code: swapped } }))).toEqual([401, "mfa_code_invalid"]);
    expect((await q<{ n: number }>(sql`select failed_count as n from auth_mfa_state where user_id = ${a.userId}`))[0]!.n).toBe(1);
    expect(await remainingCodes(a.userId)).toBe(10);
    const rec = await h.call("POST", "/api/v1/mfa/recovery", { cookie: mfa, body: { code: target } });
    expect(await json(rec)).toEqual({ status: "recovery_accepted", next: "recovery", remainingRecoveryCodes: 9 });
    expect(await bankFormatOf(h, a.userId)).toBe("legacy"); // never converted into an A2 bank
    expect(await remainingCodes(a.userId)).toBe(9);
    const done = await finishReplacement(mfaCookieOf(rec), a.userId);
    expect(done.status).toBe(200);
    expect(await bankFormatOf(h, a.userId)).toBe("a2");
    expect(done.codes.every((c) => /^[a-z0-9]{5}(?:-[a-z0-9]{5}){4}$/.test(c))).toBe(true);
  });
});
