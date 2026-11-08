/**
 * Live MFA material in the browser (Phase 3B.3, B3-E2E-EARLY-SECRET-ASSERTION): every
 * secret-bearing answer is REGISTERED BEFORE the browser receives it, so no later DOM,
 * assertion, call log or action failure can expose an unknown value.
 *
 * - `test` (exported here) replaces the built-in `context` fixture with a GUARDED one: a
 *   single context route handles every /api/ request. It registers the request's Cookie
 *   values, fetches the real answer, registers every Set-Cookie value and every one-time
 *   value of the body with the display variants the page derives from it (raw, grouped and
 *   decoded manual key, the QR data URI, its encoded form and aligned 6-character pieces of
 *   it, recovery codes), and only THEN fulfils the browser request. Contexts opened by a
 *   test use `guardedContext(browser)`. The live helpers refuse an unguarded context.
 * - `liveTest(title, body)` runs the whole test body inside one redacting `secretStep`, so
 *   any failure (an early visibility assertion included) is redacted before Playwright
 *   records it; the step keeps the assertion location (box: false).
 * - Lost / held / late answers (`guardOf(context).plan`) go through the SAME handler: the
 *   real answer is registered before anything reaches the browser, whatever the mode.
 * - `http()` (isolated request context) registers its Cookie argument BEFORE sending and
 *   every Set-Cookie and one-time value of the answer before returning.
 * Import "./secrets" FIRST in every spec (worker output wrapper).
 */
import { registerPrivate, registerSecret, secretStep } from "./secrets";
import { privateJsonValues } from "../../../scripts/e2e/redaction";
import { a2Variants, RECOVERY_A2_VALUE, recoveryShapedText, recoveryShapedValues } from "./recovery-shapes";
import {
  test as base,
  request as playwrightRequest,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
  type Route,
  type TestInfo,
} from "@playwright/test";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";

/** Registers when long enough (shorter values cannot be registered and are not bearer material). */
function loose(v: string | undefined | null): void {
  if (typeof v === "string" && v.length >= 6) registerSecret(v);
}

/** A cookie value: raw, URL-decoded and both halves of a signed value. */
export function registerCookieValue(value: string): void {
  loose(value);
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    /* keep raw */
  }
  loose(decoded);
  const dot = decoded.indexOf(".");
  if (dot > 0) {
    loose(decoded.slice(0, dot));
    loose(decoded.slice(dot + 1));
  }
}

/** Every value of a Cookie request header ("a=b; c=d"). */
export function registerCookieHeader(header: string | undefined): void {
  if (!header) return;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    registerCookieValue(eq >= 0 ? part.slice(eq + 1).trim() : part.trim());
  }
}

/** Every Set-Cookie value (one header per line, as Playwright joins them). */
export function registerSetCookie(header: string | undefined): void {
  if (!header) return;
  for (const line of header.split("\n")) {
    const pair = line.split(";", 1)[0] ?? "";
    const eq = pair.indexOf("=");
    if (eq >= 0) registerCookieValue(pair.slice(eq + 1).trim());
  }
}

/** The page's grouping of the manual key (src/components/mfa/MfaFlow.tsx `grouped`). */
function grouped(key: string): string {
  return key.replace(/=+$/, "").replace(/(.{4})(?=.)/g, "$1 ");
}

