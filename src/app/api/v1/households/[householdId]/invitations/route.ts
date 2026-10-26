import { getMailer } from "@/server/auth/instance";
import { json } from "@/server/http/problem";
import { refusalResponse, serviceResponse } from "@/server/http/results";
import { AfterCommit, withActor } from "@/server/http/route";
import { invitationLink } from "@/server/invitations/token";
import { recordAudit } from "@/server/services/audit";
import { createInvitation, listInvitations } from "@/server/services/invitations";
import { createInvitationBody, type EmailDelivery } from "@/shared/contracts/invitations";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ householdId: string }> };

/**
 * GET /api/v1/households/{hid}/invitations - owner only (caregiver 403, non-member and
 * unknown/malformed household 404): { items: InvitationView[] }, newest first, statuses
 * pending / accepted / revoked / expired (expired also derived from the expiry time).
 */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const { householdId } = await params;
  return withActor(req, async (actor, ctx) => {
    const r = await listInvitations(ctx.tx, actor, householdId);
    return r.ok ? json(200, { items: r.items }) : refusalResponse(r.refusal, ctx.requestId);
  });
}

/**
 * POST /api/v1/households/{hid}/invitations (Idempotency-Key) { email, grants } - owner
 * only. 201 { invitation: { id, status, expiresAt }, grants, emailDelivery }. The e-mail
 * (link with the token in its fragment; no child name, no household label) is sent only
 * AFTER the transaction committed; emailDelivery says honestly whether the mail server
 * confirmed it ("failed" = failed OR UNCONFIRMED delivery: the server may have accepted
 * the message before the acknowledgement was lost, so nobody can assert that no one holds
 * the token. The pending invitation still opens only for its intended, verified address;
 * revoke + invite again is the recovery). A replay returns the stored answer with
 * emailDelivery "not_resent" and sends nothing. Errors: 422 self_invitation / validation_failed / unknown_field,
 * 409 already_member / invitation_pending / child_archived / idempotency_key_reused,
 * 404 (unknown or other-household child, non-member), 403 (caregiver), 429 (20 per
 * household per 24 h).
 */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const { householdId } = await params;
  return withActor(
    req,
    async (actor, ctx) => {
      const { result, mail } = await createInvitation(ctx.tx, actor, householdId, ctx.body, ctx.idempotencyKey ?? "", ctx.requestId);
      if (result.kind === "replayed") {
        const stored = (result.body ?? {}) as Record<string, unknown>;
        return json(result.status, { ...stored, emailDelivery: "not_resent" satisfies EmailDelivery }, { "Idempotent-Replay": "true" });
      }
      if (result.kind !== "ok" || !mail) return serviceResponse(result, ctx.requestId);
      const body = result.body;
      return new AfterCommit(async () => {
        let delivery: EmailDelivery = "sent";
        try {
          await getMailer().sendInvitation(mail.to, invitationLink(ctx.appOrigin, mail.token));
        } catch {
          delivery = "failed";
          // Honest trail of the failed or unconfirmed delivery (ids only; the plaintext token
          // is not kept by the server after this request).
          await recordAudit(ctx.db, {
            actorType: "adult",
            actorUserId: actor.userId,
            action: "invitation.email_delivery",
            outcome: "failure",
            targetType: "invitation",
            targetId: body.invitation.id,
            requestId: ctx.requestId,
          }).catch(() => undefined);
        }
        return json(201, { ...body, emailDelivery: delivery }, { Location: `/api/v1/households/${householdId.toLowerCase()}/invitations` });
      });
    },
    { mutating: true, idempotent: true, body: createInvitationBody },
  );
}
