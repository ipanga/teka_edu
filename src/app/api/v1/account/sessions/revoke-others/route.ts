import { accountHandlers } from "@/server/account/routes";

export const dynamic = "force-dynamic";

/** POST /api/v1/account/sessions/revoke-others {} - every other session; pending MFA proofs invalidated (epoch); valid step-up required. */
export function POST(req: Request): Promise<Response> {
  return accountHandlers().revokeOthers(req);
}
