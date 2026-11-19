/**
 * Production runtime configuration (TEKA_ENV=production), OVHcloud topology. A SEPARATE validator: the local guards
 * (local-guards.ts) are unchanged and still govern local / test / ci. Nothing here relaxes them.
 *
 * Fail-closed rules (every refusal names a variable or rule only, never a value):
 * - the public origin is exactly https://edu.tootiye.com;
 * - secrets come ONLY from files under /run/secrets (Compose `secrets:`), never from the environment, so they are not
 *   visible in `docker inspect`; a secret variable present in the environment is itself a refusal;
 * - the database destination is PINNED in this reviewed source (private WireGuard address, port, database, runtime
 *   role). The DSN file is parsed strictly and must match the pin exactly; no query string, fragment, whitespace or
 *   percent-encoded path. The pool receives an explicit config object, never a connection string, so `sslmode`,
 *   `host=` or other DSN parameters cannot override anything;
 * - TLS to PostgreSQL verifies the server's identity against the explicitly provisioned Teka CA only (no system roots,
 *   no `rejectUnauthorized: false`), with the certificate's IP SAN checked against the pinned address, TLS 1.3 minimum;
 * - libpq-style PG* variables and Node TLS / proxy overrides are refused (pg reads PGOPTIONS, PGSSLMODE... from the
 *   environment for fields it is not given; Node honours NODE_TLS_REJECT_UNAUTHORIZED / NODE_EXTRA_CA_CERTS);
 * - mail is the reviewed Resend path only (validateProductionMailConfig); Mailpit / SMTP settings are refused;
 * - every local / test / fixture editorial mode, local canonical confirmation and test switch is refused; the ONLY
 *   accepted editorial setting is the exact production pair (productionEditorialIssues, migration 0023), default off.
 */
import { X509Certificate, createHash, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { checkServerIdentity, type PeerCertificate } from "node:tls";
import { validateProductionMailConfig, PRODUCTION_APP_ORIGIN, PRODUCTION_MAIL_FROM, type ProductionMailConfig } from "../mail/config";

export { PRODUCTION_APP_ORIGIN };

/** The pinned private database endpoint (handoff 2026-11-18: DB VPS wg0 10.20.0.2, PostgreSQL 17 on 5432). */
export const PRODUCTION_DATABASE = Object.freeze({
  host: "10.20.0.2",
  port: 5432,
  database: "teka_production",
  runtimeRole: "teka_app",
  migratorRole: "teka_migrator",
});

/**
 * Shared-edge contract (Cloudflare Tunnel -> cloudflared -> Traefik -> app). Traefik trusts X-Forwarded-For only from
 * cloudflared (forwardedHeaders.trustedIPs) and appends its direct peer, so a request that really came through the
 * tunnel has cloudflared's address as the LAST X-Forwarded-For entry. The Teka-only Traefik route also adds a secret
 * edge-proof header, which other containers on the shared `edge` network cannot know. Both (plus a public client hop)
 * are required: otherwise the production request is REFUSED before any session, database or mail activity
 * (productionIngress, src/server/http/ingress.ts, src/proxy.ts and the authentication handler).
 */
export const PRODUCTION_EDGE = Object.freeze({
  cloudflaredAddress: "172.30.10.3",
  proofHeader: "x-teka-edge-proof",
});

/** HSTS for the exact production host only: no includeSubDomains, no preload (both would need an owner decision). */
export const PRODUCTION_HSTS = "max-age=31536000";

/** Fixed secret file names (Compose mounts them read-only under /run/secrets). */
export const PRODUCTION_SECRET_FILES = Object.freeze({
  authSecret: "teka_auth_secret",
  databaseUrl: "teka_database_url",
  databaseCa: "teka_db_ca.pem",
  resendApiKey: "teka_resend_api_key",
  edgeProof: "teka_edge_proof",
});
export const SECRETS_DIR = "/run/secrets";

/** Variables that must NOT be present in production (secrets belong in files; local / test switches are refused). */
const REFUSED_VARIABLES = [
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_SECRETS",
  "BETTER_AUTH_URL",
  "DATABASE_URL",
  "DATABASE_MIGRATOR_URL",
  "DATABASE_ADMIN_URL",
  "POSTGRES_PASSWORD",
  "TEKA_DB_APP_PASSWORD",
  "TEKA_DB_MIGRATOR_PASSWORD",
  "RESEND_API_KEY",
  "RESEND_WEBHOOK_SECRET",
  "RESEND_BASE_URL",
  "RESEND_USER_AGENT",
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
  "SSL_CERT_DIR",
] as const;
const REFUSED_PREFIXES = ["PG", "TEKA_TEST_", "TEKA_E2E_", "PLAYWRIGHT_", "VITEST"] as const;
const PROXY_VARIABLE = /^(https?|all|no)_proxy$/i;

export class ProductionConfigError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(`Invalid production configuration: ${issues.join("; ")}`);
    this.name = "ProductionConfigError";
  }
}

