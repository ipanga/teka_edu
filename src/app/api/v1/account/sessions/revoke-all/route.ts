import { accountHandlers } from "@/server/account/routes";

export const dynamic = "force-dynamic";

/** POST /api/v1/account/sessions/revoke-all {} - every session including this one (signed out); valid step-up required. */
export function POST(req: Request): Promise<Response> {
  return accountHandlers().revokeAll(req);
}
