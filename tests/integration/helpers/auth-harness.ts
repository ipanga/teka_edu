/**
 * Integration harness: the real Better Auth instance (pinned 1.7.13) and the real Teka
 * HTTP wrapper on a disposable PostgreSQL database. Requests are WHATWG Request objects
 * handed to the same handlers the Next routes use (no network hop in this layer; the
 * Playwright suite covers real HTTP).
 *
 * Phase 3B.3: native auth requests run through the real request-transaction wrapper
 * (handleAuthRequest with an AuthBase), and /api/v1/mfa/* and /api/v1/account/* through
 * the SAME handler definitions as the route files (mfaHandlers, accountHandlers). `db` can
 * be a pool of max 1 connection (capacity tests); `testHooks` are the labelled test-only
 * synchronisation points of the race tests.
 *
 * Privacy (B3-PRIVACY-ADAPTED-SPECS): every response of `call` and every cookie parsed by
 * `cookieJar` is registered (helpers/secrets.ts) before the test can assert on it, and so
 * is every e-mailed link of the recording mailer.
 *
 * E-mail: a RECORDING mailer is used here so tests can read links deterministically.
 * It is labelled as such; the E2E suite uses the real local Mailpit inbox.
 *
 * Phase 3D.1: token-free notices are staged in the outbox inside the request transaction and
 * dispatched after COMMIT (claim -> the recording mailer's method -> release). `call` waits
 * for those after-commit effects (labelled test hook afterCommitEffect; the web application
 * still never awaits them) before returning, so a test reads the recording mailer exactly as
 * before. Recipients are registered as PRIVATE values before anything is recorded.
 */
import { accountHandlers } from "@/server/account/routes";
import { createAuth, type TekaAuth } from "@/server/auth/auth";
import { handleAuthRequest } from "@/server/auth/http";
import type { Mailer, SecurityNoticeKind } from "@/server/auth/mailer";
import type { AuthTestHooks } from "@/server/auth/scope";
import type { AuthBase } from "@/server/auth/transaction";
import type { Db } from "@/server/db/client";
import { problem } from "@/server/http/problem";
import { mfaHandlers } from "@/server/mfa/routes";
import { registerLink, registerMailRecipient, registerResponseSecrets, registerSetCookies } from "./secrets";
import { requireEnv, type TestDb } from "./test-db";

export const ORIGIN = "http://localhost:3000";

export type SentMail = { kind: "verification" | "reset" | "changed" | "invitation" | "notice"; to: string; url?: string; notice?: SecurityNoticeKind };

export function recordingMailer(): Mailer & { sent: SentMail[]; last(kind: SentMail["kind"], to: string): SentMail | undefined } {
  const sent: SentMail[] = [];
  return {
    sent,
    last(kind, to) {
      return [...sent].reverse().find((m) => m.kind === kind && m.to === to);
    },
    sendVerification: (to, url) => {
      registerMailRecipient(to);
      registerLink(url);
      sent.push({ kind: "verification", to, url });
      return Promise.resolve();
    },
    sendPasswordReset: (to, url) => {
      registerMailRecipient(to);
      registerLink(url);
      sent.push({ kind: "reset", to, url });
      return Promise.resolve();
    },
    sendPasswordChanged: (to) => {
      registerMailRecipient(to);
      sent.push({ kind: "changed", to });
      return Promise.resolve();
    },
    sendInvitation: (to, url) => {
      registerMailRecipient(to);
      registerLink(url);
      sent.push({ kind: "invitation", to, url });
      return Promise.resolve();
    },
    sendSecurityNotice: (to, notice) => {
      registerMailRecipient(to);
      sent.push({ kind: "notice", to, notice });
      return Promise.resolve();
    },
  };
}

export type Harness = {
  db: Db;
  /** Process-wide-like instance (no request scope): session reads only. */
  auth: TekaAuth;
  base: AuthBase;
  mailer: ReturnType<typeof recordingMailer>;
  /** Calls the restricted auth HTTP surface, the MFA routes or the account routes. */
  call: (method: string, path: string, opts?: { body?: unknown; cookie?: string; headers?: Record<string, string>; rawBody?: string }) => Promise<Response>;
};