export type ProductionTls = {
  readonly ca: string;
  readonly rejectUnauthorized: true;
  readonly minVersion: "TLSv1.3";
  readonly checkServerIdentity: (host: string, cert: PeerCertificate) => Error | undefined;
};

/** Explicit pg config (never a connection string). The password is a non-enumerable property. */
export type ProductionPgConfig = {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  readonly password: string;
  readonly ssl: ProductionTls;
};

export type ProductionConfig = {
  readonly appOrigin: string;
  readonly authSecret: string;
  readonly mailFrom: string;
  readonly mail: ProductionMailConfig;
  readonly database: ProductionPgConfig;
  readonly edgeProofDigest: Buffer;
};

export type SecretReader = (fileName: string) => string | undefined;

/** Reads /run/secrets/<name>; undefined when absent or unreadable (the caller reports the variable name only). */
export const readSecretFile: SecretReader = (fileName) => {
  if (!/^[a-z0-9_.]+$/.test(fileName)) return undefined;
  try {
    return readFileSync(`${SECRETS_DIR}/${fileName}`, "utf8");
  } catch {
    return undefined;
  }
};

/** A secret file holds one token: a single trailing newline is tolerated, any other whitespace is refused. */
function oneToken(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const v = raw.endsWith("\r\n") ? raw.slice(0, -2) : raw.endsWith("\n") ? raw.slice(0, -1) : raw;
  if (v === "" || /\s/.test(v) || Array.from(v).some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) return undefined;
  return v;
}

/**
 * The production editorial switch (migration 0023): BOTH variables absent (disabled, the default), or EXACTLY
 * TEKA_EDITORIAL_FEATURE=canonical_production with TEKA_EDITORIAL_CANONICAL_CONFIRM=production-canonical-teka_production.
 * Anything else (a local / test / fixture mode, "off", an empty value, a lone or different confirmation) is refused.
 * Values are never echoed. The SQL class of the database still decides every request (src/server/editorial).
 */
export const PRODUCTION_EDITORIAL = Object.freeze({
  feature: "canonical_production",
  confirmation: `production-canonical-${PRODUCTION_DATABASE.database}`,
});

export function productionEditorialIssues(env: Readonly<Record<string, string | undefined>>): string[] {
  const f = env.TEKA_EDITORIAL_FEATURE;
  const c = env.TEKA_EDITORIAL_CANONICAL_CONFIRM;
  if (f === undefined && c === undefined) return [];
  if (f === PRODUCTION_EDITORIAL.feature && c === PRODUCTION_EDITORIAL.confirmation) return [];
  return ["TEKA_EDITORIAL_FEATURE / TEKA_EDITORIAL_CANONICAL_CONFIRM must both be absent or be exactly the production editorial pair"];
}

/**
 * `allowProductionEditorial`: the Web runtime only (loadProductionConfig), which validates the two editorial variables
 * with productionEditorialIssues instead. Every other production caller (the migrator / operator path) refuses them.
 */
export function refusedEnvironmentIssues(env: Readonly<Record<string, string | undefined>>, opts: { allowProductionEditorial?: boolean } = {}): string[] {
  const issues: string[] = [];
  for (const name of REFUSED_VARIABLES) {
    if (opts.allowProductionEditorial && (name === "TEKA_EDITORIAL_FEATURE" || name === "TEKA_EDITORIAL_CANONICAL_CONFIRM")) continue;
    if (env[name] !== undefined) issues.push(`${name} must not be set in production`);
  }
  for (const name of Object.keys(env)) {
    if (env[name] === undefined) continue;
    if (REFUSED_PREFIXES.some((p) => name.startsWith(p))) issues.push(`${name} must not be set in production`);
    else if (PROXY_VARIABLE.test(name)) issues.push(`${name} must not be set in production`);
  }
  return issues;
}

