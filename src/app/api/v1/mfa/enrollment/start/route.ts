import { mfaHandlers } from "@/server/mfa/routes";

export const dynamic = "force-dynamic";

/** POST /api/v1/mfa/enrollment/start {} - a new pending key (QR SVG + manual key), shown once, no-store; at most 3 per challenge. */
export function POST(req: Request): Promise<Response> {
  return mfaHandlers().enrollmentStart(req);
}
