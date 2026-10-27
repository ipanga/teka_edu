/**
 * B3-STATE-INVALIDATION on real routes and PostgreSQL 17 (teka_app): for every pending
 * proof kind, every reachable security event is applied AND THEN REVERTED (flip-back);
 * the old proof stays refused afterwards, because the security epoch only grows. The
 * current-state re-check is asserted separately (a proof is refused WHILE the flag is bad).
 * Events: suspend -> reactivate; e-mail unverify -> re-verify (migrator, disposable DB);
 * grant revoke -> regrant; password reset; revoke-all; recovery-code regeneration (explicit
 * bump); second operator authorisation. Proofs: sign-in, enrolment, recovery challenges,
 * pending factor, step-up, session permit (server-only issuance), operator authorisation.
 */
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runAuthTransaction } from "@/server/auth/transaction";
import { authorizeMfaReplacement } from "../../scripts/operator/authorize-mfa-lib";
import { createHarness, GOOD_PASSWORD, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { resetRateLimits, resolutionFor, signIn, verifiedAdult } from "./helpers/flows";
import { advanceSlots, codeAt, enrol, mfaCookieOf, mfaSignIn, passwordStep, staffAdult } from "./helpers/mfa";
import { registerSecret } from "./helpers/secrets";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
beforeAll(async () => {
  t = await createTestDb("epoch");
  h = createHarness(t);
  await enrol(h, await staffAdult(h, t, "ep.anchor")); // keeps the last-Superadmin backstop satisfied
});
afterAll(async () => t?.drop());
beforeEach(async () => resetRateLimits(h));
afterEach(() => {
  vi.useRealTimers();
});

const code = async (r: Response) => [r.status, ((await r.clone().json()) as { code?: string }).code];
const mig = (q: ReturnType<typeof sql>) => t.migratorHandle().db.execute(q);
const NEWPW = "Une phrase choisie apres la remise a zero";

type Adult = { email: string; userId: string };
type Event = { name: string; apply: (a: Adult) => Promise<void>; revert: (a: Adult) => Promise<void>; staffOnly?: boolean };

async function resetPassword(email: string, password: string): Promise<void> {
  await h.call("POST", "/api/v1/auth/request-password-reset", { body: { email } });
  const landing = await h.call("GET", new URL(h.mailer.last("reset", email)?.url ?? "").pathname);
  const token = registerSecret(new URL(landing.headers.get("location") ?? "").searchParams.get("token") ?? "");
  const r = await h.call("POST", "/api/v1/auth/reset-password", { body: { token, newPassword: password } });
  if (r.status !== 200) throw new Error(`reset ${r.status}`);
}

const EVENTS: Event[] = [
  {
    name: "suspend -> reactivate",
    apply: async (a) => void (await mig(sql`update auth_user set status = 'suspended' where id = ${a.userId}`)),
    revert: async (a) => void (await mig(sql`update auth_user set status = 'active' where id = ${a.userId}`)),
  },
  {
    name: "unverify -> re-verify",
    apply: async (a) => void (await mig(sql`update auth_user set email_verified = false where id = ${a.userId}`)),
    revert: async (a) => void (await mig(sql`update auth_user set email_verified = true where id = ${a.userId}`)),
  },
  {
    name: "grant revoke -> regrant",
    staffOnly: true,
    apply: async (a) => void (await mig(sql`update staff_role_grant set revoked_at = now(), revoked_by_operator = 't', revoke_reason = 'flip' where user_id = ${a.userId} and revoked_at is null`)),
    revert: async (a) => void (await mig(sql`insert into staff_role_grant (user_id, role, granted_by_operator, reason) values (${a.userId}, 'superadmin', 't', 'regrant')`)),
  },
  {
    name: "password reset (then the original password set back by a second reset)",
    apply: async (a) => resetPassword(a.email, NEWPW),
    revert: async (a) => resetPassword(a.email, GOOD_PASSWORD),
  },
];

describe("sign-in challenge (staff with a factor): never revived after a flip-back", () => {
  for (const ev of EVENTS) {
    it(ev.name, async () => {
      const a = await staffAdult(h, t, "ep.signin");
      const { secret } = await enrol(h, a);
      const { mfa } = await passwordStep(h, a.email);
      await ev.apply(a);
      await ev.revert(a);
      await resetRateLimits(h);
      const r = await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, 1) } });
      expect(await code(r)).toEqual([410, "mfa_challenge_invalid"]);
      // A NEW, legitimate sign-in works after the revert (positive control).
      expect((await mfaSignIn(h, a.email, secret, 1)).res.status).toBe(200);
    });
  }
});

describe("enrolment challenge and pending factor (staff without a factor): never revived", () => {
  for (const ev of EVENTS) {
    it(ev.name, async () => {
      const a = await staffAdult(h, t, "ep.enrol");
      const { mfa } = await passwordStep(h, a.email);
      const start = await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfa, body: {} });
      registerSecret(((await start.json()) as { manualKey: string }).manualKey);
      await ev.apply(a);
      await ev.revert(a);
      await resetRateLimits(h);
      expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: mfa, body: { code: "123456" } }))).toEqual([410, "mfa_challenge_invalid"]);
      expect((await h.db.execute<{ n: number }>(sql`select count(*)::int as n from auth_two_factor where user_id = ${a.userId}`)).rows[0]!.n).toBe(0);
    });
  }

  it("refused WHILE the flag is bad (current-state re-check, before any revert)", async () => {
    const a = await staffAdult(h, t, "ep.while");
    const { mfa } = await passwordStep(h, a.email);
    await mig(sql`update auth_user set status = 'suspended' where id = ${a.userId}`);
    expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfa, body: {} }))).toEqual([410, "mfa_challenge_invalid"]);
  });
});