/**
 * Strict parse of the runtime (or migrator) DSN against the pin. Returns the password only; every other field is
 * taken from PRODUCTION_DATABASE, never from the string.
 */
export function parsePinnedDatabaseUrl(value: string | undefined, role: string, what: string): { password: string } | { issue: string } {
  if (value === undefined) return { issue: `${what} is missing` };
  if (Array.from(value).some((c) => c.charCodeAt(0) <= 0x20 || c.charCodeAt(0) === 0x7f)) return { issue: `${what} contains whitespace or control characters` };
  if (value.includes("?") || value.includes("#")) return { issue: `${what} must not carry query parameters or a fragment` };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { issue: `${what} is not a valid URL` };
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return { issue: `${what} must use the postgres protocol` };
  // Only the exact pinned literal: no host name, no alternative IPv4 spelling (URL would normalise 0x0a.20.0.2).
  const at = value.lastIndexOf("@");
  if (at < 0) return { issue: `${what} must name the role and password` };
  const authorityHost = value.slice(at + 1).split(/[:/]/)[0];
  if (url.hostname !== PRODUCTION_DATABASE.host || authorityHost !== PRODUCTION_DATABASE.host) return { issue: `${what} host is not the pinned private database address` };
  if (url.port !== String(PRODUCTION_DATABASE.port)) return { issue: `${what} must name the pinned port explicitly` };
  if (url.pathname !== `/${PRODUCTION_DATABASE.database}`) return { issue: `${what} database is not the dedicated production database` };
  if (url.username !== role) return { issue: `${what} role is not ${role}` };
  let password: string;
  try {
    password = decodeURIComponent(url.password);
  } catch {
    return { issue: `${what} password encoding is invalid` };
  }
  if (password.length < 24) return { issue: `${what} password is missing or too short` };
  return { password };
}

/** The Teka CA bundle: one or more PEM certificates, at least one a currently valid CA. Nothing else is trusted. */
export function validateCaBundle(pem: string | undefined, now: Date = new Date()): { ca: string } | { issue: string } {
  if (pem === undefined || pem.trim() === "") return { issue: `${PRODUCTION_SECRET_FILES.databaseCa} is missing` };
  const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
  const rest = pem.replace(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g, "").trim();
  if (blocks.length === 0 || rest !== "") return { issue: `${PRODUCTION_SECRET_FILES.databaseCa} must contain PEM certificates only` };
  let validCa = 0;
  for (const b of blocks) {
    let cert: X509Certificate;
    try {
      cert = new X509Certificate(b);
    } catch {
      return { issue: `${PRODUCTION_SECRET_FILES.databaseCa} contains an unreadable certificate` };
    }
    if (cert.ca && new Date(cert.validFrom) <= now && now < new Date(cert.validTo)) validCa++;
  }
  if (validCa === 0) return { issue: `${PRODUCTION_SECRET_FILES.databaseCa} has no currently valid CA certificate` };
  return { ca: blocks.join("\n") + "\n" };
}

/** Server identity is checked against the PINNED address (IP SAN), whatever host string the driver passes. */
export function pinnedServerIdentity(_host: string, cert: PeerCertificate): Error | undefined {
  return checkServerIdentity(PRODUCTION_DATABASE.host, cert);
}

export function productionTls(ca: string): ProductionTls {
  return Object.freeze({ ca, rejectUnauthorized: true as const, minVersion: "TLSv1.3" as const, checkServerIdentity: pinnedServerIdentity });
}

export function pinnedPgConfig(role: string, password: string, ca: string): ProductionPgConfig {
  const cfg = { host: PRODUCTION_DATABASE.host, port: PRODUCTION_DATABASE.port, database: PRODUCTION_DATABASE.database, user: role, ssl: productionTls(ca) } as ProductionPgConfig;
  Object.defineProperty(cfg, "password", { value: password, enumerable: false });
  return Object.freeze(cfg);
}

