import { auditHandler } from "@/server/admin/security";

export const dynamic = "force-dynamic";

/** GET /api/v1/admin/security/audit?before=&limit=&action=&outcome=&since=&until= - Superadmin only, read audited (0029). */
export function GET(req: Request): Promise<Response> {
  return auditHandler(req);
}
