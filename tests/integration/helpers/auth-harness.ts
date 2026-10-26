/**
 * Integration harness: the real Better Auth instance (pinned 1.7.13) and the real Teka
 * HTTP wrapper on a disposable PostgreSQL database. Requests are WHATWG Request objects
 * handed to the same handler the Next route uses (no network hop in this layer; the
 * Playwright suite covers real HTTP).
 *
 * E-mail: a RECORDING mailer is used here so tests can read links deterministically.
 * It is labelled as such; the E2E suite uses the real local Mailpit inbox.
 */
import { createAuth, type TekaAuth } from "@/server/auth/auth";
import { handleAuthRequest } from "@/server/auth/http";
import type { Mailer } from "@/server/auth/mailer";
import type { Db } from "@/server/db/client";
import { requireEnv, type TestDb } from "./test-db";

export const ORIGIN = "http://localhost:3000";

export type SentMail = { kind: "verification" | "reset" | "changed" | "invitation"; to: string; url?: string };

export function recordingMailer(): Mailer & { sent: SentMail[]; last(kind: SentMail["kind"], to: string): SentMail | undefined } {
  const sent: SentMail[] = [];
  return {
    sent,
    last(kind, to) {
      return [...sent].reverse().find((m) => m.kind === kind && m.to === to);
    },
    sendVerification: (to, url) => {
      sent.push({ kind: "verification", to, url });
      return Promise.resolve();
    },
    sendPasswordReset: (to, url) => {
      sent.push({ kind: "reset", to, url });
      return Promise.resolve();
    },
    sendPasswordChanged: (to) => {
      sent.push({ kind: "changed", to });
      return Promise.resolve();
    },
    sendInvitation: (to, url) => {
      sent.push({ kind: "invitation", to, url });
      return Promise.resolve();
    },
  };
}

export type Harness = {
  db: Db;
  auth: TekaAuth;
  mailer: ReturnType<typeof recordingMailer>;
  /** Calls the restricted auth HTTP surface. */
  call: (method: string, path: string, opts?: { body?: unknown; cookie?: string; headers?: Record<string, string>; rawBody?: string }) => Promise<Response>;
};

export function createHarness(t: TestDb): Harness {
  const mailer = recordingMailer();
  const auth = createAuth({ db: t.handle.db, mailer, appOrigin: ORIGIN, secret: requireEnv("BETTER_AUTH_SECRET"), secureCookies: false });
  const call: Harness["call"] = async (method, path, opts = {}) => {
    const headers = new Headers(opts.headers ?? {});
    if (method !== "GET" && !headers.has("origin") && !("origin" in (opts.headers ?? {}))) headers.set("origin", ORIGIN);
    if ((opts.body !== undefined || opts.rawBody !== undefined) && !headers.has("content-type")) headers.set("content-type", "application/json");
    if (opts.cookie) headers.set("cookie", opts.cookie);
    const req = new Request(ORIGIN + path, {
      method,
      headers,
      body: opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    });
    return handleAuthRequest(req, { auth, db: t.handle.db, appOrigin: ORIGIN });
  };
  return { db: t.handle.db, auth, mailer, call };
}

/** Extracts "name=value" pairs from Set-Cookie headers, for the next request's Cookie. */
export function cookieJar(res: Response, previous = ""): string {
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
