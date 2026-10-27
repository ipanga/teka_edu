import { mfaHandlers } from "@/server/mfa/routes";

export const dynamic = "force-dynamic";

/** POST /api/v1/mfa/replacement/start {} - lost factor without a code: needs a valid operator authorisation (else 409). */
export function POST(req: Request): Promise<Response> {
  return mfaHandlers().replacementStart(req);
}
