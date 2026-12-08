import { z } from "zod";
import { parseAdminConsoleMode } from "../admin/config";
import { parseEditorialMode } from "../editorial/config";
import { assertLocalMailSelection } from "../mail/config";
import { assertAppOrigin, assertLocalDatabaseUrl, assertLocalSmtp } from "./local-guards";
import { loadProductionConfig, type ProductionConfig, type SecretReader } from "./production";

/**
 * Runtime configuration of the web application, validated lazily (at first use, not
 * at build time) so that `next build` never needs secrets. Values are never logged.
 *
 * Phase 3A accepts only local environments. A `production` value is refused: no
 * production configuration is authorised in this phase.
 * Phase 3D.1: still local-only. Mail goes to Mailpit; MAIL_PROVIDER may be absent or
 * "mailpit"; a Resend key, a Resend SDK override (RESEND_BASE_URL, RESEND_USER_AGENT,
 * RESEND_DEBUG) or MAIL_REPLY_TO is refused (src/server/mail/config.ts). The production mail
 * checklist (validateProductionMailConfig) is pure and is not called here.
 * Phase 3D.2: TEKA_EDITORIAL_FEATURE is optional (disabled when absent); "fixture" is accepted
 * only in test/ci with a strictly disposable database (src/server/editorial/config.ts).
 * OVH production readiness (2026-11-18): TEKA_ENV=production is now a SEPARATE, explicit branch validated entirely by
 * src/server/config/production.ts (exact origin, file-only secrets, pinned private database with verified TLS,
 * Resend only, every local / test switch refused). The local / test / ci branch below is unchanged.
 */
const schema = z.object({
  TEKA_ENV: z.enum(["local", "test", "ci"]),
  APP_ORIGIN: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  DATABASE_URL: z.string().min(1),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int(),
  MAIL_FROM: z.string().min(3),
});

export type AppEnv = {
  tekaEnv: "local" | "test" | "ci" | "production";
  appOrigin: string;
  appUrl: URL;
  secureCookies: boolean;
  authSecret: string;
  /** Local / test / ci only ("" in production: the production pool uses `production.database`). */
  databaseUrl: string;
  smtpHost: string;
  smtpPort: number;
  mailFrom: string;
  /** Present only when tekaEnv is "production". */
  production?: ProductionConfig;
};

let cached: AppEnv | undefined;
let secretReaderForTests: SecretReader | undefined;

function productionEnv(): AppEnv {
  const p = loadProductionConfig(process.env, secretReaderForTests);
  // Migration 0023: the production editorial mode is validated with the rest (disabled by default; refused otherwise).
  parseEditorialMode(process.env);
  // TEKA-V2-P07C: the Superadmin console is never available in production (any value but absent / "off" refuses).
  parseAdminConsoleMode(process.env);
  const appUrl = new URL(p.appOrigin);
  return {
    tekaEnv: "production",
    appOrigin: appUrl.origin,
    appUrl,
    secureCookies: true,
    authSecret: p.authSecret,
    databaseUrl: "",
    smtpHost: "",
    smtpPort: 0,
    mailFrom: p.mailFrom,
    production: p,
  };
}

export function getEnv(): AppEnv {
  if (cached) return cached;
  if (process.env.TEKA_ENV === "production") {
    cached = productionEnv();
    return cached;
  }
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid or missing environment configuration: ${fields}`);
  }
  const e = parsed.data;
  // Phase 3B.3: a stray BETTER_AUTH_SECRETS would silently switch the library to a
  // versioned keyring and change the TOTP / recovery-code ciphertext format (note §1.3).
  if (process.env.BETTER_AUTH_SECRETS !== undefined) {
    throw new Error("Invalid environment configuration: BETTER_AUTH_SECRETS is not supported (one BETTER_AUTH_SECRET only)");
  }
  const appUrl = assertAppOrigin(e.APP_ORIGIN, e.TEKA_ENV);
  assertLocalDatabaseUrl(e.DATABASE_URL);
  assertLocalSmtp(e.SMTP_HOST, e.SMTP_PORT);
  assertLocalMailSelection(process.env);
  // Phase 3D.2: the editorial feature gate is validated with the rest (disabled by default).
  parseEditorialMode(process.env);
  // TEKA-V2-P07C: the local Superadmin console gate (disabled by default; fixture mode on disposable databases only).
  parseAdminConsoleMode(process.env);
  cached = {
    tekaEnv: e.TEKA_ENV,
    appOrigin: appUrl.origin,
    appUrl,
    // Secure cookies whenever the origin is HTTPS. Plain HTTP is only accepted on a
    // loopback origin (assertAppOrigin), which is the single explicit local exception.
    secureCookies: appUrl.protocol === "https:",
    authSecret: e.BETTER_AUTH_SECRET,
    databaseUrl: e.DATABASE_URL,
    smtpHost: e.SMTP_HOST,
    smtpPort: e.SMTP_PORT,
    mailFrom: e.MAIL_FROM,
  };
  return cached;
}

/** Test helper: forget the cached configuration. */
export function resetEnvCacheForTests(): void {
  cached = undefined;
}

/** Test helper: read production secrets from a fake store instead of /run/secrets (undefined restores the default). */
export function setProductionSecretReaderForTests(reader: SecretReader | undefined): void {
  secretReaderForTests = reader;
  cached = undefined;
}
