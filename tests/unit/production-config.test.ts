/**
 * OVH production readiness: TEKA_ENV=production configuration. Positive and negative cases for the exact origin,
 * file-only secrets, the pinned private database endpoint with strict DSN parsing, the Teka-CA-only TLS identity,
 * refused local / test / TLS / proxy switches, the shared-edge client-address contract, the Resend-only mail path and
 * the health helpers. Disposable test PKI only (tests/fixtures/production-pki, public certificates; no private key).
 */
import { readFileSync } from "node:fs";
import { X509Certificate } from "node:crypto";
import type { PeerCertificate } from "node:tls";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getEnv, resetEnvCacheForTests, setProductionSecretReaderForTests } from "@/server/config/env";
import {
  edgeProofMatches,
  loadProductionConfig,
  normaliseClientAddress,
  parsePinnedDatabaseUrl,
  pinnedServerIdentity,
  PRODUCTION_DATABASE,
  PRODUCTION_EDGE,
  PRODUCTION_SECRET_FILES,
  ProductionConfigError,
  productionClientBucket,
  UNTRUSTED_CLIENT_BUCKET,
  validateCaBundle,
} from "@/server/config/production";
import { productionPoolConfig } from "@/server/db/client";
import { createProductionMailer } from "@/server/auth/mailer";
import { releaseSha } from "@/server/health";

const pki = (name: string) => readFileSync(new URL(`../fixtures/production-pki/${name}`, import.meta.url), "utf8");
const CA = pki("test-ca.pem");

const AUTH = "A".repeat(20) + "b".repeat(24) + "Zz09";
const EDGE = "edge_" + "q".repeat(40);
const DB_PW = "S3cret-db-password-0123456789";
const RESEND = "re_" + "k".repeat(30);
const DSN = `postgresql://teka_app:${DB_PW}@10.20.0.2:5432/teka_production`;
const SECRET_VALUES = [AUTH, EDGE, DB_PW, RESEND];

const ENV = {
  TEKA_ENV: "production",
  NODE_ENV: "production",
  APP_ORIGIN: "https://edu.tootiye.com",
  MAIL_PROVIDER: "resend",
  MAIL_FROM: "Teka Edu <notifications@notify.tootiye.com>",
};

function files(over: Partial<Record<string, string | undefined>> = {}) {
  const base: Record<string, string | undefined> = {
    [PRODUCTION_SECRET_FILES.authSecret]: `${AUTH}\n`,
    [PRODUCTION_SECRET_FILES.edgeProof]: EDGE,
    [PRODUCTION_SECRET_FILES.databaseUrl]: `${DSN}\n`,
    [PRODUCTION_SECRET_FILES.databaseCa]: CA,
    [PRODUCTION_SECRET_FILES.resendApiKey]: RESEND,
    ...over,
  };
  return (name: string) => base[name];
}

/** Removes every inherited variable for the current test (restored by vi.unstubAllEnvs in afterEach). */
function isolateEnvironment(): void {
  for (const k of Object.keys(process.env)) vi.stubEnv(k, undefined);
}

function refusal(fn: () => unknown): ProductionConfigError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ProductionConfigError);
    const err = e as ProductionConfigError;
    for (const s of SECRET_VALUES) expect(err.message.includes(s)).toBe(false);
    return err;
  }
  throw new Error("expected a ProductionConfigError");
}

afterEach(() => {
  vi.unstubAllEnvs();
  setProductionSecretReaderForTests(undefined);
  resetEnvCacheForTests();
});