export function createHarness(t: TestDb, opts: { db?: Db; testHooks?: AuthTestHooks } = {}): Harness {
  const mailer = recordingMailer();
  const db = opts.db ?? t.handle.db;
  const secret = requireEnv("BETTER_AUTH_SECRET");
  const effects = new Set<Promise<void>>();
  const testHooks: AuthTestHooks = {
    ...opts.testHooks,
    afterCommitEffect: (effect) => {
      const tracked = effect.finally(() => effects.delete(tracked));
      effects.add(tracked);
      opts.testHooks?.afterCommitEffect?.(effect);
    },
  };
  const base: AuthBase = { db, mailer, appOrigin: ORIGIN, secret, secureCookies: false, testHooks };
  const auth = createAuth({ db, mailer, appOrigin: ORIGIN, secret, secureCookies: false, scope: null });
  const mfa = mfaHandlers(base);
  const account = accountHandlers({ base, auth });
  // Every response is registered (cookies, secret JSON fields) BEFORE a test sees it, and the
  // request's after-commit effects (notice dispatch) have settled.
  const call: Harness["call"] = async (method, path, o = {}) => {
    const res = await dispatch(method, path, o);
    while (effects.size) await Promise.all([...effects]);
    return registerResponseSecrets(res);
  };
  const dispatch: Harness["call"] = async (method, path, o = {}) => {
    const headers = new Headers(o.headers ?? {});
    if (method !== "GET" && !headers.has("origin") && !("origin" in (o.headers ?? {}))) headers.set("origin", ORIGIN);
    if ((o.body !== undefined || o.rawBody !== undefined) && !headers.has("content-type")) headers.set("content-type", "application/json");
    if (o.cookie) headers.set("cookie", o.cookie);
    const req = new Request(ORIGIN + path, { method, headers, body: o.rawBody ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined) });
    const p = new URL(req.url).pathname;
    if (p.startsWith("/api/v1/auth/")) return handleAuthRequest(req, { base });
    if (p.startsWith("/api/v1/mfa/")) {
      if (method !== "POST") return problem(405, "method_not_allowed");
      const route = p.slice("/api/v1/mfa/".length);
      const map: Record<string, (r: Request) => Promise<Response>> = {
        state: mfa.state,
        totp: mfa.totp,
        recovery: mfa.recovery,
        "replacement/start": mfa.replacementStart,
        "enrollment/start": mfa.enrollmentStart,
        "enrollment/verify": mfa.enrollmentVerify,
        cancel: mfa.cancel,
      };
      return map[route] ? map[route](req) : problem(404, "not_found");
    }
    if (p === "/api/v1/account") return method === "GET" ? account.getAccount(req) : method === "PATCH" ? account.patchAccount(req) : problem(405, "method_not_allowed");
    if (p === "/api/v1/account/security" && method === "GET") return account.getSecurity(req);
    if (p === "/api/v1/account/step-up" && method === "POST") return account.stepUp(req);
    if (p === "/api/v1/account/sessions" && method === "GET") return account.listSessions(req);
    if (p === "/api/v1/account/sessions/revoke-others" && method === "POST") return account.revokeOthers(req);
    if (p === "/api/v1/account/sessions/revoke-all" && method === "POST") return account.revokeAll(req);
    if (p === "/api/v1/account/mfa/recovery-codes" && method === "POST") return account.recoveryCodes(req);
    const m = /^\/api\/v1\/account\/sessions\/([^/]+)$/.exec(p);
    if (m && method === "DELETE") return account.revokeSession(req, m[1]!);
    return problem(404, "not_found");
  };
  return { db, auth, base, mailer, call };
}

/** Extracts "name=value" pairs from Set-Cookie headers, for the next request's Cookie. */
export function cookieJar(res: Response, previous = ""): string {
  registerSetCookies(res.headers.getSetCookie());
  const map = new Map<string, string>();
  for (const part of previous.split(/;\s*/).filter(Boolean)) {
    const [k, ...v] = part.split("=");
    if (k) map.set(k, v.join("="));
  }
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(";");
    const [k, ...v] = (pair ?? "").split("=");
    if (!k) continue;
    const value = v.join("=");
    if (value === "" || /max-age=0/i.test(c)) map.delete(k);
    else map.set(k, value);
  }
  return [...map].map(([k, v]) => `${k}=${v}`).join("; ");
}

export const uniqueEmail = (label: string) => `${label}.${Math.random().toString(36).slice(2, 8)}@exemple.test`;
export const GOOD_PASSWORD = "Une phrase locale assez longue pour les essais";
