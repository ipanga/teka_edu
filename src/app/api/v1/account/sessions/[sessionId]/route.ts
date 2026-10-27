import { accountHandlers } from "@/server/account/routes";

export const dynamic = "force-dynamic";

/** DELETE /api/v1/account/sessions/{id} {} - revokes one OWN session (valid step-up required); others and unknown ids: the same 404. */
export async function DELETE(req: Request, ctx: { params: Promise<{ sessionId: string }> }): Promise<Response> {
  const { sessionId } = await ctx.params;
  return accountHandlers().revokeSession(req, sessionId);
}
