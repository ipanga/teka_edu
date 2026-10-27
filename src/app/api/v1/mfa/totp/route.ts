import { mfaHandlers } from "@/server/mfa/routes";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/mfa/totp { code } - completes an MFA sign-in from a sign_in challenge: 200
 * { status: "signed_in" } + session cookie (password_totp; staff: 8 h absolute), or 401
 * mfa_code_invalid, 410 mfa_challenge_invalid (cookie cleared), 429 mfa_locked / rate_limited.
 */
export function POST(req: Request): Promise<Response> {
  return mfaHandlers().totp(req);
}
