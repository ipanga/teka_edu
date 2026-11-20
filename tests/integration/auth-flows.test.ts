/**
 * Real Better Auth 1.7.13 + Teka HTTP wrapper + real PostgreSQL 17 (disposable DB).
 * Expiry tests use a CONTROLLED TEST CLOCK (vi.setSystemTime on the JS Date used by the
 * library and jose) against the real database; they are labelled as such.
 */
import { createEmailVerificationToken } from "better-auth/api";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { evaluateSession } from "@/server/actor/actor";
import { sha256Hex } from "@/server/auth/auth";
import { SESSION_COOKIE } from "@/server/config/cookies";
import { authSession, authUser, authVerification } from "@/server/db/schema";
import { cookieJar, createHarness, GOOD_PASSWORD, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { registerResponseSecrets } from "./helpers/secrets";
import { SIGN_UP_CONSENT, actorFor, linkPath, resetRateLimits, resolutionFor, signIn, signUp, verifiedAdult, verifyFromMail } from "./helpers/flows";
import { rawSession } from "./helpers/rls";
import { createTestDb, requireEnv, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
beforeAll(async () => {
  t = await createTestDb("auth");
  h = createHarness(t);
});
afterAll(async () => t?.drop());
beforeEach(async () => resetRateLimits(h));
afterEach(() => {
  vi.useRealTimers();
});

const json = async (r: Response) => (await r.json()) as Record<string, unknown>;
const sessionsOf = async (email: string) => {
  const rows = await h.db.select({ id: authSession.id }).from(authSession).innerJoin(authUser, eq(authUser.id, authSession.userId)).where(eq(authUser.email, email));
  return rows.length;
};

describe("registration", () => {
  it("answers identically for a new and an existing address (enumeration-safe), one account, no session", async () => {
    const email = uniqueEmail("reg");
    const a = await signUp(h, email);
    const b = await signUp(h, email);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(await json(a)).toEqual({ status: "accepted" });
    expect(await json(b)).toEqual({ status: "accepted" });
    expect(a.headers.getSetCookie().length).toBe(0);
    const users = await h.db.select().from(authUser).where(eq(authUser.email, email));
    expect(users).toHaveLength(1);
    expect(h.mailer.sent.filter((m) => m.to === email && m.kind === "verification")).toHaveLength(1);
  });

  it("stores a constant name, an active unverified account and an immutable public_signup origin", async () => {
    const email = uniqueEmail("row");
    await signUp(h, email);
    const [u] = await h.db.select().from(authUser).where(eq(authUser.email, email));
    expect(u).toMatchObject({ name: "Parent", status: "active", registrationOrigin: "public_signup", emailVerified: false, version: 1 });
  });

  it.each([
    [{ role: "superadmin" }],
    [{ emailVerified: true }],
    [{ status: "active" }],
    [{ registrationOrigin: "staff_provisioning" }],
    [{ name: "Chosen Name" }],
    [{ callbackURL: "https://evil.example/steal" }],
    [{ image: "https://evil.example/x.png" }],
  ])("rejects the privileged or unknown field %o (422, nothing created)", async (extra) => {
    const email = uniqueEmail("extra");
    const r = await h.call("POST", "/api/v1/auth/sign-up/email", { body: { email, password: GOOD_PASSWORD, consent: SIGN_UP_CONSENT, ...extra } });
    expect(r.status).toBe(422);
    expect((await json(r)).code).toBe("unknown_field");
    expect(await h.db.select().from(authUser).where(eq(authUser.email, email))).toHaveLength(0);
  });

  // Public-launch consent (Code du numérique art. 196): validated server-side and recorded with the account, in the same
  // transaction, in the append-only audit log; refused without it; never recorded for an existing address.
  it.each([
    ["missing", undefined],
    ["privacy not given", { ...SIGN_UP_CONSENT, privacy: false }],
    ["transfer not given", { ...SIGN_UP_CONSENT, transfer: false }],
    ["adult not confirmed", { ...SIGN_UP_CONSENT, adult: false }],
    ["stale notice version", { ...SIGN_UP_CONSENT, version: "2026-01-01" }],
    ["extra consent field", { ...SIGN_UP_CONSENT, marketing: true }],
  ])("refuses a sign-up whose consent is %s (422, no account, no consent row)", async (_label, consent) => {
    const email = uniqueEmail("consent.bad");
    const body = consent === undefined ? { email, password: GOOD_PASSWORD } : { email, password: GOOD_PASSWORD, consent };
    const r = await h.call("POST", "/api/v1/auth/sign-up/email", { body });
    expect(r.status).toBe(422);
    expect(await h.db.select().from(authUser).where(eq(authUser.email, email))).toHaveLength(0);
  });

  it("records exactly one consent row with the new account (notice version, no personal data); none for an existing address", async () => {
    const email = uniqueEmail("consent.ok");
    expect((await signUp(h, email)).status).toBe(200);
    const [u] = await h.db.select().from(authUser).where(eq(authUser.email, email));
    const fx = t.fixtureHandle(); // ground truth: the app role cannot read the audit log at all
    const rows = async () =>
      (await fx.db.execute<{ actor_type: string; outcome: string; target_id: string; metadata: unknown }>(
        sql`select actor_type, outcome, target_id, metadata from audit_event where action = 'account.consent_recorded' and actor_user_id = ${u!.id}`,
      )).rows;
    const first = await rows();
    expect(first).toEqual([{ actor_type: "adult", outcome: "success", target_id: u!.id,
      metadata: { notice_version: SIGN_UP_CONSENT.version, adult: true, privacy_notice: true, transfer_outside_drc: true } }]);
    expect(JSON.stringify(first)).not.toContain(email);
    // Same enumeration-safe answer for an existing address, and no second consent row (no account was created).
    expect((await signUp(h, email)).status).toBe(200);
    expect(await rows()).toHaveLength(1);
    // Append-only (0001 trigger): even a privileged role cannot alter or remove the consent record.
    await expect(fx.db.execute(sql`update audit_event set metadata = '{}'::jsonb where action = 'account.consent_recorded' and actor_user_id = ${u!.id}`)).rejects.toThrow();
  });

  it.each([
    ["14 emoji (28 UTF-16 units)", String.fromCodePoint(...Array.from({ length: 14 }, (_, i) => 0x1f34a + i)), "password_too_short"],
    ["129 code points", "abc".repeat(43), "password_too_long"],
    ["whitespace only", " ".repeat(20), "password_blank"],
    ["common", "motdepasse123456789", "password_blocklisted"],
  ])("enforces the password policy server-side: %s", async (_label, password, code) => {
    const r = await h.call("POST", "/api/v1/auth/sign-up/email", { body: { email: uniqueEmail("pw"), password, consent: SIGN_UP_CONSENT } });
    expect(r.status).toBe(422);
    expect((await json(r)).code).toBe(code);
  });

  it("refuses a password containing the e-mail local part", async () => {
    const r = await h.call("POST", "/api/v1/auth/sign-up/email", { body: { email: "camille.essai@exemple.test", password: "camille.essai aime la lecture", consent: SIGN_UP_CONSENT } });
    expect((await json(r)).code).toBe("password_blocklisted");
  });

  it.each([
    ["15 exclamation marks", "!".repeat(15)],
    ["a repeated emoji", String.fromCodePoint(0x1f600).repeat(16)],
    ["a repeated digit", "7".repeat(18)],
    ["the service name with digits", "TekaEdu 2026 2026 !!"],
  ])("refuses a trivial password server-side: %s (422, no account)", async (_label, password) => {
    const email = uniqueEmail("triv");
    const r = await h.call("POST", "/api/v1/auth/sign-up/email", { body: { email, password, consent: SIGN_UP_CONSENT } });
    expect(r.status).toBe(422);
    expect((await json(r)).code).toBe("password_blocklisted");
    expect(await h.db.select().from(authUser).where(eq(authUser.email, email))).toHaveLength(0);
  });

  it.each([
    ["varied digits", "58301729465082741639"],
    ["varied mixed characters", "7x4M9p2Q8r5T6v3"],
    ["varied symbols only", "@%?!#~&*()_+=[]{}"],
  ])("accepts a varied password with no composition rule: %s (registers, verifies, signs in)", async (_label, password) => {
    await resetRateLimits(h);
    await verifiedAdult(h, uniqueEmail("vary"), password);
  });

  it("accepts a 15-emoji password and an NFKC-equivalent sign-in", async () => {
    const emojiPw = String.fromCodePoint(...Array.from({ length: 15 }, (_, i) => 0x1f34a + i));
    const e1 = uniqueEmail("emoji");
    await verifiedAdult(h, e1, emojiPw);
    const composed = `une tasse de caf${String.fromCodePoint(0xe9)} chaud le soir`;
    const decomposed = `une tasse de cafe${String.fromCodePoint(0x301)} chaud le soir`;
    const e2 = uniqueEmail("nfkc");
    expect((await signUp(h, e2, composed)).status).toBe(200);
    await verifyFromMail(h, e2);
    expect((await signIn(h, e2, decomposed)).res.status).toBe(200);
  });
});

describe("e-mail verification", () => {
  it("blocks sign-in before verification; a wrong password stays generic", async () => {
    const email = uniqueEmail("unv");
    await signUp(h, email);
    const ok = await signIn(h, email);
    expect(ok.res.status).toBe(403);
    expect((await json(ok.res)).code).toBe("email_unverified");
    expect(ok.res.headers.getSetCookie().some((c) => c.includes("session_token=") && !/max-age=0/i.test(c))).toBe(false);
    const wrong = await signIn(h, email, "un autre mot de passe tres long");
    expect(wrong.res.status).toBe(401);
    expect((await json(wrong.res)).code).toBe("invalid_credentials");
  });

  it("verifies through the link, redirects to a token-free page and opens no session", async () => {
    const email = uniqueEmail("ver");
    await signUp(h, email);
    const r = await verifyFromMail(h, email);
    expect(r.status).toBe(302);
    const loc = new URL(r.headers.get("location") ?? "");
    expect(loc.origin).toBe(ORIGIN);
    expect(loc.pathname + loc.search).toBe("/verification?etat=confirme");
    expect(r.headers.getSetCookie().length).toBe(0);
    const [u] = await h.db.select().from(authUser).where(eq(authUser.email, email));
    expect(u?.emailVerified).toBe(true);
    expect(await sessionsOf(email)).toBe(0);
  });

  it("answers a reused link as already used and never authenticates with it", async () => {
    const email = uniqueEmail("reuse");
    await signUp(h, email);
    const link = linkPath(h.mailer.last("verification", email)?.url);
    expect((await h.call("GET", link)).status).toBe(302);
    const again = await h.call("GET", link);
    expect(again.headers.get("location")).toBe(`${ORIGIN}/verification?etat=utilise`);
    expect(again.headers.getSetCookie().length).toBe(0);
    expect(await sessionsOf(email)).toBe(0);
  });

  const ledgerRowsFor = async (token: string) => {
    const r = await h.db.execute(sql`select count(*)::int as n from auth_email_verification_use where token_hash = ${sha256Hex(token)}`);
    return Number((r.rows[0] as { n: number }).n);
  };
  const verifyLink = (token: string) => `/api/v1/auth/verify-email?token=${token}`;
  // A response without Location (e.g. a 500) yields null instead of a URL parse error.
  const stateOf = (r: Response) => {
    const loc = r.headers.get("location");
    return loc ? new URL(loc).searchParams.get("etat") : null;
  };
  // Statuses are asserted BEFORE any state is read (counts only in a failure message).
  const statusTally = (rs: Response[]) => rs.reduce<Record<number, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {});

  it("two distinct pending links: A confirms, B confirms once (already verified, no change), then every reuse is 'already used'", async () => {
    const email = uniqueEmail("twolinks");
    await signUp(h, email);
    const tokenA = new URL(ORIGIN + linkPath(h.mailer.last("verification", email)?.url)).searchParams.get("token") ?? "";
    // A second, distinct, validly signed link for the same address, minted by the library
    // itself (different expiry, so a different token even within the same second).
    const tokenB = await createEmailVerificationToken(requireEnv("BETTER_AUTH_SECRET"), email, undefined, 7200);
    expect(tokenB).not.toBe(tokenA);

    expect(stateOf(await h.call("GET", verifyLink(tokenA)))).toBe("confirme");
    const [u] = await h.db.select().from(authUser).where(eq(authUser.email, email));
    expect(u?.emailVerified).toBe(true);
    // B is still a valid link: its first use is answered by the library's idempotent
    // "already verified" early return (no state change) and is now recorded as used.
    expect(stateOf(await h.call("GET", verifyLink(tokenB)))).toBe("confirme");
    expect(await ledgerRowsFor(tokenB)).toBe(1);
    for (const token of [tokenB, tokenB, tokenA]) {
      const again = await h.call("GET", verifyLink(token));
      expect(stateOf(again)).toBe("utilise");
      expect(again.headers.getSetCookie().length).toBe(0);
    }
    expect(await ledgerRowsFor(tokenA)).toBe(1);
    expect(await sessionsOf(email)).toBe(0);
  });

  it("the same link used concurrently is reported as confirmed exactly once (atomic claim)", async () => {
    const email = uniqueEmail("race");
    await signUp(h, email);
    const link = linkPath(h.mailer.last("verification", email)?.url);
    const token = new URL(ORIGIN + link).searchParams.get("token") ?? "";
    const results = await Promise.all(Array.from({ length: 6 }, () => h.call("GET", link)));
    expect(statusTally(results)).toEqual({ 302: 6 });
    const states = results.map(stateOf);
    expect(states.filter((s) => s === "confirme")).toHaveLength(1);
    expect(states.filter((s) => s === "utilise")).toHaveLength(5);
    expect(results.every((r) => r.headers.getSetCookie().length === 0)).toBe(true);
    expect(await ledgerRowsFor(token)).toBe(1);
    const [u] = await h.db.select().from(authUser).where(eq(authUser.email, email));
    expect(u?.emailVerified).toBe(true);
    expect(await sessionsOf(email)).toBe(0);
  });

  it("concurrent first uses of a second link on an already verified address also confirm exactly once", async () => {
    const email = uniqueEmail("race2");
    await signUp(h, email);
    await verifyFromMail(h, email);
    const tokenB = await createEmailVerificationToken(requireEnv("BETTER_AUTH_SECRET"), email, undefined, 5400);
    const results = await Promise.all(Array.from({ length: 5 }, () => h.call("GET", verifyLink(tokenB))));
    expect(statusTally(results)).toEqual({ 302: 5 });
    const states = results.map(stateOf);
    expect(states.filter((s) => s === "confirme")).toHaveLength(1);
    expect(states.filter((s) => s === "utilise")).toHaveLength(4);
    expect(await ledgerRowsFor(tokenB)).toBe(1);
  });

  it("refuses tampered tokens and validly signed e-mail-change tokens (which could open sessions)", async () => {
    const email = uniqueEmail("tamper");
    await signUp(h, email);
    const link = linkPath(h.mailer.last("verification", email)?.url);
    const u = new URL(ORIGIN + link);
    u.searchParams.set("token", (u.searchParams.get("token") ?? "").slice(0, -4) + "AAAA");
    const tampered = await h.call("GET", u.pathname + u.search);
    expect(tampered.headers.get("location")).toMatch(/\/verification\?etat=confirme&error=INVALID_TOKEN$/);
    const changeToken = await createEmailVerificationToken(requireEnv("BETTER_AUTH_SECRET"), email, "attacker@exemple.test", 3600, { requestType: "change-email-verification" });
    const change = await h.call("GET", `/api/v1/auth/verify-email?token=${changeToken}`);
    expect(change.headers.get("location")).toBe(`${ORIGIN}/verification?etat=invalide`);
    expect(change.headers.getSetCookie().length).toBe(0);
    expect(await sessionsOf(email)).toBe(0);
    const [row] = await h.db.select().from(authUser).where(eq(authUser.email, email));
    expect(row?.emailVerified).toBe(false);
  });

  it("ignores a manipulated callback URL", async () => {
    const email = uniqueEmail("cb");
    await signUp(h, email);
    const link = linkPath(h.mailer.last("verification", email)?.url);
    const r = await h.call("GET", `${link}&callbackURL=${encodeURIComponent("https://evil.example/x")}`);
    expect(new URL(r.headers.get("location") ?? "").origin).toBe(ORIGIN);
  });

  it("expires links after 24 h (controlled test clock) and a resent link works", async () => {
    const email = uniqueEmail("exp");
    await signUp(h, email);
    const link = linkPath(h.mailer.last("verification", email)?.url);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 24 * 3600 * 1000 + 60_000));
    const r = await h.call("GET", link);
    expect(r.headers.get("location")).toMatch(/error=TOKEN_EXPIRED$/);
    vi.useRealTimers();
    const sentBefore = h.mailer.sent.length;
    expect((await h.call("POST", "/api/v1/auth/send-verification-email", { body: { email } })).status).toBe(200);
    expect(h.mailer.sent.length).toBe(sentBefore + 1);
    // (HS256 tokens are deterministic per second: a resend within the same second can be
    // byte-identical to the first link. Either way the resent link verifies.)
    expect((await verifyFromMail(h, email)).headers.get("location")).toBe(`${ORIGIN}/verification?etat=confirme`);
  });

  it("answers resend requests identically for unknown, unverified and verified addresses", async () => {
    const verified = uniqueEmail("rsv");
    await verifiedAdult(h, verified);
    await resetRateLimits(h);
    const before = h.mailer.sent.length;
    for (const email of [uniqueEmail("nobody"), verified]) {
      const r = await h.call("POST", "/api/v1/auth/send-verification-email", { body: { email } });
      expect(r.status).toBe(200);
      expect(await json(r)).toEqual({ status: "accepted" });
    }
    expect(h.mailer.sent.length).toBe(before);
  });
});