/** RFC 4648 base32 back to the library secret string. */
export function base32ToSecret(shown: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of shown.replace(/\s+/g, "").replace(/=+$/, "").toUpperCase()) {
    const i = alphabet.indexOf(ch);
    if (i < 0) throw new Error("not base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out).toString("utf8");
}

const QR_PREFIX = "data:image/svg+xml;charset=utf-8,";
const PIECE = 6;

/** The manual key and every form the page or a test can show of it. */
export function registerManualKey(key: string): void {
  loose(key);
  loose(key.trim());
  loose(key.replace(/=+$/, ""));
  loose(grouped(key));
  loose(grouped(key).toLowerCase());
  loose(key.toLowerCase());
  try {
    loose(base32ToSecret(key));
  } catch {
    /* not base32: the raw forms are registered */
  }
}

/**
 * The QR SVG and its data URI (the `src` the page renders), raw and encoded, plus aligned
 * 6-character pieces of the URI so that a TRUNCATED preview (Playwright call logs shorten
 * attribute values) is redacted too, except the fixed URI prefix.
 */
export function registerQrSvg(svg: string): void {
  loose(svg);
  const encoded = encodeURIComponent(svg);
  const uri = `${QR_PREFIX}${encoded}`;
  loose(encoded);
  loose(uri);
  const pieces = new Set<string>();
  for (let i = QR_PREFIX.length + PIECE; i + PIECE <= uri.length; i += PIECE) pieces.add(uri.slice(i, i + PIECE));
  for (let i = 0; i + PIECE <= encoded.length; i += PIECE) pieces.add(encoded.slice(i, i + PIECE));
  for (const p of pieces) loose(p);
}

const BASE32_RUN = /\b[A-Z2-7]{16,128}=*/g;
const BASE32_VALUE = /^[A-Z2-7]{16,128}=*$/;
const SVG = /<svg[\s>][\s\S]*?<\/svg>/;

/**
 * Every one-time value of an answer body.
 * - A well-formed JSON body is walked: values under the known one-time keys are registered
 *   with their display variants; in addition, in ANY string value (whatever its key), a
 *   value ENTIRELY shaped like a recovery code, a code-shaped piece containing a digit, a
 *   base32 run and an SVG are registered, so a value under an unexpected key is still
 *   covered. Ordinary hyphenated words of a sentence (« entre-temps » has the 5-5 shape)
 *   are not registered.
 *   Private learning fields (ids, child names, notes) are registered as private values
 *   (privateJsonValues, shared with the integration harness).
 * - Any other body (truncated, malformed, not JSON) is scanned by shape over its whole
 *   text, since no structure can be trusted there.
 */
export function registerSecretBody(text: string): void {
  if (!text) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* not JSON: scanned by shape below */
  }
  if (parsed !== undefined) {
    const visit = (v: unknown, key: string | null) => {
      if (typeof v === "string") {
        if (key === "manualKey") registerManualKey(v);
        else if (key === "qrSvg") registerQrSvg(v);
        else if (key === "recoveryCodes" || key === "token" || key === "otpauth" || key === "uri") loose(v);
        // A2 (Phase 4 Stage 4.0): every exact form of a listed code (hyphenless, upper-case).
        if (key === "recoveryCodes" && RECOVERY_A2_VALUE.test(v.trim())) for (const x of a2Variants(v.trim())) loose(x);
        // Whole code-shaped values (legacy or A2) and, inside a longer string, code-shaped
        // pieces WITH a digit (ordinary hyphenated words have none); base32 runs of 16+
        // capitals are never ordinary text.
        for (const x of recoveryShapedValues(v)) loose(x);
        if (BASE32_VALUE.test(v.trim())) registerManualKey(v.trim());
        for (const m of v.match(BASE32_RUN) ?? []) registerManualKey(m);
        const svg = SVG.exec(v);
        if (svg) registerQrSvg(svg[0]);
      } else if (Array.isArray(v)) v.forEach((x) => visit(x, key));
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) visit(x, k);
    };
    visit(parsed, null);
    // Phase 3C.2 (R10): private learning ids, child names and notes, private kind.
    for (const p of privateJsonValues(parsed)) registerPrivate(p);
    return;
  }
  for (const m of recoveryShapedText(text)) loose(m);
  for (const m of text.match(BASE32_RUN) ?? []) registerManualKey(m);
  const svg = SVG.exec(text.replace(/\\"/g, '"').replace(/\\n/g, "\n"));
  if (svg) registerQrSvg(svg[0]);
}

const UUID_PIECE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * Phase 3C.4: private learning values a REQUEST carries (registered before it is sent): ids in
 * the API path (/children/{cid}/..., /sessions/{sid}/...) and query (cursor, ids), raw and
 * decoded, and the private fields of a JSON body (a typed observation note, a correction
 * target, a session id) through the shared privateJsonValues.
 */
export function registerRequestPrivate(url: string, postData: string | null | undefined): void {
  let u: URL | null = null;
  try {
    u = new URL(url, BASE);
  } catch {
    /* not a URL */
  }
  if (u) {
    for (const m of u.pathname.match(UUID_PIECE) ?? []) registerPrivate(m.toLowerCase());
    for (const [k, v] of u.searchParams) {
      if (k === "cursor") {
        registerPrivate(v);
        registerPrivate(encodeURIComponent(v));
      }
      for (const m of v.match(UUID_PIECE) ?? []) registerPrivate(m.toLowerCase());
    }
  }
  if (postData) {
    try {
      for (const p of privateJsonValues(JSON.parse(postData))) registerPrivate(p);
    } catch {
      /* not JSON */
    }
  }
}

/** Registers the request side of a browser request (Cookie, private URL and body values) before it is sent anywhere. */
async function registerRequest(route: Route): Promise<{ headers: Record<string, string> }> {
  const req = route.request();
  const headers = await req.allHeaders();
  registerCookieHeader(headers.cookie);
  registerRequestPrivate(req.url(), req.postData());
  return { headers };
}

/** One HTTP request from an ISOLATED request context (its own cookie jar). */
async function isolatedFetch(
  method: string,
  url: string,
  headers: Record<string, string>,
  body: string | undefined,
): Promise<{ status: number; text: string; setCookie: string[]; contentType: string }> {
  registerCookieHeader(headers.cookie ?? headers.Cookie);
  const api = await playwrightRequest.newContext({ baseURL: BASE });
  try {
    const res = await api.fetch(url, { method, headers, data: body, maxRedirects: 0 });
    const setCookie = res
      .headersArray()
      .filter((h) => h.name.toLowerCase() === "set-cookie")
      .map((h) => h.value);
    for (const c of setCookie) registerSetCookie(c);
    const text = await res.text().catch(() => "");
    registerSecretBody(text);
    return { status: res.status(), text, setCookie, contentType: res.headers()["content-type"] ?? "" };
  } finally {
    await api.dispose();
  }
}

/**
 * How the NEXT browser request matching a plan is handled:
 * - "after-abort" / "after-garble": delivered to the real server from an isolated context
 *   (it really commits), registered, then the browser gets a reset connection or a 200 with
 *   a truncated body WITHOUT the server's Set-Cookie;
 * - "before": aborted before reaching the server;
 * - "held": sent to the real server in the background (the test holds a database lock so
 *   it waits there), and once `whenPending` resolves the browser gets a reset connection
 *   while the server request is STILL pending (lost answer before commit);
 * - "late": the real answer is fetched for the browser context and registered, then kept
 *   until `release()`; delivered afterwards (a response arriving after pagehide/pageshow).
 * - "after-replace" (Phase 3C.4 learning faults): delivered to the real server from an
 *   isolated context (it really commits) and its real answer registered, then the browser
 *   gets the plan's `reply` INSTEAD (a 2xx with `{}`, a wrong shape, a 204 without body, an
 *   unreadable problem…), without the server's Set-Cookie. The reply is test-authored and
 *   carries no private value.
 * - "after-transform" (Phase 3C.4 read faults): the REAL read is done by the server from an
 *   isolated context and its real body registered FIRST; the browser then gets the plan's
 *   `transform` of that real body (e.g. one row with an impossible instant). Every private
 *   value the transformed body still carries was registered with the real one.
 * `delivered` (Phase 3C.4 fix 04, C4-E2E-READ-FAULT-ISOLATION) resolves true once the plan's
 * outcome really reached the browser request (fulfilled or reset), false when it could not
 * (e.g. the request was cancelled by a navigation): a test proves its fault reached the read
 * of the document it asserts on. A plan only ever applies to its own context's requests.
 */
export type PlanMode = "after-abort" | "after-garble" | "before" | "held" | "late" | "after-replace" | "after-transform";
export type Plan = { server: Promise<number | null>; fetched: Promise<void>; delivered: Promise<boolean>; release: () => void };
export type Reply = { status: number; body: string | null };

type PendingPlan = {
  match: (url: URL) => boolean;
  mode: PlanMode;
  whenPending?: () => Promise<void>;
  reply?: Reply;
  transform?: (realBody: string) => string;
  method?: string;
  resolveServer: (s: number | null) => void;
  resolveFetched: () => void;
  resolveDelivered: (ok: boolean) => void;
  released: Promise<void>;
};

export class Guard {
  private plans: PendingPlan[] = [];
  private failures = 0;

  /** `method` restricts the plan to one HTTP method (a learning POST, not the GETs of the same path). */
  plan(path: string | RegExp, mode: PlanMode, opts: { whenPending?: () => Promise<void>; reply?: Reply; transform?: (realBody: string) => string; method?: string } = {}): Plan {
    if (mode === "after-replace" && !opts.reply) throw new Error("after-replace needs a reply");
    if (mode === "after-transform" && !opts.transform) throw new Error("after-transform needs a transform");
    let resolveServer: (s: number | null) => void = () => {};
    let resolveFetched: () => void = () => {};
    let resolveDelivered: (ok: boolean) => void = () => {};
    let release: () => void = () => {};
    const server = new Promise<number | null>((r) => (resolveServer = r));
    const fetched = new Promise<void>((r) => (resolveFetched = r));
    const delivered = new Promise<boolean>((r) => (resolveDelivered = r));
    const released = new Promise<void>((r) => (release = r));
    const match = (u: URL) => (typeof path === "string" ? u.pathname === path : path.test(u.pathname));
    this.plans.push({ match, mode, whenPending: opts.whenPending, reply: opts.reply, transform: opts.transform, method: opts.method, resolveServer, resolveFetched, resolveDelivered, released });
    return { server, fetched, delivered, release };
  }

  /** Handler failures (always redacted, never rethrown into the browser). */
  get handlerFailures(): number {
    return this.failures;
  }

  async handle(route: Route): Promise<void> {
    let plan: PendingPlan | undefined;
    try {
      const { headers } = await registerRequest(route);
      const req = route.request();
      const url = new URL(req.url());
      const i = this.plans.findIndex((p) => p.match(url) && (!p.method || p.method === req.method()));
      plan = i >= 0 ? this.plans.splice(i, 1)[0] : undefined;
      if (!plan) return await this.deliver(route);
      if (plan.mode === "before") {
        plan.resolveServer(null);
        plan.resolveFetched();
        await route.abort("connectionreset");
        plan.resolveDelivered(true);
        return;
      }
      const forward = Object.fromEntries(Object.entries(headers).filter(([k]) => !["host", "content-length", "connection"].includes(k.toLowerCase())));
      if (plan.mode === "late") {
        const res = await route.fetch({ maxRedirects: 0 });
        registerResponse(res.headersArray(), await res.text());
        plan.resolveServer(res.status());
        plan.resolveFetched();
        await plan.released;
        // The page may be gone by now (navigation): nothing to deliver then.
        const ok = await route.fulfill({ response: res }).then(
          () => true,
          () => false,
        );
        plan.resolveDelivered(ok);
        return;
      }
      if (plan.mode === "held") {
        const held = plan;
        const answer = isolatedFetch(req.method(), req.url(), forward, req.postData() ?? undefined).then(
          (r) => r.status,
          () => null,
        );
        void answer.then((s) => held.resolveServer(s));
        await (plan.whenPending?.() ?? Promise.resolve());
        plan.resolveFetched();
        await route.abort("connectionreset");
        plan.resolveDelivered(true);
        return;
      }
      const res = await isolatedFetch(req.method(), req.url(), forward, req.postData() ?? undefined);
      plan.resolveServer(res.status);
      plan.resolveFetched();
      if (plan.mode === "after-abort") await route.abort("connectionreset");
      else if (plan.mode === "after-replace" && plan.reply) {
        const r = plan.reply;
        await route.fulfill(r.body === null ? { status: r.status } : { status: r.status, contentType: "application/json", body: r.body });
      } else if (plan.mode === "after-transform" && plan.transform) {
        await route.fulfill({ status: res.status, contentType: res.contentType || "application/json", body: plan.transform(res.text) });
      } else await route.fulfill({ status: 200, contentType: "application/json", body: '{"status":' });
      plan.resolveDelivered(true);
    } catch {
      this.failures++;
      // A plan never leaves its waiter hanging: `fetched` resolves, `delivered` is false;
      // `server` resolves null unless the server's answer already settled it (a promise
      // resolves only once).
      plan?.resolveServer(null);
      plan?.resolveFetched();
      plan?.resolveDelivered(false);
      await route.abort("failed").catch(() => undefined);
    }
  }

  /** Normal delivery: fetched, registered, then fulfilled. */
  private async deliver(route: Route): Promise<void> {
    const res = await route.fetch({ maxRedirects: 0 });
    const body = await res.body();
    registerResponse(res.headersArray(), body.toString("utf8"));
    await route.fulfill({ response: res, body });
  }
}

function registerResponse(headers: { name: string; value: string }[], text: string): void {
  for (const h of headers) if (h.name.toLowerCase() === "set-cookie") registerSetCookie(h.value);
  registerSecretBody(text);
}

const guards = new WeakMap<BrowserContext, Guard>();

/** Installs the guard on a context (idempotent). */
export async function installGuard(context: BrowserContext): Promise<Guard> {
  const existing = guards.get(context);
  if (existing) return existing;
  const guard = new Guard();
  guards.set(context, guard);
  await context.route(
    (u) => u.pathname.startsWith("/api/"),
    (route) => guard.handle(route),
  );
  return guard;
}

/** The guard of a context; throws (without any value) when the context is not guarded. */
export function guardOf(context: BrowserContext): Guard {
  const g = guards.get(context);
  if (!g) throw new Error("live MFA helper used on an UNGUARDED browser context (use support/live `test` or guardedContext)");
  return g;
}

export function assertGuarded(page: Page): void {
  guardOf(page.context());
}

/** A new guarded context (for second devices / fresh browsers in a test). */
export async function guardedContext(browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}): Promise<BrowserContext> {
  const ctx = await browser.newContext(options);
  await installGuard(ctx);
  return ctx;
}

