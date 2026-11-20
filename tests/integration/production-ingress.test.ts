/**
 * OVH production readiness (QA #7, owner directive 2026-11-19): the production ingress gate of the rate-limited
 * authentication surface, on REAL PostgreSQL 17 (disposable database) with the real Better Auth wrapper.
 *
 * handleAuthRequest is driven with the PRODUCTION ingress decision (src/server/config/production.ts productionIngress)
 * over a fictional edge-proof value. An untrusted request (missing / malformed / wrong proof, missing or spoofed chain,
 * an internal client hop) must be refused with the shared fixed 403 BEFORE anything happens: no user, session,
 * verification, rate-limit, audit or outbox row, no mail, no cookie, no transaction. A trusted request behaves exactly
 * like the local surface, rate-limited on the client address it carries. Counts are read with the database's own
 * fixture superuser (this disposable database only). Mail goes to the harness's recording mailer.
 */
import { createHash } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { handleAuthRequest, rateBucketLockLabel } from "@/server/auth/http";
import { productionIngress, PRODUCTION_EDGE } from "@/server/config/production";
import { createHarness, GOOD_PASSWORD, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { SIGN_UP_CONSENT, resetRateLimits } from "./helpers/flows";
import { createTestDb, type TestDb } from "./helpers/test-db";

const PROOF = "edge_" + "p".repeat(43);
const DIGEST = createHash("sha256").update(PROOF, "utf8").digest();
const ingress = (h: Headers) => productionIngress(h, DIGEST);
const TRUSTED = { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "203.0.113.7, 172.30.10.3" };

let t: TestDb;
let h: Harness;
beforeAll(async () => {
  t = await createTestDb("ingress");
  h = createHarness(t);
});
afterAll(async () => t?.drop());
beforeEach(async () => resetRateLimits(h));

type Counts = Record<"users" | "sessions" | "verifications" | "rate" | "audit" | "outbox", number>;
async function counts(): Promise<Counts> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  try {
    const r = await c.query<Counts>(`select
      (select count(*)::int from auth_user) as users, (select count(*)::int from auth_session) as sessions,
      (select count(*)::int from auth_verification) as verifications, (select count(*)::int from auth_rate_limit) as rate,
      (select count(*)::int from audit_event) as audit, (select count(*)::int from mail_outbox) as outbox`);
    return r.rows[0]!;
  } finally {
    await c.end();
  }
}

function request(path: string, headers: Record<string, string>, body?: unknown, method = "POST"): Request {
  const hd = new Headers(headers);
  if (method !== "GET") {
    hd.set("origin", ORIGIN);
    hd.set("content-type", "application/json");
  }
  return new Request(ORIGIN + path, { method, headers: hd, body: body === undefined ? undefined : JSON.stringify(body) });
}

const UNTRUSTED: [string, Record<string, string>][] = [
  ["no proof, no chain (a direct request from a container on the shared networks)", {}],
  ["no proof, a forged edge-shaped chain", { "x-forwarded-for": "203.0.113.7, 172.30.10.3", "cf-connecting-ip": "203.0.113.7" }],
  ["an empty proof", { [PRODUCTION_EDGE.proofHeader]: "", "x-forwarded-for": "203.0.113.7, 172.30.10.3" }],
  ["a wrong proof", { [PRODUCTION_EDGE.proofHeader]: "edge_" + "x".repeat(43), "x-forwarded-for": "203.0.113.7, 172.30.10.3" }],
  ["an oversized proof", { [PRODUCTION_EDGE.proofHeader]: "p".repeat(600), "x-forwarded-for": "203.0.113.7, 172.30.10.3" }],
  ["a valid proof without a chain", { [PRODUCTION_EDGE.proofHeader]: PROOF }],
  ["a valid proof, one hop only", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "203.0.113.7" }],
  ["a valid proof, last hop not cloudflared", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "203.0.113.7, 172.30.10.9" }],
  ["a valid proof, an internal client hop", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "172.30.10.5, 172.30.10.3" }],
  ["a valid proof, a loopback client hop", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "127.0.0.1, 172.30.10.3" }],
  ["a valid proof, a garbage client hop", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "not-an-ip, 172.30.10.3" }],
];

