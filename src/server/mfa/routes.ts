/**
 * The /api/v1/mfa/* handlers with their exact body schemas, defined once: the Next route
 * files call them with the web application's dependencies; the integration tests call the
 * SAME handlers on a disposable database.
 */
import type { AuthBase } from "../auth/transaction";
import { mfaCodeBody, mfaEmptyBody } from "@/shared/contracts/mfa";
import { handleMfaRoute } from "./http";
import { mfaCancel, mfaEnrollmentStart, mfaEnrollmentVerify, mfaRecovery, mfaReplacementStart, mfaState, mfaTotp } from "./service";

export function mfaHandlers(base?: AuthBase) {
  return {
    state: (req: Request) => handleMfaRoute(req, mfaEmptyBody, (t, c) => mfaState(t, c), base),
    totp: (req: Request) => handleMfaRoute(req, mfaCodeBody, (t, c, body) => mfaTotp(t, c, body), base),
    recovery: (req: Request) => handleMfaRoute(req, mfaCodeBody, (t, c, body) => mfaRecovery(t, c, body), base),
    replacementStart: (req: Request) => handleMfaRoute(req, mfaEmptyBody, (t, c) => mfaReplacementStart(t, c), base),
    enrollmentStart: (req: Request) => handleMfaRoute(req, mfaEmptyBody, (t, c) => mfaEnrollmentStart(t, c), base),
    enrollmentVerify: (req: Request) => handleMfaRoute(req, mfaCodeBody, (t, c, body) => mfaEnrollmentVerify(t, c, body), base),
    cancel: (req: Request) => handleMfaRoute(req, mfaEmptyBody, (t, c) => mfaCancel(t, c), base),
  };
}