describe("production configuration: valid", () => {
  it("accepts the exact production shape and pins every database field from source", () => {
    const c = loadProductionConfig(ENV, files());
    expect(c.appOrigin).toBe("https://edu.tootiye.com");
    expect(c.database.host).toBe("10.20.0.2");
    expect(c.database.port).toBe(5432);
    expect(c.database.database).toBe("teka_production");
    expect(c.database.user).toBe("teka_app");
    expect(c.database.password).toBe(DB_PW);
    expect(c.authSecret).toBe(AUTH);
    expect(c.mail.from).toBe("Teka Edu <notifications@notify.tootiye.com>");
    expect(c.database.ssl.rejectUnauthorized).toBe(true);
    expect(c.database.ssl.minVersion).toBe("TLSv1.3");
    // No secret is enumerable or serialisable.
    const serialised = JSON.stringify(c);
    for (const s of SECRET_VALUES) expect(serialised.includes(s)).toBe(false);
    expect(Object.keys(c.database)).not.toContain("password");
    expect(Object.keys(c)).not.toContain("authSecret");
  });

  it("builds an explicit pool config (never a connection string) with TLS verification from the Teka CA only", () => {
    const c = loadProductionConfig(ENV, files());
    const p = productionPoolConfig(c.database);
    expect(p).not.toHaveProperty("connectionString");
    expect(p.host).toBe(PRODUCTION_DATABASE.host);
    expect(p.database).toBe("teka_production");
    expect(p.user).toBe("teka_app");
    expect(p.password).toBe(DB_PW);
    expect(p.max).toBeLessThanOrEqual(10);
    const ssl = p.ssl as { ca: string; rejectUnauthorized: boolean; checkServerIdentity: unknown; minVersion: string };
    expect(ssl.rejectUnauthorized).toBe(true);
    expect(ssl.ca).toContain("BEGIN CERTIFICATE");
    expect(typeof ssl.checkServerIdentity).toBe("function");
    expect(ssl.minVersion).toBe("TLSv1.3");
  });

  it("getEnv selects the production branch with secure cookies and no local database URL", () => {
    // A production container starts from its own environment only. The production guard refuses the runner's VITEST*
    // variables (first local run) and the CI job's local secrets (first CI run 44400310251: BETTER_AUTH_SECRET,
    // DATABASE_ADMIN_URL, SMTP_*, ...), so every inherited variable is removed for these two assertions.
    isolateEnvironment();
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
    setProductionSecretReaderForTests(files());
    expect(Object.keys(process.env).sort()).toEqual(Object.keys(ENV).sort());
    const env = getEnv();
    expect(env.tekaEnv).toBe("production");
    expect(env.secureCookies).toBe(true);
    expect(env.databaseUrl).toBe("");
    expect(env.production?.database.host).toBe("10.20.0.2");
  });

  it("getEnv refuses production when a file is missing, naming the file only", () => {
    isolateEnvironment();
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
    setProductionSecretReaderForTests(files({ [PRODUCTION_SECRET_FILES.databaseUrl]: undefined }));
    const e = refusal(() => getEnv());
    expect(e.message).toContain("teka_database_url is missing");
  });
});

