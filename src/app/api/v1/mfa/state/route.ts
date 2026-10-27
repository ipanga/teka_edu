import { mfaHandlers } from "@/server/mfa/routes";

export const dynamic = "force-dynamic";

/** POST /api/v1/mfa/state {} - purpose and step of the challenge cookie's challenge (no secret); 410 when not valid. */
export function POST(req: Request): Promise<Response> {
  return mfaHandlers().state(req);
}
