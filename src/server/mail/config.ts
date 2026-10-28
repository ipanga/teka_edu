/**
 * Phase 3D.1 mail provider configuration: PURE functions over an environment-like record.
 * They never read a credential store, never print, log or return a credential value (errors
 * and issues name variables only) and never construct a provider client.
 *
 * - assertLocalMailSelection: used by getEnv() (which stays local/test/ci only). Mailpit is the
 *   only provider; MAIL_PROVIDER absent means "mailpit" (the accepted A/B/C env files). Any
 *   Resend key, Resend SDK override (base URL, user agent, debug) or Reply-To is refused, so
 *   local runs and ordinary CI can never hold a key or reach the Resend API.
 * - validateProductionMailConfig: the future production checklist (Resend, the verified
 *   sending identity, the production origin). It is NOT wired into any runtime in Phase 3D: no
 *   production runtime exists and getEnv() refuses TEKA_ENV=production. Its only output that
 *   can build a real client is a branded object accepted by resend-client.ts.
 */
export const PRODUCTION_APP_ORIGIN = "https://edu.tootiye.com";
/** Owner-reported verified sending identity (notify.tootiye.com, verified in Resend by the owner). */
export const PRODUCTION_MAIL_FROM = "Teka Edu <notifications@notify.tootiye.com>";
/** The only API origin the real client may use (passed explicitly, never from the environment). */
export const RESEND_API_ORIGIN = "https://api.resend.com";
/** The SDK reads these from process.env when they are not passed: always refused. */
export const RESEND_SDK_ENV_OVERRIDES = ["RESEND_BASE_URL", "RESEND_USER_AGENT", "RESEND_DEBUG"] as const;
export const MAIL_PROVIDERS = ["mailpit", "resend"] as const;
export type MailProvider = (typeof MAIL_PROVIDERS)[number];

/** Resend keys start with "re_"; one printable token, no whitespace, at most 256 characters. */
const RESEND_KEY_SHAPE = /^re_[A-Za-z0-9_-]{16,253}$/;

export type MailEnv = Readonly<Record<string, string | undefined>>;

export class MailConfigError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(`Invalid mail configuration: ${issues.join("; ")}`);
    this.name = "MailConfigError";
  }
}

const present = (env: MailEnv, name: string) => env[name] !== undefined;

/** Local runtime (TEKA_ENV local/test/ci): Mailpit only. Throws with variable names only. */
export function assertLocalMailSelection(env: MailEnv): { provider: "mailpit" } {
  const issues: string[] = [];
  const provider = env.MAIL_PROVIDER;
  if (provider !== undefined && provider !== "mailpit") {
    issues.push(provider === "resend" ? "MAIL_PROVIDER=resend is refused outside an authorised production deployment" : "MAIL_PROVIDER must be mailpit");
  }
  if (present(env, "RESEND_API_KEY")) issues.push("RESEND_API_KEY must not be set in a local, test or CI environment");
  if (present(env, "RESEND_WEBHOOK_SECRET")) issues.push("RESEND_WEBHOOK_SECRET must not be set in a local, test or CI environment");
  for (const name of RESEND_SDK_ENV_OVERRIDES) if (present(env, name)) issues.push(`${name} must not be set`);
  if (present(env, "MAIL_REPLY_TO")) issues.push("MAIL_REPLY_TO is not supported (no Reply-To until the owner names one)");
  if (issues.length) throw new MailConfigError(issues);
  return { provider: "mailpit" };
}

declare const productionBrand: unique symbol;
/** The key is NOT a property: logging or serialising this object can never reveal it. */
export type ProductionMailConfig = {
  readonly provider: "resend";
  readonly from: string;
  readonly appOrigin: string;
  readonly apiOrigin: string;
  readonly [productionBrand]: true;
};

const validated = new WeakMap<object, string>();

/** True only for an object returned by validateProductionMailConfig (never a hand-made literal). */
export function isValidatedProductionMailConfig(c: unknown): c is ProductionMailConfig {
  return typeof c === "object" && c !== null && validated.has(c);
}

/** For resend-client.ts only: the key bound to a validated configuration (undefined otherwise). */
export function productionApiKeyOf(c: ProductionMailConfig): string | undefined {
  return validated.get(c);
}

/**
 * The production checklist (pure). Issues name variables and rules only; the key is checked
 * for shape and never echoed. Returns a frozen, branded configuration on success.
 */
export function validateProductionMailConfig(env: MailEnv): { ok: true; config: ProductionMailConfig } | { ok: false; issues: string[] } {
  const issues: string[] = [];
  if (env.TEKA_ENV !== "production") issues.push("TEKA_ENV must be production");
  if (env.MAIL_PROVIDER !== "resend") issues.push("MAIL_PROVIDER must be resend");
  const key = env.RESEND_API_KEY;
  if (key === undefined || key === "") issues.push("RESEND_API_KEY is missing");
  else if (!RESEND_KEY_SHAPE.test(key)) issues.push("RESEND_API_KEY is malformed (expected one re_ token without whitespace, at most 256 characters)");
  if (env.MAIL_FROM !== PRODUCTION_MAIL_FROM) issues.push(`MAIL_FROM must be exactly ${PRODUCTION_MAIL_FROM}`);
  if (env.APP_ORIGIN !== PRODUCTION_APP_ORIGIN) issues.push(`APP_ORIGIN must be exactly ${PRODUCTION_APP_ORIGIN}`);
  for (const name of ["SMTP_HOST", "SMTP_PORT"]) if (present(env, name)) issues.push(`${name} must not be set with the Resend provider`);
  for (const name of RESEND_SDK_ENV_OVERRIDES) if (present(env, name)) issues.push(`${name} must not be set`);
  if (present(env, "MAIL_REPLY_TO")) issues.push("MAIL_REPLY_TO is not supported (no Reply-To until the owner names one)");
  if (issues.length || key === undefined) return { ok: false, issues };
  const config = Object.freeze({ provider: "resend" as const, from: PRODUCTION_MAIL_FROM, appOrigin: PRODUCTION_APP_ORIGIN, apiOrigin: RESEND_API_ORIGIN }) as ProductionMailConfig;
  validated.set(config, key);
  return { ok: true, config };
}