const digest = (v: string) => createHash("sha256").update(v, "utf8").digest();

/** Full production validation. Throws ProductionConfigError (names only). */
export function loadProductionConfig(env: Readonly<Record<string, string | undefined>>, readSecret: SecretReader = readSecretFile, now: Date = new Date()): ProductionConfig {
  const issues: string[] = [];
  if (env.TEKA_ENV !== "production") issues.push("TEKA_ENV must be production");
  if (env.APP_ORIGIN !== PRODUCTION_APP_ORIGIN) issues.push(`APP_ORIGIN must be exactly ${PRODUCTION_APP_ORIGIN}`);
  if (env.MAIL_PROVIDER !== "resend") issues.push("MAIL_PROVIDER must be resend");
  if (env.MAIL_FROM !== PRODUCTION_MAIL_FROM) issues.push(`MAIL_FROM must be exactly ${PRODUCTION_MAIL_FROM}`);
  if (env.NODE_ENV !== "production") issues.push("NODE_ENV must be production");
  issues.push(...refusedEnvironmentIssues(env, { allowProductionEditorial: true }));
  issues.push(...productionEditorialIssues(env));

  const authSecret = oneToken(readSecret(PRODUCTION_SECRET_FILES.authSecret));
  if (!authSecret) issues.push(`${PRODUCTION_SECRET_FILES.authSecret} is missing or malformed`);
  else if (authSecret.length < 44) issues.push(`${PRODUCTION_SECRET_FILES.authSecret} must hold at least 32 random bytes (44 base64 characters)`);

  const edgeProof = oneToken(readSecret(PRODUCTION_SECRET_FILES.edgeProof));
  if (!edgeProof || edgeProof.length < 43 || !/^[A-Za-z0-9_-]+$/.test(edgeProof)) issues.push(`${PRODUCTION_SECRET_FILES.edgeProof} is missing or malformed (at least 43 URL-safe characters)`);

  const dsn = parsePinnedDatabaseUrl(oneToken(readSecret(PRODUCTION_SECRET_FILES.databaseUrl)), PRODUCTION_DATABASE.runtimeRole, PRODUCTION_SECRET_FILES.databaseUrl);
  if ("issue" in dsn) issues.push(dsn.issue);
  const ca = validateCaBundle(readSecret(PRODUCTION_SECRET_FILES.databaseCa), now);
  if ("issue" in ca) issues.push(ca.issue);

  const key = oneToken(readSecret(PRODUCTION_SECRET_FILES.resendApiKey));
  const mail = validateProductionMailConfig({ TEKA_ENV: env.TEKA_ENV, MAIL_PROVIDER: env.MAIL_PROVIDER, MAIL_FROM: env.MAIL_FROM, APP_ORIGIN: env.APP_ORIGIN, RESEND_API_KEY: key });
  if (!mail.ok) for (const i of mail.issues) if (!issues.includes(i)) issues.push(i.replace("RESEND_API_KEY", PRODUCTION_SECRET_FILES.resendApiKey));

  if (issues.length || !authSecret || !edgeProof || "issue" in dsn || "issue" in ca || !mail.ok) throw new ProductionConfigError(issues);
  const config = {
    appOrigin: PRODUCTION_APP_ORIGIN,
    mailFrom: PRODUCTION_MAIL_FROM,
    mail: mail.config,
    database: pinnedPgConfig(PRODUCTION_DATABASE.runtimeRole, dsn.password, ca.ca),
    edgeProofDigest: digest(edgeProof),
  } as ProductionConfig;
  // Never enumerable: serialising or spreading the configuration cannot reveal the secret.
  Object.defineProperty(config, "authSecret", { value: authSecret, enumerable: false });
  return Object.freeze(config);
}

/** Constant-time edge-proof check (digests of equal length). */
export function edgeProofMatches(presented: string | null, expectedDigest: Buffer): boolean {
  if (presented === null || presented.length === 0 || presented.length > 512) return false;
  return timingSafeEqual(digest(presented), expectedDigest);
}

/** Sentinel bucket for requests whose client address cannot be established through the edge contract. */
export const UNTRUSTED_CLIENT_BUCKET = "0.0.0.0";

