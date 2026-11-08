import { mfaHandlers } from "@/server/mfa/routes";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/mfa/recovery { code } - a recovery code turns the sign_in challenge into a
 * recovery challenge (any A2 code, staff included; a legacy code of a non-staff adult) or,
 * on the fixture-only operator path with a legacy staff bank, a replacement challenge; never
 * a session. A staff legacy bank otherwise: 409 mfa_replacement_requires_authorization
 * before any code is checked (src/server/mfa/service.ts mfaRecovery).
 */
export function POST(req: Request): Promise<Response> {
  return mfaHandlers().recovery(req);
}
