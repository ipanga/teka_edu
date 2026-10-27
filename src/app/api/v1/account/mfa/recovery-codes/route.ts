import { accountHandlers } from "@/server/account/routes";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/account/mfa/recovery-codes { totpCode } - password_totp session + valid
 * password_totp step-up + a fresh TOTP: new codes shown once (no-store), old codes invalid.
 */
export function POST(req: Request): Promise<Response> {
  return accountHandlers().recoveryCodes(req);
}
