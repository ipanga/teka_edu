import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { resolveActor, type Actor } from "@/server/actor/actor";
import { withRequestContext, type ContextTx } from "@/server/db/context";
import { cookieJar, GOOD_PASSWORD, ORIGIN, type Harness } from "./auth-harness";
import { LEGAL_NOTICE_VERSION } from "@/shared/legal";

/** The consent every public sign-up must carry (src/shared/contracts/auth.ts signUpConsent). */
export const SIGN_UP_CONSENT = { adult: true, privacy: true, transfer: true, version: LEGAL_NOTICE_VERSION } as const;

/** Path + query of an e-mailed link (always same-origin). */
export function linkPath(url: string | undefined): string {
  if (!url) throw new Error("no link was e-mailed");
  const u = new URL(url);
  expect(u.origin).toBe(ORIGIN);
  return u.pathname + u.search;
}

/** Rate-limit windows are isolated per test (disposable database only). */
export async function resetRateLimits(h: Harness): Promise<void> {
  await h.db.execute(sql`delete from auth_rate_limit`);
}

export async function signUp(h: Harness, email: string, password = GOOD_PASSWORD): Promise<Response> {
  return h.call("POST", "/api/v1/auth/sign-up/email", { body: { email, password, consent: SIGN_UP_CONSENT } });
}

export async function verifyFromMail(h: Harness, email: string): Promise<Response> {
  return h.call("GET", linkPath(h.mailer.last("verification", email)?.url));
}

export async function signIn(h: Harness, email: string, password = GOOD_PASSWORD): Promise<{ res: Response; cookie: string }> {
  const res = await h.call("POST", "/api/v1/auth/sign-in/email", { body: { email, password } });
  return { res, cookie: cookieJar(res) };
}

/** Registers, verifies and signs in a fictional adult; returns the session cookie. */
export async function verifiedAdult(h: Harness, email: string, password = GOOD_PASSWORD): Promise<{ cookie: string; actor: Actor }> {
  expect((await signUp(h, email, password)).status).toBe(200);
  expect((await verifyFromMail(h, email)).status).toBe(302);
  const { res, cookie } = await signIn(h, email, password);
  expect(res.status).toBe(200);
  const actor = await actorFor(h, cookie);
  if (!actor) throw new Error("expected an actor");
  return { cookie, actor };
}

/**
 * Runs a household-zone service exactly as a request does: one transaction with the real
 * request context of the actor's session (src/server/db/context.ts), as teka_app.
 */
export function inCtx<T>(h: Harness, actor: Pick<Actor, "sessionId" | "userId">, fn: (tx: ContextTx) => Promise<T>): Promise<T> {
  return withRequestContext(h.db, { sessionId: actor.sessionId, userId: actor.userId }, fn);
}

export async function actorFor(h: Harness, cookie: string): Promise<Actor | null> {
  const { resolution } = await resolveActor(h.auth, h.db, new Headers({ cookie }), { refresh: false });
  return resolution.kind === "actor" ? resolution.actor : null;
}

export async function resolutionFor(h: Harness, cookie: string) {
  return (await resolveActor(h.auth, h.db, new Headers({ cookie }), { refresh: true })).resolution;
}
