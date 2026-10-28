/**
 * Phase 3D.1 Resend transport: NO real Resend API call, key or e-mail. Fake clients and the
 * real SDK class (resend@6.35.0) over an in-memory fake `fetch`; the external network guard
 * stays active for everything else.
 * - untrusted results: allowlisted error names cross-checked with status codes, UUID ids,
 *   Retry-After only from an own string header, the vendor `message` never read;
 * - frozen payload and idempotency key byte-identical on every retry, real abort of the SDK's
 *   fetch at the deadline, uncertain stays uncertain;
 * - the SDK client is only built from a validated production configuration, with the approved
 *   API origin and user agent forced and debug off; env overrides refused; nothing logged.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMailerFromRuntime } from "@/server/auth/mailer";
import { PRODUCTION_APP_ORIGIN, PRODUCTION_MAIL_FROM, validateProductionMailConfig, type ProductionMailConfig } from "@/server/mail/config";
import { BACKGROUND_BUDGET_MS, deliver, freezeMail, type Clock } from "@/server/mail/delivery";
import { createResendClient, TEKA_USER_AGENT } from "@/server/mail/resend-client";
import { classifyResendResult, createResendTransport, resendPayloadOf, type ResendLikeClient, type ResendSendOptions, type ResendSendPayload } from "@/server/mail/transports/resend";
import { externalAttempts } from "../support/network-guard";
import { fakeProviderId, fakeResendKey, fictionalAddress, fictionalLink, PRODUCTION_ORIGIN, vendorMessageWith } from "../support/mail-fixtures";

const NOW = Date.parse("2026-10-28T10:00:00Z");
const ctx = { aborted: false, nowMs: NOW };
const err = (name: unknown, statusCode: unknown, headers: unknown = {}) => ({ data: null, error: { name, statusCode, message: "irrelevant" }, headers });

function fakeClock(): Clock {
  const c = { t: NOW, now: () => c.t, sleep: (ms: number) => ((c.t += ms), Promise.resolve()), random: () => 0.5 };
  return c;
}

const prodMail = () => freezeMail({ kind: "password_reset", to: fictionalAddress(), url: fictionalLink(PRODUCTION_ORIGIN, "password_reset") }, { origin: PRODUCTION_ORIGIN, mode: "production" }, PRODUCTION_MAIL_FROM);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("classification of untrusted SDK results", () => {
  it("accepts only a success with a UUID-shaped id", () => {
    const id = fakeProviderId();
    expect(classifyResendResult({ data: { id }, error: null, headers: {} }, ctx)).toEqual({ class: "accepted", code: "accepted", providerMessageId: id });
    for (const raw of [{ data: { id: "nope" }, error: null }, { data: { id: 7 }, error: null }, { data: null, error: null }, { data: {}, error: null }, null, "x", 3, undefined]) {
      expect(classifyResendResult(raw, ctx).class).toBe("uncertain");
    }
    // Contradictory: an error AND data.
    expect(classifyResendResult({ data: { id }, error: { name: "validation_error", statusCode: 422 } }, ctx).class).toBe("uncertain");
  });

  it("maps allowlisted names only with a matching status; anything contradictory or missing stays uncertain", () => {
    const table: [string, unknown, string, string][] = [
      ["validation_error", 422, "rejected", "validation"],
      ["missing_required_field", 422, "rejected", "validation"],
      ["invalid_from_address", 403, "rejected", "validation"],
      ["restricted_api_key", 401, "rejected", "auth"],
      ["invalid_api_key", 403, "rejected", "auth"],
      ["missing_api_key", 401, "rejected", "auth"],
      ["daily_quota_exceeded", 429, "rejected", "quota"],
      ["monthly_quota_exceeded", 429, "rejected", "quota"],
      ["rate_limit_exceeded", 429, "refused_retryable", "rate_limited"],
      ["invalid_idempotent_request", 409, "conflict", "idempotency_conflict"],
      ["concurrent_idempotent_requests", 409, "uncertain", "concurrent_request"],
      ["internal_server_error", 500, "uncertain", "server_error"],
      ["application_error", 503, "uncertain", "server_error"],
      ["application_error", null, "uncertain", "network"],
      // Contradictions and unknowns.
      ["validation_error", 500, "uncertain", "malformed_response"],
      ["rate_limit_exceeded", 200, "uncertain", "malformed_response"],
      ["validation_error", null, "uncertain", "malformed_response"],
      ["validation_error", "422", "uncertain", "malformed_response"],
      ["validation_error", undefined, "uncertain", "malformed_response"],
      ["something_new", 422, "rejected", "validation"],
      ["something_new", 429, "refused_retryable", "rate_limited"],
      ["something_new", 418, "uncertain", "malformed_response"],
      ["something_new", 502, "uncertain", "server_error"],
      [String(42), null, "uncertain", "malformed_response"],
    ];
    for (const [name, status, cls, code] of table) {
      const r = classifyResendResult(err(name, status), ctx);
      expect([name, status, r.class, r.code]).toEqual([name, status, cls, code]);
    }
    expect(classifyResendResult({ data: null, error: "boom" }, ctx).class).toBe("uncertain");
    expect(classifyResendResult(err("application_error", null), { aborted: true, nowMs: NOW }).code).toBe("timeout");
  });

  it("reads Retry-After only as an own string header; malformed, huge or polluted values are ignored or capped", () => {
    expect(classifyResendResult(err("rate_limit_exceeded", 429, { "retry-after": "2" }), ctx).retryAfterMs).toBe(2000);
    expect(classifyResendResult(err("rate_limit_exceeded", 429, { "retry-after": "999999999" }), ctx).retryAfterMs).toBe(86_400_000);
    for (const headers of [{ "retry-after": "soon" }, { "retry-after": 2 }, ["retry-after", "2"], null, "retry-after: 2", Object.create({ "retry-after": "2" }) as object]) {
      expect(classifyResendResult(err("rate_limit_exceeded", 429, headers), ctx).retryAfterMs).toBeUndefined();
    }
  });

  it("never reads the vendor message (a throwing getter would break it)", () => {
    const error = Object.defineProperty({ name: "validation_error", statusCode: 422 }, "message", {
      enumerable: true,
      get() {
        throw new Error("message must not be read");
      },
    });
    expect(classifyResendResult({ data: null, error, headers: {} }, ctx)).toEqual({ class: "rejected", code: "validation" });
  });
});

describe("transport over a fake client", () => {
  /** Each answer is a value, or a function of the call's options (e.g. a request waiting for its abort). */
  function fakeClient(answers: unknown[]): ResendLikeClient & { calls: { payload: ResendSendPayload; options: ResendSendOptions }[] } {
    const calls: { payload: ResendSendPayload; options: ResendSendOptions }[] = [];
    return {
      calls,
      emails: {
        send(payload, options) {
          calls.push({ payload, options });
          const a = answers[Math.min(calls.length - 1, answers.length - 1)];
          return typeof a === "function" ? (a as (o: ResendSendOptions) => Promise<unknown>)(options) : Promise.resolve(a);
        },
      },
    };
  }

  it("sends the SAME payload object and key on every retry (5xx -> concurrent -> accepted); no Reply-To, no extra field", async () => {
    const id = fakeProviderId();
    const client = fakeClient([err("internal_server_error", 500), err("concurrent_idempotent_requests", 409), { data: { id }, error: null, headers: {} }]);
    const mail = prodMail();
    const r = await deliver(createResendTransport(client), mail, { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock() });
    expect(r).toMatchObject({ status: "accepted", uncertain: true, attempts: 3, providerMessageId: id });
    expect(client.calls.length).toBe(3);
    expect(client.calls.every((c) => c.payload === resendPayloadOf(mail))).toBe(true);
    expect(new Set(client.calls.map((c) => c.options.idempotencyKey))).toEqual(new Set([mail.idempotencyKey]));
    expect(Object.keys(client.calls[0]!.payload).sort()).toEqual(["from", "html", "subject", "text", "to"]);
    expect(Object.isFrozen(client.calls[0]!.payload)).toBe(true);
  });

  it("aborts the in-flight request at the deadline and stays uncertain; a throwing client is uncertain too", async () => {
    const seen: AbortSignal[] = [];
    const hanging = (o: ResendSendOptions) =>
      new Promise((resolve) => {
        seen.push(o.signal);
        o.signal.addEventListener("abort", () => resolve(err("application_error", null, null)), { once: true });
      });
    const client = fakeClient([hanging]);
    const r = await deliver(createResendTransport(client), prodMail(), { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock(), perAttemptMs: 30 });
    expect(r).toMatchObject({ status: "abandoned_unknown", uncertain: true, attempts: 3, code: "timeout" });
    expect(seen.length).toBe(3);
    expect(seen.every((s) => s.aborted)).toBe(true);
    const throwing = fakeClient([() => Promise.reject(new Error("socket hang up"))]);
    expect(await deliver(createResendTransport(throwing), prodMail(), { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock() })).toMatchObject({ status: "abandoned_unknown", code: "network" });
  });

  it("a 429 with Retry-After is waited for inside the budget; a quota or validation error stops at once", async () => {
    const c = fakeClock();
    const t0 = c.now();
    const client = fakeClient([err("rate_limit_exceeded", 429, { "retry-after": "3" }), { data: { id: fakeProviderId() }, error: null, headers: {} }]);
    expect(await deliver(createResendTransport(client), prodMail(), { budgetMs: BACKGROUND_BUDGET_MS, clock: c })).toMatchObject({ status: "accepted", attempts: 2, uncertain: false });
    expect(c.now() - t0).toBe(3000);
    for (const e of [err("daily_quota_exceeded", 429, { "retry-after": "1" }), err("validation_error", 422)]) {
      const cl = fakeClient([e, { data: { id: fakeProviderId() }, error: null }]);
      expect((await deliver(createResendTransport(cl), prodMail(), { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock() })).status).toBe("rejected");
      expect(cl.calls.length).toBe(1);
    }
  });

  it("logs neither the recipient, the link nor the vendor text of a refusal", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(" ")));
    vi.spyOn(console, "warn").mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(" ")));
    vi.spyOn(console, "info").mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(" ")));
    const to = fictionalAddress();
    const url = fictionalLink(PRODUCTION_ORIGIN, "verification");
    const vendor = vendorMessageWith(to);
    const client = fakeClient([{ data: null, error: { name: "validation_error", statusCode: 403, message: vendor }, headers: { "x-vendor": vendor } }]);
    const mailer = createMailerFromRuntime({ transport: createResendTransport(client), from: PRODUCTION_MAIL_FROM, render: { origin: PRODUCTION_ORIGIN, mode: "production" }, clock: fakeClock() });
    await expect(mailer.sendVerification(to, url)).rejects.toThrow("mail_delivery_failed");
    expect(lines.length).toBe(1);
    expect(lines.some((l) => l.includes(to) || l.includes(url) || l.includes("fake vendor") || l.includes("tootiye"))).toBe(false);
  });
});

