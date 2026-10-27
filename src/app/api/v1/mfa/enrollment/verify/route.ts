import { mfaHandlers } from "@/server/mfa/routes";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/mfa/enrollment/verify { code } - verifies the FIRST code of the pending key,
 * then activates (or replaces) the factor atomically: 200 { status, recoveryCodes } shown
 * once, every session revoked, NO session created (sign in again with the next code).
 */
export function POST(req: Request): Promise<Response> {
  return mfaHandlers().enrollmentVerify(req);
}
