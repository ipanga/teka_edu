import { getEnv } from "../config/env";
import { getDb } from "../db/client";
import { createAuth, type TekaAuth } from "./auth";
import { createMailer, type Mailer } from "./mailer";

const key = Symbol.for("teka.auth");
const mailerKey = Symbol.for("teka.mailer");
type G = typeof globalThis & { [key]?: TekaAuth; [mailerKey]?: Mailer };

/**
 * Process-wide mailer (local test inbox only, see mailer.ts). Shared by the
 * authentication library and the invitation routes. Integration tests may place a
 * labelled recording mailer under the same global key before the first use.
 */
export function getMailer(): Mailer {
  const g = globalThis as G;
  if (!g[mailerKey]) {
    const env = getEnv();
    g[mailerKey] = createMailer({ host: env.smtpHost, port: env.smtpPort, from: env.mailFrom, appOrigin: env.appOrigin });
  }
  return g[mailerKey];
}

/** Process-wide Better Auth instance for the web application (lazy). */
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
    });
  }
  return g[key];
}