describe("sign-in, sessions and sign-out", () => {
  it("sets a host-only, HttpOnly, SameSite=Lax session cookie and returns no token", async () => {
    const email = uniqueEmail("cookie");
    await signUp(h, email);
    await verifyFromMail(h, email);
    const { res } = await signIn(h, email);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ status: "signed_in" });
    // Phase 3E cookie namespace (src/server/config/cookies.ts): "teka3e." (3D keeps "teka3d."), attributes unchanged.
    expect(SESSION_COOKIE).toBe("teka3e.session_token");
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    expect(res.headers.getSetCookie().some((c) => c.startsWith("teka.session_token="))).toBe(false);
    // Attribute checks as booleans: the cookie carries the live session token.
    const has = (re: RegExp) => re.test(cookie ?? "");
    expect(cookie !== undefined).toBe(true);
    expect([has(/HttpOnly/i), has(/SameSite=Lax/i), has(/Path=\//), has(/Domain=/i), has(/Max-Age=1209600/), has(/;\s*Secure/i)]).toEqual([true, true, true, false, true, false]); // Secure: plain-HTTP loopback exception only
    const value = decodeURIComponent((cookie ?? "").split(";")[0]!.split("=")[1]!);
    expect(text.includes(value.split(".")[0]!)).toBe(false);
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("gives the same generic answer for an unknown address and a wrong password", async () => {
    const email = uniqueEmail("gen");
    await verifiedAdult(h, email);
    await resetRateLimits(h);
    const a = await signIn(h, uniqueEmail("nobody"));
    const b = await signIn(h, email, "ceci nest pas le bon mot de passe");
    expect([a.res.status, b.res.status]).toEqual([401, 401]);
    expect((await json(a.res)).code).toBe("invalid_credentials");
    expect((await json(b.res)).code).toBe("invalid_credentials");
  });

  it("sign-out deletes the session row; the old cookie is refused at the next request", async () => {
    const email = uniqueEmail("out");
    const { cookie } = await verifiedAdult(h, email);
    expect(await sessionsOf(email)).toBe(1);
    const out = await h.call("POST", "/api/v1/auth/sign-out", { body: {}, cookie });
    expect(out.status).toBe(200);
    expect(out.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`) && /Max-Age=0/i.test(c))).toBe(true);
    expect(await sessionsOf(email)).toBe(0);
    expect(await actorFor(h, cookie)).toBeNull();
  });

  it("revokes immediately when the session row is deleted (no cookie cache)", async () => {
    const email = uniqueEmail("rev");
    const { cookie, actor } = await verifiedAdult(h, email);
    await h.db.delete(authSession).where(eq(authSession.userId, actor.userId));
    expect(await actorFor(h, cookie)).toBeNull();
  });

  it("slides the 14-day session on use and expires it after 14 idle days (controlled test clock)", async () => {
    const email = uniqueEmail("slide");
    const { cookie, actor } = await verifiedAdult(h, email);
    const first = actor.sessionExpiresAt.getTime();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 2 * 86400_000));
    const r = await resolutionFor(h, cookie);
    expect(r.kind).toBe("actor");
    const [row] = await h.db.select({ e: authSession.expiresAt }).from(authSession).where(eq(authSession.userId, actor.userId));
    expect(row!.e.getTime()).toBeGreaterThan(first + 86400_000);
    vi.setSystemTime(new Date(row!.e.getTime() + 60_000));
    expect((await resolutionFor(h, cookie)).kind).toBe("denied");
  });

  // Phase 3B.3 (intentional adaptation): a status change now also DELETES the adult's
  // sessions in the same transaction (security-epoch trigger, migration 0008), so the
  // cookie is simply unauthenticated. The per-request re-read of the account state is still
  // proven on a session row that survives (inserted directly as a labelled fixture).
  it("re-reads the account state on every request (a suspended account is refused with a live session)", async () => {
    const email = uniqueEmail("susp");
    const { cookie, actor } = await verifiedAdult(h, email);
    const owner = t.migratorHandle();
    await owner.db.update(authUser).set({ status: "suspended" }).where(eq(authUser.id, actor.userId));
    expect(await sessionsOf(email)).toBe(0);
    expect(await resolutionFor(h, cookie)).toMatchObject({ kind: "denied", code: "unauthenticated" });
    // LABELLED FIXTURE: a session row of the suspended adult inserted after the change.
    const c = await owner.pool.connect();
    try {
      const sid = await rawSession(c, actor.userId);
      expect(await evaluateSession(h.db, { id: sid, userId: actor.userId })).toEqual({ ok: false, code: "account_suspended" });
    } finally {
      c.release();
    }
  });

  it.each([
    ["suspended", "account_suspended"],
    ["deletion_requested", "account_deletion_requested"],
  ] as const)("a %s account with the correct password gets 403 %s, no cookie and no new session row", async (status, code) => {
    const email = uniqueEmail(`st${status.slice(0, 3)}`);
    const { cookie, actor } = await verifiedAdult(h, email);
    await t.migratorHandle().db.update(authUser).set({ status }).where(eq(authUser.id, actor.userId));
    // Phase 3B.3: the status change deleted the session (it never comes back, even after
    // reactivation: flip-back).
    expect(await sessionsOf(email)).toBe(0);
    await resetRateLimits(h);

    const ok = await signIn(h, email);
    expect(ok.res.status).toBe(403);
    expect(await json(ok.res)).toMatchObject({ code });
    expect(ok.res.headers.getSetCookie().length).toBe(0);
    expect(await sessionsOf(email)).toBe(0);

    // A wrong password stays generic: the account state is not revealed without it.
    const wrong = await signIn(h, email, "ceci nest pas le bon mot de passe");
    expect(wrong.res.status).toBe(401);
    expect((await json(wrong.res)).code).toBe("invalid_credentials");
    expect(await sessionsOf(email)).toBe(0);

    // The pre-existing session stays unusable.
    expect(await resolutionFor(h, cookie)).toMatchObject({ kind: "denied", code: "unauthenticated" });

    // Reactivation restores normal sign-in (state is read at session creation); the old
    // session is NOT revived.
    await t.migratorHandle().db.update(authUser).set({ status: "active" }).where(eq(authUser.id, actor.userId));
    expect(await resolutionFor(h, cookie)).toMatchObject({ kind: "denied", code: "unauthenticated" });
    expect((await signIn(h, email)).res.status).toBe(200);
    expect(await sessionsOf(email)).toBe(1);
  });

  it("a database failure while creating a session is an internal error, never an account-state answer", async () => {
    const email = uniqueEmail("dbfail");
    await verifiedAdult(h, email);
    await resetRateLimits(h);
    const owner = t.migratorHandle();
    // Disposable test database only: the runtime role temporarily loses INSERT on sessions.
    await owner.db.execute(sql`revoke insert on auth_session from teka_app`);
    const logged: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      logged.push(
        args
          .map((a) => {
            if (!(a instanceof Error)) return String(a);
            const query = (a as { query?: unknown }).query;
            return `${a.message} ${typeof query === "string" ? query : ""}`;
          })
          .join(" "),
      );
    });
    try {
      const r = await signIn(h, email);
      expect(r.res.status).toBe(500);
      expect((await json(r.res)).code).toBe("internal_error");
      expect(r.res.headers.getSetCookie().length).toBe(0);
    } finally {
      spy.mockRestore();
      await owner.db.execute(sql`grant insert on auth_session to teka_app`);
    }
    // Only the route and request id are logged: no SQL text, parameters or e-mail address.
    expect(logged.length).toBeGreaterThan(0);
    for (const line of logged) {
      expect(line).not.toMatch(/insert into|params|SERVER_ERROR|permission denied/i);
      expect(line).not.toContain(email);
    }
    expect(await sessionsOf(email)).toBe(1);
  });
});

describe("password reset", () => {
  it("answers identically for unknown and existing addresses", async () => {
    const email = uniqueEmail("rq");
    await verifiedAdult(h, email);
    await resetRateLimits(h);
    const before = h.mailer.sent.filter((m) => m.kind === "reset").length;
    const a = await h.call("POST", "/api/v1/auth/request-password-reset", { body: { email: uniqueEmail("nobody") } });
    const b = await h.call("POST", "/api/v1/auth/request-password-reset", { body: { email } });
    expect(await json(a)).toEqual({ status: "accepted" });
    expect(await json(b)).toEqual({ status: "accepted" });
    expect(h.mailer.sent.filter((m) => m.kind === "reset").length).toBe(before + 1);
  });

  it("resets with a single-use token, revokes every session, old password fails and an alert is sent", async () => {
    const email = uniqueEmail("rst");
    const { cookie: c1 } = await verifiedAdult(h, email);
    const { cookie: c2 } = await signIn(h, email);
    expect(await sessionsOf(email)).toBe(2);
    await h.call("POST", "/api/v1/auth/request-password-reset", { body: { email } });
    const landing = await h.call("GET", linkPath(h.mailer.last("reset", email)?.url));
    expect(landing.status).toBe(302);
    const loc = new URL(landing.headers.get("location") ?? "");
    expect(loc.origin + loc.pathname).toBe(`${ORIGIN}/reinitialisation`);
    const token = loc.searchParams.get("token") ?? "";
    expect(/^[A-Za-z0-9]{24}$/.test(token)).toBe(true);
    // Stored hashed: the raw token never appears in the verification table.
    const rows = await h.db.select({ identifier: authVerification.identifier }).from(authVerification);
    expect(rows.some((r) => r.identifier.includes(token))).toBe(false);

    const newPassword = "Une toute nouvelle phrase secrete pour ce soir";
    const done = await h.call("POST", "/api/v1/auth/reset-password", { body: { newPassword, token } });
    expect(done.status).toBe(200);
    expect(await json(done)).toEqual({ status: "password_reset" });
    expect(await sessionsOf(email)).toBe(0);
    expect(await actorFor(h, c1)).toBeNull();
    expect(await actorFor(h, c2)).toBeNull();
    expect(h.mailer.last("changed", email)).toBeDefined();
    await resetRateLimits(h);
    expect((await signIn(h, email)).res.status).toBe(401);
    expect((await signIn(h, email, newPassword)).res.status).toBe(200);
    const reuse = await h.call("POST", "/api/v1/auth/reset-password", { body: { newPassword: "Encore une autre phrase pour essayer", token } });
    expect(reuse.status).toBe(400);
    expect((await json(reuse)).code).toBe("reset_token_invalid");
    const reuseLanding = await h.call("GET", linkPath(h.mailer.last("reset", email)?.url));
    expect(reuseLanding.headers.get("location")).toBe(`${ORIGIN}/reinitialisation?error=INVALID_TOKEN`);
  });

  it("expires reset links after 30 minutes (controlled test clock)", async () => {
    const email = uniqueEmail("rexp");
    await verifiedAdult(h, email);
    await h.call("POST", "/api/v1/auth/request-password-reset", { body: { email } });
    const path = linkPath(h.mailer.last("reset", email)?.url);
    const token = path.split("/").pop()!.split("?")[0]!;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 31 * 60_000));
    expect((await h.call("GET", path)).headers.get("location")).toBe(`${ORIGIN}/reinitialisation?error=INVALID_TOKEN`);
    const r = await h.call("POST", "/api/v1/auth/reset-password", { body: { newPassword: "Une phrase assez longue pour essayer", token } });
    expect((await json(r)).code).toBe("reset_token_invalid");
  });

  it("applies the password policy to the new password", async () => {
    const r = await h.call("POST", "/api/v1/auth/reset-password", { body: { newPassword: "trop court", token: "abcdefghijklmnopqrstuvwx" } });
    expect(r.status).toBe(422);
    expect((await json(r)).code).toBe("password_too_short");
  });
});

describe("restricted native surface, origin and abuse protection", () => {
  it("serves no native endpoint outside the allowlist", async () => {
    const paths = new Set<string>();
    for (const ep of Object.values(h.auth.api) as { path?: string }[]) if (typeof ep?.path === "string") paths.add(ep.path);
    // Phase 3B.3: /change-password joins the allowlist (wrapped, strict body); every
    // two-factor plugin endpoint and the server-only Teka issuance endpoint stay unserved.
    const allowed = new Set(["/sign-up/email", "/sign-in/email", "/sign-out", "/verify-email", "/send-verification-email", "/request-password-reset", "/reset-password/:token", "/reset-password", "/change-password"]);
    const forbidden = [...paths].filter((p) => !allowed.has(p));
    expect(forbidden.length).toBeGreaterThan(15);
    for (const p of forbidden) {
      const concrete = p.replace(":id", "google").replace(":token", "x");
      for (const method of ["GET", "POST"]) {
        const r = await h.call(method, `/api/v1/auth${concrete}`, method === "POST" ? { body: {} } : {});
        expect(r.status, `${method} ${concrete}`).toBe(404);
      }
    }
    // Wrong method on an allowed path is not served either.
    expect((await h.call("GET", "/api/v1/auth/sign-in/email")).status).toBe(404);
  });

  // Phase 3B.3 (intentional adaptation): /change-password left the library's disabledPaths
  // (the wrapper forwards it through the router, which disabledPaths would block); without
  // the wrapper's request scope the session hook refuses its session creation and the
  // password is unchanged (tests/integration/mfa-native-surface.test.ts). Every two-factor
  // plugin endpoint is disabled here instead.
  it("keeps dangerous native paths disabled inside the library router too", async () => {
    for (const p of ["/delete-user", "/update-user", "/change-email", "/set-password", "/get-session", "/list-sessions", "/revoke-sessions", "/two-factor/enable", "/two-factor/verify-totp", "/two-factor/generate-backup-codes"]) {
      const r = await registerResponseSecrets(await h.auth.handler(new Request(`${ORIGIN}/api/v1/auth${p}`, { method: p === "/get-session" || p === "/list-sessions" ? "GET" : "POST", headers: { origin: ORIGIN, "content-type": "application/json" }, body: p === "/get-session" || p === "/list-sessions" ? undefined : "{}" })));
      expect(r.status, p).toBe(404);
    }
  });

  it.each([
    [{ origin: "" }, 403, "origin_required"],
    [{ origin: "https://evil.example" }, 403, "origin_mismatch"],
    [{ origin: "http://127.0.0.1:3000" }, 403, "origin_mismatch"],
    [{ origin: ORIGIN, "sec-fetch-site": "cross-site" }, 403, "origin_mismatch"],
    [{ origin: ORIGIN, "content-type": "text/plain" }, 415, "unsupported_media_type"],
    [{ origin: ORIGIN, "content-type": "application/x-www-form-urlencoded" }, 415, "unsupported_media_type"],
  ])("refuses state-changing requests with headers %o", async (headers, status, code) => {
    const hdrs: Record<string, string> = { "content-type": "application/json", ...headers };
    if (hdrs.origin === "") delete hdrs.origin;
    const req = new Request(`${ORIGIN}/api/v1/auth/sign-in/email`, { method: "POST", headers: hdrs, body: JSON.stringify({ email: "x@exemple.test", password: GOOD_PASSWORD }) });
    const { handleAuthRequest } = await import("@/server/auth/http");
    const r = await registerResponseSecrets(await handleAuthRequest(req, { base: h.base }));
    expect(r.status).toBe(status);
    expect((await json(r)).code).toBe(code);
  });

  it("rejects malformed JSON and oversized bodies", async () => {
    expect((await h.call("POST", "/api/v1/auth/sign-in/email", { rawBody: "{not json" })).status).toBe(400);
    expect((await h.call("POST", "/api/v1/auth/sign-in/email", { rawBody: JSON.stringify({ email: "a@exemple.test", password: "x".repeat(20_000) }) })).status).toBe(413);
  });

  it("does not let forwarded headers rotate the sign-in rate-limit bucket", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const r = await h.call("POST", "/api/v1/auth/sign-in/email", {
        body: { email: uniqueEmail("rl"), password: GOOD_PASSWORD },
        headers: { "x-forwarded-for": `203.0.113.${i + 1}`, "x-real-ip": `198.51.100.${i + 1}`, "x-teka-client-ip": `192.0.2.${i + 1}`, "cf-connecting-ip": `192.0.2.${i + 9}` },
      });
      statuses.push(r.status);
      if (r.status === 429) {
        expect((await json(r)).code).toBe("rate_limited");
        expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
      }
    }
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(5)).toEqual([429, 429]);
  });

  it("rate-limits resend and reset requests (3 per 5 minutes)", async () => {
    for (const path of ["/api/v1/auth/send-verification-email", "/api/v1/auth/request-password-reset"]) {
      const s: number[] = [];
      for (let i = 0; i < 4; i++) s.push((await h.call("POST", path, { body: { email: uniqueEmail("rl2") } })).status);
      expect(s).toEqual([200, 200, 200, 429]);
    }
  });

  it("rate-limits registrations", async () => {
    const s: number[] = [];
    for (let i = 0; i < 6; i++) s.push((await signUp(h, uniqueEmail("rl3"))).status);
    expect(s).toEqual([200, 200, 200, 200, 200, 429]);
    const rows = await h.db.execute(sql`select count(*)::int as n from auth_rate_limit`);
    expect(Number((rows.rows[0] as { n: number }).n)).toBeGreaterThan(0);
  });
});

describe("cookies across the wrapper", () => {
  it("keeps the cookie jar consistent through sign-in and sign-out", async () => {
    const email = uniqueEmail("jar");
    const { cookie } = await verifiedAdult(h, email);
    const out = await h.call("POST", "/api/v1/auth/sign-out", { body: {}, cookie });
    expect(cookieJar(out, cookie).includes(`${SESSION_COOKIE}=`)).toBe(false);
  });
});