describe("production configuration: refusals", () => {
  it("refuses to start with an inherited CI / local environment (secrets and SMTP present)", () => {
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
    vi.stubEnv("BETTER_AUTH_SECRET", "x".repeat(48));
    vi.stubEnv("DATABASE_ADMIN_URL", "postgres://postgres:pw@localhost:5432/postgres");
    vi.stubEnv("SMTP_HOST", "localhost");
    setProductionSecretReaderForTests(files());
    const e = refusal(() => getEnv());
    for (const n of ["BETTER_AUTH_SECRET", "DATABASE_ADMIN_URL", "SMTP_HOST"]) expect(e.message).toContain(n);
  });

  it.each([
    ["TEKA_ENV", "local"],
    ["APP_ORIGIN", "http://edu.tootiye.com"],
    ["APP_ORIGIN", "https://edu.tootiye.com/"],
    ["APP_ORIGIN", "https://localhost:3006"],
    ["APP_ORIGIN", "https://teka-edu.vercel.app"],
    ["MAIL_PROVIDER", "mailpit"],
    ["MAIL_FROM", "Teka Edu (test) <ne-pas-repondre@teka-local.test>"],
    ["NODE_ENV", "development"],
  ])("refuses %s=%s", (key, value) => {
    refusal(() => loadProductionConfig({ ...ENV, [key]: value }, files()));
  });

  it.each([
    "BETTER_AUTH_SECRET",
    "DATABASE_URL",
    "DATABASE_MIGRATOR_URL",
    "DATABASE_ADMIN_URL",
    "POSTGRES_PASSWORD",
    "RESEND_API_KEY",
    "RESEND_BASE_URL",
    "RESEND_DEBUG",
    "SMTP_HOST",
    "SMTP_PORT",
    "MAIL_REPLY_TO",
    "TEKA_EDITORIAL_FEATURE",
    "TEKA_EDITORIAL_CANONICAL_CONFIRM",
    "NODE_TLS_REJECT_UNAUTHORIZED",
    "NODE_EXTRA_CA_CERTS",
    "NODE_OPTIONS",
    "NODE_USE_ENV_PROXY",
    "SSL_CERT_FILE",
    "PGSSLMODE",
    "PGHOST",
    "PGOPTIONS",
    "PGPASSWORD",
    "HTTPS_PROXY",
    "https_proxy",
    "ALL_PROXY",
    "TEKA_TEST_CLOCK",
    "TEKA_E2E_MODE",
    "VITEST",
    "PLAYWRIGHT_BASE_URL",
  ])("refuses the environment variable %s in production (secrets are files; local, test, TLS and proxy switches are refused)", (name) => {
    const e = refusal(() => loadProductionConfig({ ...ENV, [name]: "x" }, files()));
    expect(e.message).toContain(name);
  });

  it.each([
    ["missing", undefined],
    ["local host", `postgresql://teka_app:${DB_PW}@localhost:5432/teka_production`],
    ["compose host", `postgresql://teka_app:${DB_PW}@db:5432/teka_production`],
    ["public DB IP", `postgresql://teka_app:${DB_PW}@51.222.220.79:5432/teka_production`],
    ["another private IP", `postgresql://teka_app:${DB_PW}@10.20.0.3:5432/teka_production`],
    ["alternative IPv4 spelling", `postgresql://teka_app:${DB_PW}@0x0a.20.0.2:5432/teka_production`],
    ["host name", `postgresql://teka_app:${DB_PW}@db.internal:5432/teka_production`],
    ["implicit port", `postgresql://teka_app:${DB_PW}@10.20.0.2/teka_production`],
    ["other port", `postgresql://teka_app:${DB_PW}@10.20.0.2:6432/teka_production`],
    ["sslmode override", `${DSN}?sslmode=disable`],
    ["host override", `${DSN}?host=evil.example`],
    ["fragment", `${DSN}#x`],
    ["other database", `postgresql://teka_app:${DB_PW}@10.20.0.2:5432/postgres`],
    ["shared database", `postgresql://teka_app:${DB_PW}@10.20.0.2:5432/pg_backup_fixture_source`],
    ["encoded path", `postgresql://teka_app:${DB_PW}@10.20.0.2:5432/teka%5Fproduction`],
    ["migrator role at runtime", `postgresql://teka_migrator:${DB_PW}@10.20.0.2:5432/teka_production`],
    ["superuser", `postgresql://postgres:${DB_PW}@10.20.0.2:5432/teka_production`],
    ["short password", "postgresql://teka_app:short@10.20.0.2:5432/teka_production"],
    ["no credentials", "postgresql://10.20.0.2:5432/teka_production"],
    ["whitespace", `postgresql://teka_app:${DB_PW}@10.20.0.2:5432/teka_production extra`],
    ["other scheme", `mysql://teka_app:${DB_PW}@10.20.0.2:5432/teka_production`],
  ])("refuses a runtime DSN with %s", (_label, dsn) => {
    const e = refusal(() => loadProductionConfig(ENV, files({ [PRODUCTION_SECRET_FILES.databaseUrl]: dsn })));
    expect(e.message).toContain("teka_database_url");
    expect(e.message.includes(DB_PW)).toBe(false);
  });

  it("parsePinnedDatabaseUrl accepts the migrator DSN only for the migrator role", () => {
    const migrator = `postgresql://teka_migrator:${DB_PW}@10.20.0.2:5432/teka_production`;
    expect(parsePinnedDatabaseUrl(migrator, "teka_migrator", "x")).toEqual({ password: DB_PW });
    expect("issue" in parsePinnedDatabaseUrl(migrator, "teka_app", "x")).toBe(true);
  });

  it.each([
    ["auth secret too short", { [PRODUCTION_SECRET_FILES.authSecret]: "short-secret-0123456789012345678901" }],
    ["auth secret with inner whitespace", { [PRODUCTION_SECRET_FILES.authSecret]: `${AUTH} ${AUTH}` }],
    ["edge proof missing", { [PRODUCTION_SECRET_FILES.edgeProof]: undefined }],
    ["edge proof short", { [PRODUCTION_SECRET_FILES.edgeProof]: "short" }],
    ["edge proof bad charset", { [PRODUCTION_SECRET_FILES.edgeProof]: "!".repeat(50) }],
    ["resend key missing", { [PRODUCTION_SECRET_FILES.resendApiKey]: undefined }],
    ["resend key malformed", { [PRODUCTION_SECRET_FILES.resendApiKey]: "sk_live_" + "k".repeat(30) }],
    ["CA missing", { [PRODUCTION_SECRET_FILES.databaseCa]: undefined }],
    ["CA not a CA", { [PRODUCTION_SECRET_FILES.databaseCa]: pki("test-leaf-not-ca.pem") }],
    ["CA garbage", { [PRODUCTION_SECRET_FILES.databaseCa]: "not a certificate" }],
    ["CA with trailing private material", { [PRODUCTION_SECRET_FILES.databaseCa]: `${CA}-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n` }],
  ])("refuses %s", (_label, over) => {
    refusal(() => loadProductionConfig(ENV, files(over)));
  });

  it("refuses an expired CA bundle", () => {
    expect("issue" in validateCaBundle(CA, new Date("2045-01-01T00:00:00Z"))).toBe(true);
    expect(validateCaBundle(CA)).toHaveProperty("ca");
  });
});

