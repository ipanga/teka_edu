import { getEnv } from "@/server/config/env";
import { DISPLAY_HOUSEHOLD_COOKIE, DISPLAY_HOUSEHOLD_MAX_AGE_SECONDS } from "@/server/config/cookies";
import { json, problem } from "@/server/http/problem";
import { withActor } from "@/server/http/route";
import { displayHouseholdBody } from "@/shared/contracts/children";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/display-household { householdId } - remembers which of MY households the
 * family pages display. Same-origin JSON only; the household must be one of the actor's
 * current active memberships (otherwise the same 404 as an unknown id). The cookie is a
 * display preference, never an authorisation input (src/server/config/cookies.ts).
 */
export function POST(req: Request): Promise<Response> {
  return withActor(
    req,
    (actor, ctx) => {
      // actor.memberships were read inside this request's context transaction (current state).
      const hid = ctx.body.householdId.toLowerCase();
      if (!actor.memberships.some((m) => m.householdId === hid)) return Promise.resolve(problem(404, "not_found", { requestId: ctx.requestId }));
      const secure = getEnv().secureCookies ? "; Secure" : "";
      return Promise.resolve(
        json(200, { householdId: hid }, {
          "Set-Cookie": `${DISPLAY_HOUSEHOLD_COOKIE}=${hid}; Path=/; Max-Age=${DISPLAY_HOUSEHOLD_MAX_AGE_SECONDS}; HttpOnly; SameSite=Lax${secure}`,
        }),
      );
    },
    { mutating: true, body: displayHouseholdBody },
  );
}
