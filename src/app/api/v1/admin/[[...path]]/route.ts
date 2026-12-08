import { adminApiHandlers } from "@/server/admin/routes";

export const dynamic = "force-dynamic";

/**
 * /api/v1/admin/*: the reserved staff-area answers (Phase 3B) unless the LOCAL Superadmin console mode is on
 * (TEKA_SUPERADMIN_CONSOLE=fixture, TEKA_ENV test / ci, disposable database): see src/server/admin/routes.ts.
 */
export function GET(req: Request): Promise<Response> {
  return adminApiHandlers().GET(req);
}
export function POST(req: Request): Promise<Response> {
  return adminApiHandlers().POST(req);
}
export function PUT(req: Request): Promise<Response> {
  return adminApiHandlers().OTHER(req);
}
export function PATCH(req: Request): Promise<Response> {
  return adminApiHandlers().OTHER(req);
}
export function DELETE(req: Request): Promise<Response> {
  return adminApiHandlers().OTHER(req);
}