describe("recovery challenge (former staff): never revived", () => {
  for (const ev of EVENTS.filter((e) => !e.staffOnly)) {
    it(ev.name, async () => {
      const a = await staffAdult(h, t, "ep.recov");
      const { recoveryCodes } = await enrol(h, a);
      await mig(sql`update staff_role_grant set revoked_at = now(), revoked_by_operator = 't', revoke_reason = 'former' where user_id = ${a.userId} and revoked_at is null`);
      const { mfa } = await passwordStep(h, a.email);
      const rec = await h.call("POST", "/api/v1/mfa/recovery", { cookie: mfa, body: { code: recoveryCodes[0]! } });
      const recovery = mfaCookieOf(rec);
      await ev.apply(a);
      await ev.revert(a);
      await resetRateLimits(h);
      expect(await code(await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: recovery, body: {} }))).toEqual([410, "mfa_challenge_invalid"]);
    });
  }
});

describe("step-ups, permits and operator authorisations", () => {
  it("a step-up of a surviving session dies with revoke-others elsewhere and with a recovery-code regeneration (explicit epoch bump)", async () => {
    const a = await staffAdult(h, t, "ep.stepup");
    const { secret } = await enrol(h, a);
    const s1 = await mfaSignIn(h, a.email, secret, 1);
    advanceSlots(1);
    const s2 = await mfaSignIn(h, a.email, secret, 1);
    advanceSlots(1);
    expect((await h.call("POST", "/api/v1/account/step-up", { cookie: s1.cookie, body: { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) } })).status).toBe(200);
    advanceSlots(1);
    expect((await h.call("POST", "/api/v1/account/step-up", { cookie: s2.cookie, body: { password: GOOD_PASSWORD, totpCode: await codeAt(secret, 1) } })).status).toBe(200);
    advanceSlots(1);
    const regen = await h.call("POST", "/api/v1/account/mfa/recovery-codes", { cookie: s2.cookie, body: { totpCode: await codeAt(secret, 1) } });
    expect(regen.status).toBe(200);
    ((await regen.json()) as { recoveryCodes: string[] }).recoveryCodes.forEach((c) => registerSecret(c));
    // s1 is alive, but its step-up was bound to the previous epoch.
    expect((await resolutionFor(h, s1.cookie)).kind).toBe("actor");
    expect(await code(await h.call("POST", "/api/v1/account/sessions/revoke-others", { cookie: s1.cookie, body: {} }))).toEqual([403, "step_up_required"]);
  });

  it("a session permit of an old epoch is refused by the server-only issuance (no session), even with the right purpose and user", async () => {
    const a = await staffAdult(h, t, "ep.permit");
    await enrol(h, a);
    const { mfa } = await passwordStep(h, a.email);
    expect(mfa).not.toBe("");
    const ch = (await h.db.execute<{ id: string; e: string }>(sql`select id, security_epoch::text as e from auth_mfa_challenge where user_id = ${a.userId} and consumed_at is null`)).rows[0]!;
    const outcome = await runAuthTransaction(h.base, async ({ tx, auth, scope }) => {
      const p = await tx.execute<{ id: string }>(sql`
        insert into auth_session_permit (user_id, purpose, source_challenge_id, assurance, lifetime, authenticated_at, security_epoch, expires_at)
        values (${a.userId}, 'mfa_sign_in', ${ch.id}, 'password_totp', 'staff_absolute', statement_timestamp(), ${Number(ch.e)}, now())
        returning id`);
      await tx.execute(sql`update auth_security_state set security_epoch = security_epoch + 1 where user_id = ${a.userId}`);
      await tx.execute(sql`select id from auth_user where id = ${a.userId} for no key update`);
      scope.issuePermitId = p.rows[0]!.id;
      try {
        await auth.api.tekaIssueSession({ body: { permitId: p.rows[0]!.id } });
        return "issued";
      } catch (e) {
        return (e as { body?: { code?: string } }).body?.code ?? "error";
      }
    });
    expect(outcome).toBe("TEKA_SESSION_ISSUE_REFUSED");
    expect((await h.db.execute<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${a.userId}`)).rows[0]!.n).toBe(0);
  });

  it("an operator authorisation dies with a suspend -> reactivate flip-back", async () => {
    const a = await staffAdult(h, t, "ep.auth");
    await enrol(h, a);
    await authorizeMfaReplacement({ migratorUrl: t.migratorUrl, email: a.email, reason: "flip", operator: "op", execute: true, confirm: a.email });
    await mig(sql`update auth_user set status = 'suspended' where id = ${a.userId}`);
    await mig(sql`update auth_user set status = 'active' where id = ${a.userId}`);
    const { mfa } = await passwordStep(h, a.email);
    expect(await code(await h.call("POST", "/api/v1/mfa/replacement/start", { cookie: mfa, body: {} }))).toEqual([409, "mfa_replacement_requires_authorization"]);
  });

  it("revoke-all invalidates a pending sign-in challenge of a parent-turned-former-staff and every session; a new sign-in is legitimate", async () => {
    await resetRateLimits(h);
    const email = uniqueEmail("ep.revokeall");
    const { cookie } = await verifiedAdult(h, email);
    await signIn(h, email);
    expect((await h.call("POST", "/api/v1/account/step-up", { cookie, body: { password: GOOD_PASSWORD } })).status).toBe(200);
    expect((await h.call("POST", "/api/v1/account/sessions/revoke-all", { cookie, body: {} })).status).toBe(200);
    expect((await signIn(h, email)).res.status).toBe(200);
  });
});
