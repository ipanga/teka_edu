import { mfaHandlers } from "@/server/mfa/routes";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/mfa/recovery { code } - a recovery code turns the sign_in challenge into a
 * recovery (no grant) or replacement (staff with an operator authorisation) challenge; never
 * a session. Staff without authorisation: 409 mfa_replacement_requires_authorization before
 * any code is checked.
 */
export function POST(req: Request): Promise<Response> {
  return mfaHandlers().recovery(req);
}