describe("production ingress gate on the authentication surface (real PostgreSQL)", () => {
  it.each(UNTRUSTED)("refuses before any database, rate-limit, audit or mail activity: %s", async (_label, headers) => {
    const email = uniqueEmail("ingress");
    const before = await counts();
    const sent = h.mailer.sent.length;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    // A base whose database and mailer throw on ANY use: the refusal must not reach them.
    const poisoned = new Proxy(h.base, {
      get(target, key, receiver) {
        if (key === "db" || key === "mailer") throw new Error("ingress refusal touched " + String(key));
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    try {
      for (const [path, body] of [
        ["/api/v1/auth/sign-up/email", { email, password: GOOD_PASSWORD, consent: SIGN_UP_CONSENT }],
        ["/api/v1/auth/sign-in/email", { email, password: GOOD_PASSWORD }],
        ["/api/v1/auth/request-password-reset", { email }],
        ["/api/v1/auth/send-verification-email", { email }],
      ] as const) {
        const res = await handleAuthRequest(request(path, headers, body), { base: poisoned, ingress });
        expect(res.status).toBe(403);
        const j = (await res.json()) as Record<string, unknown>;
        expect(j.code).toBe("forbidden");
        expect(res.headers.getSetCookie()).toHaveLength(0);
        expect(res.headers.get("cache-control")).toContain("no-store");
        expect(JSON.stringify(j)).not.toContain(email);
      }
      const verify = await handleAuthRequest(request("/api/v1/auth/verify-email?token=" + "a".repeat(32), headers, undefined, "GET"), { base: poisoned, ingress });
      expect(verify.status).toBe(403);
      // One safe line per refusal: area and reason word only, never a header value or address.
      for (const call of warn.mock.calls) {
        const line = String(call[0]);
        expect(line).toMatch(/^\[ingress\] refused area=auth reason=(proof_missing|proof_invalid|chain_missing|chain_untrusted|client_invalid)$/);
      }
      expect(warn).toHaveBeenCalledTimes(5);
    } finally {
      warn.mockRestore();
    }
    expect(await counts()).toEqual(before);
    expect(h.mailer.sent.length).toBe(sent);
  });

  it("a trusted request registers exactly as before and is rate-limited on its own client bucket", async () => {
    const email = uniqueEmail("trusted");
    const before = await counts();
    const res = await handleAuthRequest(request("/api/v1/auth/sign-up/email", TRUSTED, { email, password: GOOD_PASSWORD, consent: SIGN_UP_CONSENT }), { base: h.base, ingress });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "accepted" });
    const after = await counts();
    expect(after.users).toBe(before.users + 1);
    expect(after.rate).toBeGreaterThan(before.rate);
    expect(h.mailer.sent.filter((m) => m.to === email && m.kind === "verification")).toHaveLength(1);
  });

  it("separates trusted clients: one client's exhausted bucket does not block another; untrusted never consumes one", async () => {
    const other = { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "198.51.100.23, 172.30.10.3" };
    let limited = 0;
    for (let i = 0; i < 40 && limited === 0; i++) {
      const r = await handleAuthRequest(request("/api/v1/auth/request-password-reset", TRUSTED, { email: uniqueEmail("rl") }), { base: h.base, ingress });
      if (r.status === 429) limited = i;
    }
    expect(limited).toBeGreaterThan(0);
    const fromOther = await handleAuthRequest(request("/api/v1/auth/request-password-reset", other, { email: uniqueEmail("rl2") }), { base: h.base, ingress });
    expect(fromOther.status).toBe(200);
    const rateBefore = (await counts()).rate;
    const untrusted = await handleAuthRequest(request("/api/v1/auth/request-password-reset", {}, { email: uniqueEmail("rl3") }), { base: h.base, ingress });
    expect(untrusted.status).toBe(403);
    expect((await counts()).rate).toBe(rateBefore);
  });

  it("without an ingress decision (local / test / ci) the fixed local bucket is used exactly as before", async () => {
    expect(rateBucketLockLabel("/sign-up/email")).toBe("teka.auth-rate:127.0.0.1|/sign-up/email");
    const res = await handleAuthRequest(request("/api/v1/auth/sign-up/email", {}, { email: uniqueEmail("local"), password: GOOD_PASSWORD, consent: SIGN_UP_CONSENT }), { base: h.base });
    expect(res.status).toBe(200);
  });
});
