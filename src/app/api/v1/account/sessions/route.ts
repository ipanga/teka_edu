import { accountHandlers } from "@/server/account/routes";

export const dynamic = "force-dynamic";

/** GET /api/v1/account/sessions - own live sessions: id, browser/OS family, last-activity day, current. Never a token, IP or raw user agent. */
export function GET(req: Request): Promise<Response> {
  return accountHandlers().listSessions(req);
}
