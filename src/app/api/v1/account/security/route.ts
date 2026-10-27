import { accountHandlers } from "@/server/account/routes";

export const dynamic = "force-dynamic";

/** GET /api/v1/account/security - enrolment (the adult) and assurance (this session) as separate facts; no secret. */
export function GET(req: Request): Promise<Response> {
  return accountHandlers().getSecurity(req);
}
