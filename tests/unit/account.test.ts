/**
 * Phase 3B.3 unit tests: strict request contracts of the account and MFA routes (no
 * method, assurance, admin flag or identity can be chosen by the client), display-name
 * rules, coarse device labels (never the raw user agent), and the problem codes.
 */
import { describe, expect, it } from "vitest";
import { deviceLabel } from "@/server/account/device";
import { problemBody } from "@/server/http/problem";
import { validate } from "@/server/http/request";
import { accountPatchBody, recoveryCodesBody, stepUpBody } from "@/shared/contracts/account";
import { changePasswordBody } from "@/shared/contracts/auth";
import { mfaCodeBody, mfaEmptyBody } from "@/shared/contracts/mfa";
import { PROBLEM_CODES } from "@/shared/contracts/problem";

const status = (r: ReturnType<typeof validate>) => (r.ok ? 200 : r.response.status);
const codeOf = async (r: ReturnType<typeof validate>) => (r.ok ? null : ((await r.response.json()) as { code: string }).code);

describe("strict bodies", () => {
  it.each([
    ["step-up method", stepUpBody, { password: "x".repeat(20), method: "password_totp" }],
    ["step-up admin flag", stepUpBody, { password: "x".repeat(20), admin: false }],
    ["step-up user id", stepUpBody, { password: "x".repeat(20), userId: "00000000-0000-4000-8000-000000000000" }],
    ["MFA trust device", mfaCodeBody, { code: "123456", trustDevice: true }],
    ["MFA disable session", mfaCodeBody, { code: "123456", disableSession: true }],
    ["MFA purpose", mfaEmptyBody, { purpose: "sign_in" }],
    ["change-password revoke flag", changePasswordBody, { currentPassword: "a", newPassword: "b", revokeOtherSessions: false }],
    ["regenerate with a user id", recoveryCodesBody, { totpCode: "123456", userId: "x" }],
    ["profile e-mail", accountPatchBody, { displayName: "A", expectedVersion: 1, email: "x@exemple.test" }],
  ])("%s -> 422 unknown_field", async (_l, schema, body) => {
    const r = validate(schema, body);
    expect(status(r)).toBe(422);
    expect(await codeOf(r)).toBe("unknown_field");
  });

  it("display names: trimmed, 1-40 code points, no control/format/line-separator character; null clears", () => {
    expect(validate(accountPatchBody, { displayName: "  Amani  ", expectedVersion: 1 })).toMatchObject({ ok: true, data: { displayName: "Amani" } });
    expect(validate(accountPatchBody, { displayName: null, expectedVersion: 3 })).toMatchObject({ ok: true, data: { displayName: null } });
    expect(validate(accountPatchBody, { displayName: "é".repeat(40), expectedVersion: 1 }).ok).toBe(true);
    for (const bad of ["", "   ", "a".repeat(41), "A\u0000b", "A\u0007b", "A​b", "A b", "A‮b"]) {
      expect([bad.length, validate(accountPatchBody, { displayName: bad, expectedVersion: 1 }).ok]).toEqual([bad.length, false]);
    }
    expect(validate(accountPatchBody, { displayName: "A", expectedVersion: 0 }).ok).toBe(false);
  });
});

describe("coarse device labels", () => {
  it.each([
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36", "Chrome", "Windows"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", "Safari", "macOS"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", "Firefox", "Linux"],
    ["Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36", "Chrome", "Android"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", "Safari", "iOS"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36 Edg/141.0", "Edge", "Windows"],
    ["", "Navigateur inconnu", "Système inconnu"],
  ])("%s", (ua, browser, os) => {
    const label = deviceLabel(ua);
    expect(label).toEqual({ browser, os });
    expect(JSON.stringify(label).includes("Mozilla")).toBe(false);
  });
});

describe("problem codes", () => {
  it("every Phase 3B.3 code has a French title and a stable type", () => {
    for (const c of ["session_expired", "staff_functions_unavailable", "step_up_required", "step_up_failed", "current_password_invalid", "password_change_conflict", "mfa_challenge_invalid", "mfa_code_invalid", "mfa_locked", "mfa_replacement_requires_authorization", "mfa_enrollment_restart_limit", "mfa_not_enrolled", "unknown_outcome"] as const) {
      expect(PROBLEM_CODES).toContain(c);
      const b = problemBody(400, c);
      expect([c, b.type.endsWith(c), b.title.length > 3]).toEqual([c, true, true]);
    }
  });
});
