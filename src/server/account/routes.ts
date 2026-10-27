/**
 * The /api/v1/account/* handlers with their exact options (body schema, mutating guard,
 * rate limit), defined once: the Next route files call them with the web application's
 * dependencies; the integration tests call the SAME handlers on a disposable database.
 */
import { problem } from "../http/problem";
import { ACCOUNT_SECURITY_LIMIT, accountSecurityKey, STEP_UP_LIMIT, stepUpKey } from "../services/rate-limit";
import { accountEmptyBody, accountPatchBody, recoveryCodesBody, stepUpBody } from "@/shared/contracts/account";
import { withAccount, type AccountDeps } from "./http";
import {
  getAccount,
  getAccountSecurity,
  listSessions,
  patchAccount,
  regenerateRecoveryCodes,
  revokeAllSessions,
  revokeOtherSessions,
  revokeSession,
  stepUp,
} from "./service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const securityLimit = { key: accountSecurityKey, ...ACCOUNT_SECURITY_LIMIT };
const stepUpLimit = { key: stepUpKey, ...STEP_UP_LIMIT };

export function accountHandlers(deps?: AccountDeps) {
  return {
    getAccount: (req: Request) => withAccount(req, (c) => getAccount(c), {}, deps),
    patchAccount: (req: Request) => withAccount(req, (c) => patchAccount(c), { mutating: true, body: accountPatchBody }, deps),
    getSecurity: (req: Request) => withAccount(req, (c) => getAccountSecurity(c), {}, deps),
    stepUp: (req: Request) => withAccount(req, (c) => stepUp(c), { mutating: true, body: stepUpBody, limit: stepUpLimit }, deps),
    listSessions: (req: Request) => withAccount(req, (c) => listSessions(c), {}, deps),
    revokeSession: (req: Request, sessionId: string) =>
      withAccount(
        req,
        (c) => (UUID.test(sessionId) ? revokeSession(c, sessionId) : Promise.resolve(problem(404, "not_found", { requestId: c.requestId }))),
        { mutating: true, body: accountEmptyBody, limit: securityLimit },
        deps,
      ),
    revokeOthers: (req: Request) => withAccount(req, (c) => revokeOtherSessions(c), { mutating: true, body: accountEmptyBody, limit: securityLimit }, deps),
    revokeAll: (req: Request) => withAccount(req, (c) => revokeAllSessions(c), { mutating: true, body: accountEmptyBody, limit: securityLimit }, deps),
    recoveryCodes: (req: Request) => withAccount(req, (c) => regenerateRecoveryCodes(c), { mutating: true, body: recoveryCodesBody, limit: stepUpLimit }, deps),
  };
}
