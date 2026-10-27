import { accountHandlers } from "@/server/account/routes";

export const dynamic = "force-dynamic";

/** GET /api/v1/account - e-mail (read-only), display name and its version, deferred controls labelled as such. */
export function GET(req: Request): Promise<Response> {
  return accountHandlers().getAccount(req);
}

/** PATCH /api/v1/account { displayName, expectedVersion } - 409 version_conflict with currentVersion when stale. */
export function PATCH(req: Request): Promise<Response> {
  return accountHandlers().patchAccount(req);
}
