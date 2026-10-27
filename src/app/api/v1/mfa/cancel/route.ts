import { mfaHandlers } from "@/server/mfa/routes";

export const dynamic = "force-dynamic";

/** POST /api/v1/mfa/cancel {} - consumes the challenge (if any) and clears its cookie. */
export function POST(req: Request): Promise<Response> {
  return mfaHandlers().cancel(req);
}
