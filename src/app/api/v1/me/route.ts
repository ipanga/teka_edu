import { json } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import type { MeView } from "@/shared/contracts/households";

export const dynamic = "force-dynamic";

/** The current adult: safe identity and memberships only (never a cookie or session secret). */
export function GET(req: Request): Promise<Response> {
  return withActor(req, (actor) => {
    const body: MeView = {
      id: actor.userId,
      email: actor.email,
      emailVerified: true,
      status: "active",
      globalRoles: actor.staffRoles,
      session: { mfa: actor.assurance === "password_totp", expiresAt: actor.sessionExpiresAt.toISOString() },
      memberships: actor.memberships,
    };
    return Promise.resolve(json(200, body));
  });
}
