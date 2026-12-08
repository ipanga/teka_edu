import { staffGrantsHandler } from "@/server/admin/security";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/security/staff-grants[?includeRevoked=1] - Superadmin only (0029); contract: docs/v2-phase07c/security/README.md. */
export function GET(req: Request): Promise<Response> {
  return staffGrantsHandler(req);
}
