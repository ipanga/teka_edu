/**
 * Phase 3B.3 native surface (note §8): the pinned two-factor plugin is registered for its
 * schema only. Every plugin endpoint is 404 over HTTP (wrapper allowlist + disabledPaths);
 * DIRECT server-side calls of native/plugin endpoints (which bypass disabledPaths and the
 * router) never yield a usable session or assurance: the session hook refuses every
 * creation without the wrapper's request scope (fail closed), the plugin table refuses a
 * pending row (CHECK verified), the runtime role cannot delete a factor. A static
 * inventory pins the only direct call sites in the application source.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cookieJar, createHarness, GOOD_PASSWORD, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { resetRateLimits, resolutionFor, verifiedAdult } from "./helpers/flows";
import { enrol, mfaSignIn, staffAdult, storedBankOf } from "./helpers/mfa";
import { registerResponseSecrets, same } from "./helpers/secrets";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
beforeAll(async () => {
  t = await createTestDb("native");
  h = createHarness(t);
  await enrol(h, await staffAdult(h, t, "native.anchor"));
});
afterAll(async () => t?.drop());
beforeEach(async () => resetRateLimits(h));

const sessions = async (userId: string) => (await h.db.execute<{ n: number }>(sql`select count(*)::int as n from auth_session where user_id = ${userId}`)).rows[0]!.n;
const hashOf = async (userId: string) => (await t.migratorHandle().db.execute<{ p: string }>(sql`select password as p from auth_account where user_id = ${userId}`)).rows[0]!.p;
type Api = Record<string, (input: unknown) => Promise<unknown>>;
const settle = async (p: Promise<unknown>) => {
  try {
    await p;
    return "resolved";
  } catch (e) {
    return (e as { body?: { code?: string }; code?: string }).body?.code ?? (e as { code?: string }).code ?? "rejected";
  }
};

describe("plugin endpoints over HTTP", () => {
  it("every /two-factor/* endpoint and the server-only issuance answer 404 (wrapper and library router)", async () => {
    const paths = Object.values(h.auth.api as unknown as Record<string, { path?: string }>)
      .map((e) => e?.path)
      .filter((p): p is string => typeof p === "string" && p.startsWith("/two-factor/"));
    expect(paths.length).toBeGreaterThanOrEqual(8);
    for (const p of paths) {
      for (const method of ["GET", "POST"]) {
        expect([p, method, (await h.call(method, `/api/v1/auth${p}`, method === "POST" ? { body: {} } : {})).status]).toEqual([p, method, 404]);
        const direct = await registerResponseSecrets(await h.auth.handler(new Request(`${ORIGIN}/api/v1/auth${p}`, { method, headers: { origin: ORIGIN, "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined })));
        expect([p, method, direct.status]).toEqual([p, method, 404]);
      }
    }
  });
});

describe("direct server-side calls never yield a usable session or assurance", () => {
  it("signInEmail, changePassword and tekaIssueSession called directly (no wrapper scope): refused; nothing changes", async () => {
    const email = uniqueEmail("native.parent");
    const { cookie, actor } = await verifiedAdult(h, email);
    const api = h.auth.api as unknown as Api;
    const hash = await hashOf(actor.userId);
    expect(await settle(api.signInEmail!({ body: { email, password: GOOD_PASSWORD } }))).toBe("TEKA_NO_PASSWORD_PROOF");
    expect(await settle(api.changePassword!({ body: { currentPassword: GOOD_PASSWORD, newPassword: "Une phrase changee sans le wrapper", revokeOtherSessions: true }, headers: new Headers({ cookie }) }))).toBe("TEKA_NO_PASSWORD_PROOF");
    expect((await hashOf(actor.userId)) === hash).toBe(true);
    expect(await settle(api.tekaIssueSession!({ body: { permitId: crypto.randomUUID() } }))).toBe("TEKA_NO_PASSWORD_PROOF");
    expect(await sessions(actor.userId)).toBe(1);
    expect((await resolutionFor(h, cookie)).kind).toBe("actor");
  });

  it("enableTwoFactor directly: the pending (verified=false) row is refused by the database; no factor, no flag, no session", async () => {
    const { cookie, actor } = await verifiedAdult(h, uniqueEmail("native.enable"));
    const api = h.auth.api as unknown as Api;
    expect(await settle(api.enableTwoFactor!({ body: { password: GOOD_PASSWORD }, headers: new Headers({ cookie }) }))).not.toBe("resolved");
    const f = await h.db.execute<{ n: number; e: boolean }>(sql`select (select count(*)::int from auth_two_factor where user_id = ${actor.userId}) as n, two_factor_enabled as e from auth_user where id = ${actor.userId}`);
    expect(f.rows[0]).toEqual({ n: 0, e: false });
    expect(await sessions(actor.userId)).toBe(1);
  });

  it("factor holder: verifyTOTP / verifyBackupCode / disableTwoFactor called directly create no session and cannot remove the factor (qualification intact)", async () => {
    const a = await staffAdult(h, t, "native.staff");
    const { secret, recoveryCodes } = await enrol(h, a);
    const s = await mfaSignIn(h, a.email, secret, 1);
    const cookie = cookieJar(s.res);
    const api = h.auth.api as unknown as Api;
    const headers = new Headers({ cookie });
    const assurance = async () => (await h.db.execute<{ a: string; id: string }>(sql`select teka_assurance as a, id from auth_session where user_id = ${a.userId}`)).rows;
    const before = await assurance();
    expect(await settle(api.verifyTOTP!({ body: { code: "123456" }, headers }))).not.toBe("resolved");
    // Pinned source (backup-codes/index.mjs, verify-two-factor.mjs:100-106): on the SESSION
    // path it consumes one code and returns the EXISTING session (no new session, no
    // assurance change). Unreachable over HTTP (404 above) and never called by Teka (static
    // inventory below): a direct server-side call could only burn a code, never assure.
    // Phase 4 Stage 4.0: the bank is A2 (hash-only), which the plugin cannot even decrypt:
    // the direct call consumes nothing (bank byte-identical) and still assures nothing.
    const bankBefore = await storedBankOf(h, a.userId);
    await settle(api.verifyBackupCode!({ body: { code: recoveryCodes[9]! }, headers }));
    expect(same(await storedBankOf(h, a.userId), bankBefore)).toBe(true);
    expect(await settle(api.disableTwoFactor!({ body: { password: GOOD_PASSWORD }, headers }))).not.toBe("resolved");
    expect(await assurance()).toEqual(before);
    expect(await sessions(a.userId)).toBe(1);
    const q = await t.migratorHandle().db.execute<{ q: boolean }>(sql`select ${a.userId}::uuid in (select teka_qualified_superadmin_ids()) as q`);
    expect(q.rows[0]!.q).toBe(true);
  });
});

describe("static inventory of direct library calls in the application source", () => {
  function sources(dir: string): string[] {
    const out: string[] = [];
    for (const e of readdirSync(dir)) {
      const p = path.join(dir, e);
      if (statSync(p).isDirectory()) out.push(...sources(p));
      else if (/\.tsx?$/.test(p)) out.push(p);
    }
    return out;
  }

  it("auth.api is used only for getSession (identity) and tekaIssueSession (MFA completion); internalAdapter only for the reset pre-lock lookup and the issuance endpoint", () => {
    const api = new Set<string>();
    const internal = new Set<string>();
    for (const f of sources(path.resolve("src"))) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/\bauth\.api\.([A-Za-z]+)/g)) api.add(m[1]!);
      for (const m of text.matchAll(/internalAdapter\.([A-Za-z]+)/g)) internal.add(m[1]!);
    }
    expect([...api].sort()).toEqual(["getSession", "tekaIssueSession"]);
    expect([...internal].sort()).toEqual(["createSession", "findUserById", "findVerificationValue"]);
  });
});
