import { accountHandlers } from "@/server/account/routes";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/account/step-up { password, totpCode? } - recent authentication of THIS
 * session (valid 10 min). The method is inferred from the current actor: staff grant or
 * verified factor -> password + TOTP; otherwise password only (a TOTP is then 422).
 */
export function POST(req: Request): Promise<Response> {
  return accountHandlers().stepUp(req);
}