/** IPv6 clients are bucketed per /64 (one subscriber prefix), IPv4 per address; IPv4-mapped IPv6 becomes IPv4. */
export function normaliseClientAddress(raw: string): string | null {
  const v = raw.trim();
  if (v.includes("%")) return null; // zone-scoped addresses never come from the public edge
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(v);
  if (mapped?.[1] && isIP(mapped[1]) === 4) return mapped[1];
  const kind = isIP(v);
  if (kind === 4) return v;
  if (kind !== 6) return null;
  const [head = "", tail = ""] = v.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  if (right.some((p) => p.includes("."))) return null; // embedded IPv4 forms other than ::ffff: are not expected from the edge
  const gap = 8 - left.length - right.length;
  if (gap < 0) return null;
  const full: string[] = v.includes("::") ? [...left, ...Array.from({ length: gap }, () => "0"), ...right] : left;
  if (full.length !== 8) return null;
  return `${full.slice(0, 4).map((p: string) => p.replace(/^0+(?=.)/, "")).join(":")}::`;
}

/**
 * A client hop appended by Cloudflare's edge is a PUBLIC address. Loopback, unspecified, RFC 1918, CGNAT, link-local,
 * IPv6 unique-local and link-local entries can only come from internal traffic (another container on the shared
 * networks, a mis-routed hop): they are never upgraded to a trusted client (QA #7). Input: normaliseClientAddress output.
 */
export function isPublicClientAddress(normalised: string): boolean {
  if (isIP(normalised) === 4) {
    const [a = 0, b = 0] = normalised.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a >= 224) return false; // multicast / reserved / broadcast
    return true;
  }
  const first = Number.parseInt(normalised.split(":")[0] || "0", 16);
  if (normalised === "0:0:0:0::") return false; // ::/64 holds :: and ::1
  if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link local
  if ((first & 0xff00) === 0xff00) return false; // multicast
  return true;
}

/** Why a production request is not accepted as coming through the Teka edge (logged as the reason word only). */
export type IngressRefusalReason = "proof_missing" | "proof_invalid" | "chain_missing" | "chain_untrusted" | "client_invalid";
export type IngressDecision = { readonly trusted: true; readonly bucket: string } | { readonly trusted: false; readonly reason: IngressRefusalReason };

/**
 * The production ingress decision: the edge proof must match AND the last X-Forwarded-For hop must be cloudflared; the
 * entry immediately before it (appended by Cloudflare's edge) is the client and must be a public address. Anything
 * else (missing / malformed proof, missing / spoofed / internal chain) is UNTRUSTED. CF-Connecting-IP / X-Real-IP are
 * never read. Production callers REFUSE untrusted requests before any session, database, rate-limit or mail activity
 * (src/server/http/ingress.ts); nothing here ever echoes a header value.
 */
export function productionIngress(headers: Headers, edgeProofDigest: Buffer): IngressDecision {
  const proof = headers.get(PRODUCTION_EDGE.proofHeader);
  if (proof === null || proof === "") return { trusted: false, reason: "proof_missing" };
  if (!edgeProofMatches(proof, edgeProofDigest)) return { trusted: false, reason: "proof_invalid" };
  const xff = headers.get("x-forwarded-for");
  if (!xff) return { trusted: false, reason: "chain_missing" };
  if (xff.length > 2048) return { trusted: false, reason: "chain_untrusted" };
  const hops = xff.split(",").map((h) => h.trim());
  if (hops.length < 2 || hops[hops.length - 1] !== PRODUCTION_EDGE.cloudflaredAddress) return { trusted: false, reason: "chain_untrusted" };
  const client = normaliseClientAddress(hops[hops.length - 2] ?? "");
  if (client === null || !isPublicClientAddress(client)) return { trusted: false, reason: "client_invalid" };
  return { trusted: true, bucket: client };
}

/**
 * The client bucket of a request in production (rate limiting only): the trusted client of productionIngress, else the
 * shared UNTRUSTED sentinel. Kept as the bucket contract; production routes no longer forward untrusted requests at all.
 */
export function productionClientBucket(headers: Headers, edgeProofDigest: Buffer): string {
  const d = productionIngress(headers, edgeProofDigest);
  return d.trusted ? d.bucket : UNTRUSTED_CLIENT_BUCKET;
}