describe("the real SDK class over a fake fetch (no network, no real key)", () => {
  type Seen = { url: string; method: string; headers: Headers; body: string; signal: AbortSignal | null | undefined };
  function stubFetch(answer: (seen: Seen, n: number) => Promise<Response>): Seen[] {
    const seen: Seen[] = [];
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
      const s: Seen = { url: typeof input === "string" ? input : input instanceof URL ? input.href : input.url, method: init?.method ?? "GET", headers: new Headers(init?.headers), body: typeof init?.body === "string" ? init.body : "", signal: init?.signal };
      seen.push(s);
      return answer(s, seen.length);
    });
    return seen;
  }

  function validated(key: string): ProductionMailConfig {
    const r = validateProductionMailConfig({ TEKA_ENV: "production", MAIL_PROVIDER: "resend", RESEND_API_KEY: key, MAIL_FROM: PRODUCTION_MAIL_FROM, APP_ORIGIN: PRODUCTION_APP_ORIGIN });
    if (!r.ok) throw new Error("fixture configuration refused");
    return r.config;
  }

  it("POSTs only to the approved API origin with the fixed user agent and the frozen key; retries are byte-identical", async () => {
    const key = fakeResendKey();
    const id = fakeProviderId();
    const seen = stubFetch((_s, n) => Promise.resolve(n === 1 ? new Response("<html>bad gateway</html>", { status: 502 }) : Response.json({ id }, { status: 200 })));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const client = createResendClient(validated(key), {});
    const mail = prodMail();
    const r = await deliver(createResendTransport(client), mail, { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock() });
    expect(r).toMatchObject({ status: "accepted", uncertain: true, attempts: 2, providerMessageId: id });
    expect(seen.map((s) => [s.url, s.method])).toEqual([
      ["https://api.resend.com/emails", "POST"],
      ["https://api.resend.com/emails", "POST"],
    ]);
    expect(seen[0]!.body === seen[1]!.body).toBe(true);
    expect(seen.every((s) => s.headers.get("idempotency-key") === mail.idempotencyKey)).toBe(true);
    expect(seen.every((s) => s.headers.get("user-agent") === TEKA_USER_AGENT)).toBe(true);
    expect(seen.every((s) => s.headers.get("authorization") === `Bearer ${key}`)).toBe(true);
    const body = JSON.parse(seen[0]!.body) as Record<string, unknown>;
    expect(Object.keys(body).filter((k) => body[k] !== undefined).sort()).toEqual(["from", "html", "subject", "text", "to"]);
    expect(body.from).toBe(PRODUCTION_MAIL_FROM);
    expect(body.reply_to).toBeUndefined();
    // Debug is off: the SDK printed nothing about the 502.
    expect(errors).not.toHaveBeenCalled();
  });

  it("the deadline aborts the SDK's real fetch (its signal fires) and the attempt is uncertain", async () => {
    const seen = stubFetch(
      (s) =>
        new Promise((_resolve, reject) => {
          s.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
        }),
    );
    const client = createResendClient(validated(fakeResendKey()), {});
    const r = await deliver(createResendTransport(client), prodMail(), { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock(), perAttemptMs: 30 });
    expect(r).toMatchObject({ status: "abandoned_unknown", attempts: 3, code: "timeout" });
    expect(seen.length).toBe(3);
    expect(seen.every((s) => s.signal?.aborted === true)).toBe(true);
  });

  it("refuses an unvalidated configuration and every SDK environment override, before any request", () => {
    const seen = stubFetch(() => Promise.resolve(Response.json({})));
    const config = validated(fakeResendKey());
    const lookalike: ProductionMailConfig = { ...config };
    expect(() => createResendClient(lookalike, {})).toThrow();
    for (const name of ["RESEND_BASE_URL", "RESEND_USER_AGENT", "RESEND_DEBUG"]) {
      expect(() => createResendClient(config, { [name]: "x" })).toThrow(name);
      vi.stubEnv(name, "true");
      expect(() => createResendClient(config, {})).toThrow(name);
      vi.unstubAllEnvs();
    }
    expect(seen.length).toBe(0);
  });

  it("with the globals restored, the network guard refuses the Resend API itself", async () => {
    vi.unstubAllGlobals();
    const before = externalAttempts();
    await expect(fetch("https://api.resend.com/emails", { method: "POST" })).rejects.toThrow("external network refused");
    expect(externalAttempts()).toBe(before + 1);
  });
});