export async function guardedPage(browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}): Promise<Page> {
  return (await guardedContext(browser, options)).newPage();
}

/** Playwright `test` whose default context is guarded. */
export const test = base.extend<{ guard: Guard }>({
  context: async ({ context }, provide) => {
    await installGuard(context);
    await provide(context);
  },
  guard: async ({ context }, provide) => {
    await provide(guardOf(context));
  },
});

export type LiveArgs = { page: Page; context: BrowserContext; browser: Browser; request: APIRequestContext; guard: Guard };

/**
 * A live-material test: the WHOLE body runs inside one redacting step, so any failure is
 * redacted with every value registered so far (the guard registers before delivery).
 */
export function liveTest(title: string, body: (args: LiveArgs, info: TestInfo) => Promise<void>): void {
  test(title, async ({ page, context, browser, request, guard }, info) => {
    await secretStep(title, () => body({ page, context, browser, request, guard }, info));
  });
}

/**
 * One HTTP request from the test worker in an ISOLATED request context (the browser's
 * cookies are never read or changed). The Cookie argument is registered BEFORE sending;
 * every Set-Cookie value and one-time value of the answer before returning.
 */
export async function http(
  method: string,
  url: string,
  opts: { cookie?: string; headers?: Record<string, string>; body?: string; json?: unknown } = {},
): Promise<{ status: number; code: string | null; text: string }> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.cookie !== undefined) {
    registerCookieHeader(opts.cookie);
    headers.cookie = opts.cookie;
  }
  if (opts.json !== undefined) {
    headers.origin ??= BASE;
    headers["content-type"] ??= "application/json";
  }
  const payload = opts.json !== undefined ? JSON.stringify(opts.json) : opts.body;
  registerRequestPrivate(url, payload);
  const res = await isolatedFetch(method, url, headers, payload);
  let code: string | null;
  try {
    code = ((JSON.parse(res.text) as { code?: unknown }).code as string | undefined) ?? null;
  } catch {
    code = null;
  }
  return { status: res.status, code, text: res.text };
}
