/**
 * Live MFA material in the integration suites (Phase 3B.3, note §10.1 applied to Vitest).
 * TOTP secrets, codes, recovery codes and challenge tokens exist only in test memory and
 * are REGISTERED here: appended to the private registry named by TEKA_SECRET_REGISTRY
 * (mode 0600, test-results/.private/, created and deleted by scripts/test/run-redacted.ts,
 * which pipes Vitest's output and redacts every registered value BEFORE printing, then
 * scans test-results/). Secrets are never the expected value of an assertion: tests compare
 * them as booleans (same(a, b), noRegisteredSecret(text)), so a failing assertion prints
 * `true`/`false`, never the value.
 *
 * B3-PRIVACY-ADAPTED-SPECS: every response of the shared harness (h.call, cookieJar and
 * the direct route helpers of older specs) goes through registerResponseSecrets BEFORE the
 * test sees it, so EVERY Set-Cookie value (session, MFA challenge, invitation...) and every
 * secret-bearing JSON field is registered before any assertion can print it, whatever the
 * spec. Parsing is deliberately loose: a malformed header is still registered.
 */
import { closeSync, openSync, writeSync } from "node:fs";
import { privateJsonValues, registryLine, stripAnsi } from "../../../scripts/e2e/redaction";

const registry = new Set<string>();
const privateRegistry = new Set<string>();

/** A private value is (re)written with the private kind even if it was first registered as a secret. */
function append(value: string, kind: "secret" | "private" = "secret"): void {
  if (kind === "private" ? privateRegistry.has(value) : registry.has(value)) return;
  registry.add(value);
  if (kind === "private") privateRegistry.add(value);
  const file = process.env.TEKA_SECRET_REGISTRY;
  if (file) {
    const fd = openSync(file, "a", 0o600);
    try {
      writeSync(fd, registryLine(value, kind));
    } finally {
      closeSync(fd);
    }
  }
}

export function registerSecret<T extends string>(value: T): T {
  if (typeof value !== "string" || value.length < 6) throw new Error("refusing to register a value shorter than 6 characters");
  append(value);
  return value;
}

/** Registers a value if it is long enough to be a credential (never throws). */
function registerLoose(value: string | undefined): void {
  if (typeof value === "string" && value.length >= 6) append(value);
}

/**
 * Registers every cookie value of Set-Cookie headers: raw, URL-decoded, and both halves of
 * a signed library value ("<token>.<signature>"; the token is the stored session token).
 * A header without "name=value" is registered whole.
 */
export function registerSetCookies(headers: readonly string[]): void {
  for (const header of headers) {
    const pair = header.split(";", 1)[0] ?? "";
    const eq = pair.indexOf("=");
    if (eq < 0) {
      registerLoose(header.trim());
      continue;
    }
    const raw = pair.slice(eq + 1).trim();
    registerLoose(raw);
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      /* keep raw */
    }
    registerLoose(decoded);
    const dot = decoded.indexOf(".");
    if (dot > 0) {
      registerLoose(decoded.slice(0, dot));
      registerLoose(decoded.slice(dot + 1));
    }
  }
}

/** JSON fields that carry one-time secrets or bearer tokens in any Teka or library response. */
const SECRET_FIELDS = new Set(["manualKey", "qrSvg", "recoveryCodes", "backupCodes", "totpURI", "secret", "token", "permitId"]);

/**
 * Phase 3C.2 (R10): private learning identifiers, child names and (3C.3) observation notes
 * are registered as PRIVATE values (scripts/e2e/redaction.ts privateJsonValues: the same
 * fields for this harness and the E2E guard), so a failed assertion never prints them
 * under either Vitest reporter, abbreviated included, whatever their characters
 * (C2-PRIVATE-UNICODE-TRUNCATION). They are fictional in every suite; registering them
 * keeps the same discipline as for real data. Values shorter than 6 characters are not
 * registered (they would redact ordinary words); learning fixtures therefore use longer
 * fictional names.
 */

/** Registers a private (fictional) value a test created itself (ids, names, notes). Never throws. */
export function registerPrivate(value: string | null | undefined): void {
  if (typeof value === "string" && value.length >= 6) append(value, "private");
}

function registerJsonSecrets(value: unknown, key: string | null): void {
  if (typeof value === "string") {
    if (key !== null && SECRET_FIELDS.has(key)) registerLoose(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) registerJsonSecrets(v, key);
    return;
  }
  if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) registerJsonSecrets(v, k);
}

/**
 * Registers the bearer values of a response BEFORE the caller can assert on it: all
 * Set-Cookie values, then (JSON bodies, read from a clone) the secret fields and the
 * private learning fields (private kind). Returns the
 * same, unconsumed response.
 */
export async function registerResponseSecrets(res: Response): Promise<Response> {
  registerSetCookies(res.headers.getSetCookie());
  if ((res.headers.get("content-type") ?? "").includes("json")) {
    try {
      const body = JSON.parse(await res.clone().text()) as unknown;
      registerJsonSecrets(body, null);
      for (const v of privateJsonValues(body)) registerPrivate(v);
    } catch {
      /* not JSON: nothing to register */
    }
  }
  return res;
}

/** Wraps a spec's direct route helpers so that each response is registered before use. */
export function registeredApi<T extends Record<string, (...args: never[]) => Promise<Response>>>(api: T): T {
  const out: Record<string, unknown> = {};
  for (const [name, fn] of Object.entries(api)) {
    out[name] = async (...args: never[]) => registerResponseSecrets(await fn(...args));
  }
  return out as T;
}

/**
 * Phase 3D.1: a mail RECIPIENT (fictional address) is personal data, registered as PRIVATE
 * before any recording mailer, capture transport or test can store or assert on it. Shared by
 * the recording mailer of the harness and the mail suites' capture transports.
 */
export function registerMailRecipient(address: string | null | undefined): void {
  registerPrivate(address);
}

/** Registers an e-mailed link: the URL, its path+query, query values and fragment. */
export function registerLink(url: string | undefined): void {
  if (!url) return;
  registerLoose(url);
  try {
    const u = new URL(url);
    registerLoose(u.pathname + u.search);
    for (const v of u.searchParams.values()) registerLoose(v);
    for (const seg of u.pathname.split("/")) registerLoose(seg.length >= 16 ? seg : undefined);
    registerLoose(u.hash.slice(1));
    for (const v of new URLSearchParams(u.hash.slice(1)).values()) registerLoose(v);
  } catch {
    /* not a URL: registered whole */
  }
}

export function same(a: string, b: string): boolean {
  return a === b;
}

export function noRegisteredSecret(text: string): boolean {
  const plain = stripAnsi(text);
  for (const v of registry) if (plain.includes(v)) return false;
  return true;
}
