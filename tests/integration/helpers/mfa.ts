/**
 * Phase 3B.3 MFA helpers for the integration suites: fictional staff adults (operator
 * provisioning; other global roles as labelled migrator fixtures, since 3B has no command
 * granting them), enrolment and MFA sign-in THROUGH THE REAL ROUTES, and TOTP codes of the
 * stored secret (decrypted with the library's own format and the instance's secret config).
 * Every live secret, code and challenge token is registered (helpers/secrets.ts) and only
 * ever compared as a boolean.
 */
import { sql } from "drizzle-orm";
import { vi } from "vitest";
import { MFA_COOKIE } from "@/server/config/cookies";
import { currentTotpSlot, decryptSecret, totpCodeAt } from "@/server/mfa/totp";
import { provisionStaff } from "../../../scripts/operator/provision-lib";
import { cookieJar, GOOD_PASSWORD, uniqueEmail, type Harness } from "./auth-harness";
import { resetRateLimits, signIn, verifiedAdult } from "./flows";
import { registerSecret } from "./secrets";
import type { TestDb } from "./test-db";

export type StaffRoleName = "superadmin" | "pedagogical_admin" | "editorial_owner";

/** A verified fictional adult holding a global role (pending_mfa_enrollment), no session left. */
export async function staffAdult(h: Harness, t: TestDb, label: string, role: StaffRoleName = "superadmin"): Promise<{ email: string; userId: string }> {
  await resetRateLimits(h);
  const email = uniqueEmail(label);
  const { actor } = await verifiedAdult(h, email);
  if (role === "superadmin") {
    await provisionStaff({ migratorUrl: t.migratorUrl, email, role, reason: "Phase 3B.3 MFA test", operator: "local-test-operator", execute: true, confirm: email });
  } else {
    // LABELLED MIGRATOR FIXTURE: Phase 3B has no command granting these roles.
    await t.migratorHandle().db.execute(sql`
      insert into staff_role_grant (user_id, role, granted_by_operator, reason) values (${actor.userId}, ${role}, 'local-test-operator', 'Phase 3B.3 MFA test (fixture)')`);
  }
  return { email, userId: actor.userId };
}

/** The teka3e.mfa cookie of a response ("" when absent); its token is registered. */
export function mfaCookieOf(res: Response): string {
  for (const c of res.headers.getSetCookie()) {
    const m = new RegExp(`^${MFA_COOKIE.replace(".", "\\.")}=([A-Za-z0-9_-]{43});`).exec(c);
    if (m) {
      registerSecret(m[1]!);
      return `${MFA_COOKIE}=${m[1]}`;
    }
  }
  return "";
}

export function clearsMfaCookie(res: Response): boolean {
  return res.headers.getSetCookie().some((c) => c.startsWith(`${MFA_COOKIE}=;`) && /Max-Age=0/.test(c));
}

/** Password step of a sign-in that must yield a challenge; returns its cookie. */
export async function passwordStep(h: Harness, email: string, password = GOOD_PASSWORD): Promise<{ res: Response; mfa: string; status: string }> {
  await resetRateLimits(h);
  const res = await h.call("POST", "/api/v1/auth/sign-in/email", { body: { email, password } });
  const status = res.status === 200 ? (((await res.clone().json()) as { status: string }).status ?? "") : "";
  return { res, mfa: mfaCookieOf(res), status };
}

/** The secret of the pending (or verified) factor, decrypted with the library format; registered. */
export async function pendingSecret(h: Harness, userId: string): Promise<string> {
  const r = await h.db.execute<{ c: string }>(sql`select secret_ciphertext as c from auth_mfa_pending_factor where user_id = ${userId} order by created_at desc limit 1`);
  return registerSecret(await decryptSecret((await h.auth.$context).secretConfig, r.rows[0]!.c));
}

export async function factorSecret(h: Harness, userId: string): Promise<string> {
  const r = await h.db.execute<{ c: string }>(sql`select secret as c from auth_two_factor where user_id = ${userId}`);
  return registerSecret(await decryptSecret((await h.auth.$context).secretConfig, r.rows[0]!.c));
}

/** Library code of the slot `offset` steps from the current one (controlled clock aware); registered. */
export async function codeAt(secret: string, offset = 0): Promise<string> {
  return registerSecret(await totpCodeAt(secret, currentTotpSlot() + offset));
}

/** Controlled test clock: moves the JS clock (TOTP slots) forward by whole 30 s periods. */
export function advanceSlots(n: number): void {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(Date.now() + n * 30_000));
}

/** RFC 4648 base32 decoding of the manual key (test-only cross-check of the shown key). */
export function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of input.replace(/=+$/, "").toUpperCase()) {
    const i = alphabet.indexOf(ch);
    if (i < 0) throw new Error("not base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/**
 * Full enrolment of a staff adult through the real routes: password -> enrolment challenge
 * -> start -> FIRST code verified -> recovery codes (registered). Returns the secret and the
 * codes; the adult has no session afterwards.
 */
export async function enrol(h: Harness, a: { email: string; userId: string }): Promise<{ secret: string; recoveryCodes: string[] }> {
  const { mfa, status } = await passwordStep(h, a.email);
  if (status !== "mfa_enrollment_required") throw new Error(`expected an enrolment challenge, got ${status}`);
  const start = await h.call("POST", "/api/v1/mfa/enrollment/start", { cookie: mfa, body: {} });
  if (start.status !== 200) throw new Error(`enrolment start ${start.status}`);
  registerSecret(((await start.json()) as { manualKey: string }).manualKey);
  const secret = await pendingSecret(h, a.userId);
  const verify = await h.call("POST", "/api/v1/mfa/enrollment/verify", { cookie: mfa, body: { code: await codeAt(secret) } });
  if (verify.status !== 200) throw new Error(`enrolment verify ${verify.status}`);
  const recoveryCodes = ((await verify.json()) as { recoveryCodes: string[] }).recoveryCodes.map((c) => registerSecret(c));
  return { secret, recoveryCodes };
}

/** MFA sign-in with the code of slot `offset` (the enrolment slot is used: default +1). */
export async function mfaSignIn(h: Harness, email: string, secret: string, offset = 1): Promise<{ res: Response; cookie: string }> {
  const { mfa, status } = await passwordStep(h, email);
  if (status !== "mfa_required") throw new Error(`expected an MFA challenge, got ${status}`);
  const res = await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, offset) } });
  return { res, cookie: cookieJar(res) };
}

export { signIn };
