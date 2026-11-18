import { getEnv } from "../config/env";
import { getDb } from "../db/client";
import { createMailLedger } from "../mail/ledger";
import { createAuth, type TekaAuth } from "./auth";
import { createMailer, createProductionMailer, type Mailer } from "./mailer";
import type { AuthBase } from "./transaction";

const key = Symbol.for("teka.auth");
const mailerKey = Symbol.for("teka.mailer");
type G = typeof globalThis & { [key]?: TekaAuth; [mailerKey]?: Mailer };

/**
 * Process-wide mailer (local test inbox only, see mailer.ts). Shared by the
 * authentication library and the invitation routes. Integration tests may place a
 * labelled recording mailer under the same global key before the first use.
 * Phase 3D.1: token-bearing messages leave a best-effort metadata trace (mail/ledger.ts).
 */
export function getMailer(): Mailer {
  const g = globalThis as G;
  if (!g[mailerKey]) {
    const env = getEnv();
    // OVH production readiness: production selects the reviewed Resend composition; local / test / ci keep Mailpit.
    g[mailerKey] = env.production
      ? createProductionMailer({ mail: env.production.mail, ledger: createMailLedger(getDb()) })
      : createMailer({ host: env.smtpHost, port: env.smtpPort, from: env.mailFrom, appOrigin: env.appOrigin, ledger: createMailLedger(getDb()) });
  }
  return g[mailerKey];
}

/**
 * Process-wide Better Auth instance (lazy), used ONLY to read sessions (getSession in
 * resolveIdentity, two-phase refresh) and cookie names. It has no request scope: its
 * session hook refuses every creation and its mail callbacks refuse to send. Every native
 * write goes through a request-transaction instance (src/server/auth/transaction.ts).
 */
export function getAuth(): TekaAuth {
  const g = globalThis as G;
  if (!g[key]) {
    const env = getEnv();
    g[key] = createAuth({
      db: getDb(),
      mailer: getMailer(),
      appOrigin: env.appOrigin,
      secret: env.authSecret,
      secureCookies: env.secureCookies,
      scope: null,
    });
  }
  return g[key];
}

/** Dependencies of the per-request transaction-scoped instances of the web application. */
export function getAuthBase(): AuthBase {
  const env = getEnv();
  return { db: getDb(), mailer: getMailer(), appOrigin: env.appOrigin, secret: env.authSecret, secureCookies: env.secureCookies };
}