describe("database TLS server identity (pinned IP SAN)", () => {
  const peer = (name: string): PeerCertificate => new X509Certificate(pki(name)).toLegacyObject();

  it("accepts the certificate whose IP SAN is the pinned address, whatever host string the driver passes", () => {
    expect(pinnedServerIdentity("10.20.0.2", peer("test-server.pem"))).toBeUndefined();
    expect(pinnedServerIdentity("ignored", peer("test-server.pem"))).toBeUndefined();
  });

  it("refuses a certificate for another address", () => {
    expect(pinnedServerIdentity("10.20.0.2", peer("test-wrong-ip.pem"))).toBeInstanceOf(Error);
  });
});

describe("shared-edge client-address contract", () => {
  const digest = loadProductionConfig(ENV, files()).edgeProofDigest;
  const h = (o: Record<string, string>) => new Headers(o);
  const proof = { [PRODUCTION_EDGE.proofHeader]: EDGE };

  it("uses the hop appended by Cloudflare only with a valid proof and cloudflared as the last hop", () => {
    expect(productionClientBucket(h({ ...proof, "x-forwarded-for": "203.0.113.5, 172.30.10.3" }), digest)).toBe("203.0.113.5");
    // Client-supplied entries to the left are ignored.
    expect(productionClientBucket(h({ ...proof, "x-forwarded-for": "1.2.3.4, 203.0.113.5, 172.30.10.3" }), digest)).toBe("203.0.113.5");
    // IPv6 is bucketed per /64.
    expect(productionClientBucket(h({ ...proof, "x-forwarded-for": "2001:db8:1:2:3:4:5:6, 172.30.10.3" }), digest)).toBe("2001:db8:1:2::");
  });

  it.each([
    ["no proof", { "x-forwarded-for": "203.0.113.5, 172.30.10.3" }],
    ["wrong proof", { [PRODUCTION_EDGE.proofHeader]: "edge_" + "x".repeat(40), "x-forwarded-for": "203.0.113.5, 172.30.10.3" }],
    ["no XFF", { ...proof }],
    ["single hop", { ...proof, "x-forwarded-for": "203.0.113.5" }],
    ["last hop not cloudflared (direct to Traefik)", { ...proof, "x-forwarded-for": "203.0.113.5, 198.51.100.7" }],
    ["sibling container spoof without proof", { "x-forwarded-for": "203.0.113.5, 172.30.10.3", "cf-connecting-ip": "203.0.113.9", "x-real-ip": "203.0.113.9" }],
    ["garbage client hop", { ...proof, "x-forwarded-for": "not-an-ip, 172.30.10.3" }],
    ["empty client hop", { ...proof, "x-forwarded-for": ", 172.30.10.3" }],
  ])("falls back to the shared untrusted bucket: %s", (_label, headers) => {
    expect(productionClientBucket(h(headers), digest)).toBe(UNTRUSTED_CLIENT_BUCKET);
  });

  it("never reads CF-Connecting-IP or X-Real-IP", () => {
    expect(productionClientBucket(h({ ...proof, "x-forwarded-for": "203.0.113.5, 172.30.10.3", "cf-connecting-ip": "198.51.100.1", "x-real-ip": "198.51.100.2" }), digest)).toBe("203.0.113.5");
  });

  it("compares the proof in constant time over digests and bounds its length", () => {
    expect(edgeProofMatches(EDGE, digest)).toBe(true);
    expect(edgeProofMatches(null, digest)).toBe(false);
    expect(edgeProofMatches("", digest)).toBe(false);
    expect(edgeProofMatches("x".repeat(600), digest)).toBe(false);
  });

  it("normalises client addresses", () => {
    expect(normaliseClientAddress("::ffff:203.0.113.5")).toBe("203.0.113.5");
    expect(normaliseClientAddress("2001:db8::1")).toBe("2001:db8:0:0::");
    expect(normaliseClientAddress("fe80::1%eth0")).toBeNull();
    expect(normaliseClientAddress("999.1.1.1")).toBeNull();
  });
});

