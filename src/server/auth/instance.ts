import { getEnv } from "../config/env";
import { getDb } from "../db/client";
import { createAuth, type TekaAuth } from "./auth";
import { createMailer } from "./mailer";

const key = Symbol.for("teka.auth");
type G = typeof globalThis & { [key]?: TekaAuth };

/** Process-wide Better Auth instance for the web application (lazy). */
export function getAuth(): TekaAuth {
  const g = globalThis as G;
  if (!g[key]) {
    const env = getEnv();
    g[key] = createAuth({
      db: getDb(),
      mailer: createMailer({ host: env.smtpHost, port: env.smtpPort, from: env.mailFrom, appOrigin: env.appOrigin }),
      appOrigin: env.appOrigin,
      secret: env.authSecret,
      secureCookies: env.secureCookies,
    });
  }
  return g[key];
}
