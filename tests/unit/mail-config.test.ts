/**
 * Phase 3D.1 provider selection and the pure production checklist: Mailpit is the only local
 * provider; any Resend key, SDK override or Reply-To is refused locally (getEnv included); the
 * production validator names variables only and never echoes the key; its result is branded
 * and carries no key property. Synthetic fake key from tests/support/mail-fixtures.ts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { getEnv, resetEnvCacheForTests } from "@/server/config/env";
import {
  assertLocalMailSelection,
  isValidatedProductionMailConfig,
  MailConfigError,
  PRODUCTION_APP_ORIGIN,
  PRODUCTION_MAIL_FROM,
  productionApiKeyOf,
  RESEND_API_ORIGIN,
  validateProductionMailConfig,
} from "@/server/mail/config";
import { fakeResendKey } from "../support/mail-fixtures";

const prodEnv = (key: string, extra: Record<string, string | undefined> = {}) => ({
  TEKA_ENV: "production",
  MAIL_PROVIDER: "resend",
  RESEND_API_KEY: key,
  MAIL_FROM: PRODUCTION_MAIL_FROM,
  APP_ORIGIN: PRODUCTION_APP_ORIGIN,
  ...extra,
});

function refusal(fn: () => unknown): MailConfigError {
  try {
    fn();
  } catch (e) {
    if (e instanceof MailConfigError) return e;
    throw e;
  }
  throw new Error("expected a MailConfigError");
}

describe("local selection (getEnv stays local/test/ci only)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetEnvCacheForTests();
  });

  it("Mailpit when MAIL_PROVIDER is absent (the accepted A/B/C env files) or mailpit", () => {
    expect(assertLocalMailSelection({})).toEqual({ provider: "mailpit" });
    expect(assertLocalMailSelection({ MAIL_PROVIDER: "mailpit" })).toEqual({ provider: "mailpit" });
  });

  it("refuses resend, unknown providers, any Resend key or webhook secret, every SDK override and a Reply-To, naming variables only", () => {
    const key = fakeResendKey();
    for (const env of [
      { MAIL_PROVIDER: "resend" },
      { MAIL_PROVIDER: "smtp" },
      { RESEND_API_KEY: key },
      { RESEND_API_KEY: "" },
      { RESEND_WEBHOOK_SECRET: key },
      { RESEND_BASE_URL: "https://elsewhere.example" },
      { RESEND_USER_AGENT: "x" },
      { RESEND_DEBUG: "true" },
      { RESEND_DEBUG: "false" },
      { MAIL_REPLY_TO: "support@exemple.test" },
    ]) {
      const e = refusal(() => assertLocalMailSelection(env));
      expect(e.message.includes(key)).toBe(false);
      expect(e.issues.length).toBeGreaterThan(0);
    }
  });

  it("getEnv refuses a local environment holding a Resend key (value never in the message) and accepts it without", () => {
    const key = fakeResendKey();
    vi.stubEnv("TEKA_ENV", "test");
    vi.stubEnv("APP_ORIGIN", "http://localhost:3004");
    vi.stubEnv("BETTER_AUTH_SECRET", "x".repeat(48));
    vi.stubEnv("DATABASE_URL", "postgres://teka_app:pw@localhost:5432/teka_dev");
    vi.stubEnv("SMTP_HOST", "localhost");
    vi.stubEnv("SMTP_PORT", "1025");
    vi.stubEnv("MAIL_FROM", "Teka Edu (test) <ne-pas-repondre@teka-local.test>");
    resetEnvCacheForTests();
    expect(getEnv().smtpPort).toBe(1025);
    resetEnvCacheForTests();
    vi.stubEnv("RESEND_API_KEY", key);
    let message = "";
    try {
      getEnv();
    } catch (e) {
      message = e instanceof Error ? e.message : "";
    }
    expect(message).toContain("RESEND_API_KEY");
    expect(message.includes(key)).toBe(false);
    resetEnvCacheForTests();
    vi.stubEnv("RESEND_API_KEY", undefined);
    vi.stubEnv("MAIL_PROVIDER", "resend");
    expect(() => getEnv()).toThrow(MailConfigError);
    resetEnvCacheForTests();
    // TEKA_ENV=production is still refused by getEnv (no production runtime in Phase 3D).
    vi.stubEnv("MAIL_PROVIDER", undefined);
    vi.stubEnv("TEKA_ENV", "production");
    expect(() => getEnv()).toThrow();
  });
});

describe("production checklist (pure, not wired into any runtime)", () => {
  it("accepts exactly the reviewed configuration; the result is frozen, branded and holds no key property", () => {
    const key = fakeResendKey();
    const r = validateProductionMailConfig(prodEnv(key));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.config).toEqual({ provider: "resend", from: PRODUCTION_MAIL_FROM, appOrigin: PRODUCTION_APP_ORIGIN, apiOrigin: RESEND_API_ORIGIN });
    expect(Object.isFrozen(r.config)).toBe(true);
    expect(JSON.stringify(r.config).includes(key)).toBe(false);
    expect(Object.values(r.config).some((v) => v === key)).toBe(false);
    expect(isValidatedProductionMailConfig(r.config)).toBe(true);
    expect(productionApiKeyOf(r.config) === key).toBe(true);
    // A hand-made look-alike is never accepted.
    expect(isValidatedProductionMailConfig({ ...r.config })).toBe(false);
  });

  it("refuses every deviation, naming the rule and never echoing the key", () => {
    const key = fakeResendKey();
    const cases: Record<string, string | undefined>[] = [
      { TEKA_ENV: "local" },
      { TEKA_ENV: undefined },
      { MAIL_PROVIDER: "mailpit" },
      { RESEND_API_KEY: undefined },
      { RESEND_API_KEY: "" },
      { RESEND_API_KEY: `${key} ` },
      { RESEND_API_KEY: ` ${key}` },
      { RESEND_API_KEY: key.replace("re_", "rk_") },
      { RESEND_API_KEY: `${key}\n` },
      { RESEND_API_KEY: `re_${"a".repeat(300)}` },
      { MAIL_FROM: "Teka Edu <notifications@tootiye.com>" },
      { MAIL_FROM: "notifications@notify.tootiye.com" },
      { MAIL_FROM: "Autre <notifications@notify.tootiye.com>" },
      { APP_ORIGIN: "http://edu.tootiye.com" },
      { APP_ORIGIN: "https://edu.tootiye.com/" },
      { APP_ORIGIN: "http://localhost:3004" },
      { SMTP_HOST: "mailpit" },
      { SMTP_PORT: "1025" },
      { RESEND_BASE_URL: "https://elsewhere.example" },
      { RESEND_USER_AGENT: "x" },
      { RESEND_DEBUG: "true" },
      { MAIL_REPLY_TO: "support@notify.tootiye.com" },
    ];
    for (const extra of cases) {
      const r = validateProductionMailConfig(prodEnv(key, extra));
      expect([Object.keys(extra)[0], r.ok]).toEqual([Object.keys(extra)[0], false]);
      if (r.ok) continue;
      expect(r.issues.length).toBeGreaterThan(0);
      expect(r.issues.join("|").includes(key)).toBe(false);
      expect(r.issues.join("|").includes("re_a")).toBe(false);
    }
  });
});