describe("production mail composition (fake Resend client; nothing is sent)", () => {
  it("sends through the reviewed transport with the production sender, HTTPS links and no local notice", async () => {
    const c = loadProductionConfig(ENV, files());
    const sent: { from: string; to: readonly string[]; subject: string; html: string; text: string }[] = [];
    const client = {
      emails: {
        send: (payload: { from: string; to: readonly string[]; subject: string; html: string; text: string }) => {
          sent.push(payload);
          return Promise.resolve({ data: { id: "11111111-2222-4333-8444-555555555555" }, error: null, headers: {} });
        },
      },
    };
    const mailer = createProductionMailer({ mail: c.mail, client });
    await mailer.sendVerification("parent@exemple.test", "https://edu.tootiye.com/api/v1/auth/verify-email?token=abcdefghijklmnop");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.from).toBe("Teka Edu <notifications@notify.tootiye.com>");
    expect(sent[0]?.text).toContain("https://edu.tootiye.com/");
    expect(sent[0]?.text.toLowerCase()).not.toContain("mailpit");
  });

  it("refuses a link outside the production origin before anything is sent", async () => {
    const c = loadProductionConfig(ENV, files());
    const send = vi.fn();
    const mailer = createProductionMailer({ mail: c.mail, client: { emails: { send } } });
    await expect(mailer.sendVerification("parent@exemple.test", "http://localhost:3006/verification?token=abcdefghijklmnop")).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("committed test PKI", () => {
  it("holds public disposable test certificates only (no private key material)", () => {
    for (const name of ["test-ca.pem", "test-other-ca.pem", "test-server.pem", "test-wrong-ip.pem", "test-leaf-not-ca.pem"]) {
      const text = pki(name);
      expect(text).toMatch(/^-----BEGIN CERTIFICATE-----/);
      expect(text).not.toMatch(/PRIVATE KEY/);
    }
  });
});

describe("health helpers", () => {
  it("reports only a well-formed release commit", () => {
    expect(releaseSha({ TEKA_RELEASE_SHA: "b03dccc86924439c89d732ebf02c981cf2afc621" })).toBe("b03dccc86924439c89d732ebf02c981cf2afc621");
    expect(releaseSha({ TEKA_RELEASE_SHA: "latest" })).toBe("unknown");
    expect(releaseSha({})).toBe("unknown");
  });
});
