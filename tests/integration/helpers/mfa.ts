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
import { bankFormat, remainingRecoveryCodes } from "@/server/mfa/recovery-codes";
import { currentTotpSlot, decryptSecret, totpCodeAt } from "@/server/mfa/totp";
import { provisionStaff } from "../../../scripts/operator/provision-lib";
import { legacyBank, newLegacyRecoveryCodes } from "../../support/legacy-recovery-codes";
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

/** Fixed NONSECRET six-digit candidates for a deterministic WRONG code (never a live value). */
const NONSECRET_WRONG_TOTP = ["000000", "111111", "222222", "333333", "444444", "555555", "666666", "777777", "888888", "999999"] as const;

/**
 * A deterministic WRONG six-digit code for `secret` (Root T2): the first NONSECRET candidate
 * that is NOT the library code of any slot within ±`spread` of the current controlled slot
 * (the server accepts ±1; the margin also covers slot boundaries crossed while the caller
 * runs, so freeze the clock first with advanceSlots(0)). Every live code computed for the
 * check is registered before it is compared (booleans only); 10 candidates against at most
 * 2·spread+1 live codes always leave one, and the absence of one throws (never a silent pass).
 */
export async function wrongTotpFor(secret: string, spread = 3): Promise<string> {
  const s = currentTotpSlot();
  const live: string[] = [];
  for (let c = s - spread; c <= s + spread; c++) live.push(registerSecret(await totpCodeAt(secret, c)));
  const wrong = NONSECRET_WRONG_TOTP.find((v) => !live.includes(v));
  if (!wrong) throw new Error("no NONSECRET wrong-code candidate left");
  return wrong;
}

/** Library code of the ABSOLUTE slot `slot` (controlled clock aware); registered. */
export async function codeAtSlot(secret: string, slot: number): Promise<string> {
  return registerSecret(await totpCodeAt(secret, slot));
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

/**
 * LABELLED LEGACY FIXTURE (Phase 4 Stage 4.0): no runtime path writes a legacy bank any more,
 * so the migrator (trusted table owner, as every labelled migrator fixture) replaces the
 * adult's bank with a LEGACY encrypted one of 10 fresh legacy codes (registered). No trigger
 * reacts to backup_codes, so nothing else changes. Used only to keep covering the remaining
 * legacy behaviour (non-staff consumption, the staff 409, the fixture operator path).
 */
export async function installLegacyBank(h: Harness, t: TestDb, userId: string, fixed?: readonly string[]): Promise<string[]> {
  // `fixed`: a LABELLED deterministic synthetic legacy bank (tests/support/legacy-recovery-codes.ts).
  const codes = (fixed ? [...fixed] : newLegacyRecoveryCodes()).map((c) => registerSecret(c));
  const stored = registerSecret(await legacyBank((await h.auth.$context).secretConfig, codes));
  const r = await t.migratorHandle().db.execute(sql`update auth_two_factor set backup_codes = ${stored} where user_id = ${userId} and verified returning user_id`);
  if (r.rows.length !== 1) throw new Error("no verified factor for the legacy fixture");
  return codes;
}

/**
 * LABELLED MIGRATOR FIXTURE: writes an arbitrary stored bank (an exhausted, corrupt or
 * transplanted one). The value is registered first (a bank never belongs in any output).
 */
export async function writeBank(t: TestDb, userId: string, stored: string): Promise<void> {
  if (stored.length >= 6) registerSecret(stored);
  await t.migratorHandle().db.execute(sql`update auth_two_factor set backup_codes = ${stored} where user_id = ${userId} and verified`);
}

/** The adult's stored bank (registered; compared as a boolean only). */
export async function storedBankOf(h: Harness, userId: string): Promise<string> {
  const r = await h.db.execute<{ c: string }>(sql`select backup_codes as c from auth_two_factor where user_id = ${userId}`);
  return registerSecret(r.rows[0]!.c);
}

/** Remaining codes of the stored bank, either format (null: unreadable). */
export async function remainingCodesOf(h: Harness, userId: string): Promise<number | null> {
  return remainingRecoveryCodes((await h.auth.$context).secretConfig, await storedBankOf(h, userId));
}

/** The stored format of the adult's bank ("a2" | "legacy" | "unknown"). */
export async function bankFormatOf(h: Harness, userId: string): Promise<string> {
  return bankFormat(await storedBankOf(h, userId));
}

/**
 * A TYPED variant of a live A2 code (registries match exact strings, Root C3): registered
 * BEFORE it is sent or asserted on. "upper" / "bare" / "upper_bare" / "spaced" / "fullwidth".
 */
export function a2Variant(code: string, kind: "upper" | "bare" | "upper_bare" | "spaced" | "fullwidth"): string {
  const bare = code.replace(/-/g, "");
  const v =
    kind === "upper"
      ? code.toUpperCase()
      : kind === "bare"
        ? bare
        : kind === "upper_bare"
          ? bare.toUpperCase()
          : kind === "spaced"
            ? ` ${code.replace(/-/g, " ")} `
            : [...code].map((ch) => (ch === "-" ? "－" : String.fromCharCode(ch.charCodeAt(0) + 0xfee0))).join("");
  registerSecret(bare);
  registerSecret(v.trim());
  return registerSecret(v);
}

/** MFA sign-in with the code of slot `offset` (the enrolment slot is used: default +1). */
export async function mfaSignIn(h: Harness, email: string, secret: string, offset = 1): Promise<{ res: Response; cookie: string }> {
  const { mfa, status } = await passwordStep(h, email);
  if (status !== "mfa_required") throw new Error(`expected an MFA challenge, got ${status}`);
  const res = await h.call("POST", "/api/v1/mfa/totp", { cookie: mfa, body: { code: await codeAt(secret, offset) } });
  return { res, cookie: cookieJar(res) };
}

export { signIn };
