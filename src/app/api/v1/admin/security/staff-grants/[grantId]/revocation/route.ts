import { staffRevocationHandler } from "@/server/admin/security";

export const dynamic = "force-dynamic";

/** POST /api/v1/admin/security/staff-grants/{grantId}/revocation { reason } - Superadmin + fresh step-up (0029). */
export async function POST(req: Request, ctx: { params: Promise<{ grantId: string }> }): Promise<Response> {
  const { grantId } = await ctx.params;
  return staffRevocationHandler(req, grantId);
}
