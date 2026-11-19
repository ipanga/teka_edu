/**
 * OVH production readiness (QA #7, owner directive 2026-11-19): the production ingress gate.
 * - productionIngress: the exact trust rule (proof + cloudflared last hop + public client hop) and every refusal reason;
 * - ingressRefusal / privateProbeOnly: the shared fixed refusal and the private-only readiness rule;
 * - src/proxy.ts: in production an untrusted page, prefetch or /api/v1 request is refused BEFORE any session lookup;
 *   outside production the newly matched API / prefetch requests pass through untouched (the earlier behaviour);
 * - /api/health/ready: 404 through the edge in production, before the database probe.
 * The database-backed proof (no row, mail or rate-limit write) is tests/integration/production-ingress.test.ts.
 */
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

const PROOF = "edge_" + "p".repeat(43);
const DIGEST = createHash("sha256").update(PROOF, "utf8").digest();
const state = vi.hoisted((): { env: unknown } => ({ env: null }));

vi.mock("@/server/config/env", () => ({ getEnv: () => state.env }));
vi.mock("@/server/actor/actor", () => ({ resolveIdentity: vi.fn(() => Promise.resolve({ resolution: { kind: "denied", code: "unauthenticated" }, setCookies: [] })) }));
vi.mock("@/server/auth/instance", () => ({ getAuth: vi.fn(() => ({})) }));
vi.mock("@/server/db/client", () => ({ getDb: vi.fn(() => ({})) }));
vi.mock("@/server/health", () => ({ checkReadiness: vi.fn(() => Promise.resolve(true)), releaseSha: () => "f".repeat(40) }));

const { productionIngress, isPublicClientAddress, normaliseClientAddress, PRODUCTION_EDGE } = await import("@/server/config/production");
const { ingressRefusal, privateProbeOnly } = await import("@/server/http/ingress");
const { proxy, config } = await import("@/proxy");
const actor = await import("@/server/actor/actor");
const health = await import("@/server/health");
const ready = await import("@/app/api/health/ready/route");

const PRODUCTION_ENV = { production: { edgeProofDigest: DIGEST }, secureCookies: true, appOrigin: "https://edu.tootiye.com", appUrl: new URL("https://edu.tootiye.com"), tekaEnv: "production" };
const LOCAL_ENV = { production: undefined, secureCookies: false, appOrigin: "http://localhost:3000", appUrl: new URL("http://localhost:3000"), tekaEnv: "local" };
const TRUSTED = { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "203.0.113.7, 172.30.10.3" };
const h = (o: Record<string, string>) => new Headers(o);

let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(actor.resolveIdentity).mockClear();
  vi.mocked(health.checkReadiness).mockClear();
  state.env = null;
});

describe("productionIngress (pure trust rule)", () => {
  it("trusts only proof + cloudflared last hop + a public client hop; buckets IPv6 per /64", () => {
    expect(productionIngress(h(TRUSTED), DIGEST)).toEqual({ trusted: true, bucket: "203.0.113.7" });
    expect(productionIngress(h({ ...TRUSTED, "x-forwarded-for": "9.9.9.9, 198.51.100.4, 172.30.10.3" }), DIGEST)).toEqual({ trusted: true, bucket: "198.51.100.4" });
    expect(productionIngress(h({ ...TRUSTED, "x-forwarded-for": "2001:db8:1:2:3:4:5:6, 172.30.10.3" }), DIGEST)).toEqual({ trusted: true, bucket: "2001:db8:1:2::" });
  });

  it.each([
    ["proof_missing", {}],
    ["proof_missing", { "x-forwarded-for": "203.0.113.7, 172.30.10.3" }],
    ["proof_missing", { [PRODUCTION_EDGE.proofHeader]: "" }],
    ["proof_invalid", { [PRODUCTION_EDGE.proofHeader]: "edge_" + "x".repeat(43), "x-forwarded-for": "203.0.113.7, 172.30.10.3" }],
    ["proof_invalid", { [PRODUCTION_EDGE.proofHeader]: PROOF + "x", "x-forwarded-for": "203.0.113.7, 172.30.10.3" }],
    ["proof_invalid", { [PRODUCTION_EDGE.proofHeader]: "p".repeat(600), "x-forwarded-for": "203.0.113.7, 172.30.10.3" }],
    ["chain_missing", { [PRODUCTION_EDGE.proofHeader]: PROOF }],
    ["chain_untrusted", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "203.0.113.7" }],
    ["chain_untrusted", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "203.0.113.7, 172.30.10.4" }],
    ["chain_untrusted", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "172.30.10.3, 203.0.113.7" }],
    ["chain_untrusted", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "1.1.1.1, ".repeat(300) + "172.30.10.3" }],
    ["client_invalid", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": ", 172.30.10.3" }],
    ["client_invalid", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "not-an-ip, 172.30.10.3" }],
    ["client_invalid", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "172.30.10.3, 172.30.10.3" }],
    ["client_invalid", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "10.20.0.2, 172.30.10.3" }],
    ["client_invalid", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "127.0.0.1, 172.30.10.3" }],
    ["client_invalid", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "::ffff:192.168.1.4, 172.30.10.3" }],
    ["client_invalid", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "::1, 172.30.10.3" }],
    ["client_invalid", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "fd12:3456::1, 172.30.10.3" }],
    ["client_invalid", { [PRODUCTION_EDGE.proofHeader]: PROOF, "x-forwarded-for": "fe80::1, 172.30.10.3" }],
  ])("refuses (%s)", (reason, headers) => {
    expect(productionIngress(h(headers as Record<string, string>), DIGEST)).toEqual({ trusted: false, reason });
  });

  it("classifies public and internal addresses", () => {
    for (const a of ["203.0.113.7", "198.51.100.1", "8.8.8.8", "100.63.255.255", "172.32.0.1", "2001:db8:1:2::", "2a01:cb00:1:2::"]) {
      expect([a, isPublicClientAddress(a)]).toEqual([a, true]);
    }
    for (const raw of ["0.1.2.3", "10.0.0.1", "127.0.0.1", "100.64.0.1", "100.127.1.1", "169.254.1.1", "172.16.0.1", "172.31.255.255", "192.168.0.1", "224.0.0.1", "255.255.255.255", "::", "::1", "fc00::1", "fdff::1", "fe80::1", "ff02::1"]) {
      const n = normaliseClientAddress(raw);
      expect([raw, n !== null && isPublicClientAddress(n)]).toEqual([raw, false]);
    }
  });
});

describe("ingressRefusal and privateProbeOnly", () => {
  it("is a no-op without a production configuration (local / test / ci)", () => {
    expect(ingressRefusal(h({}), undefined, "api")).toBeNull();
    expect(privateProbeOnly(h({ [PRODUCTION_EDGE.proofHeader]: "x", "x-forwarded-for": "203.0.113.7, 172.30.10.3" }), undefined)).toBe(true);
  });

  it("refuses an untrusted production request with the shared fixed 403 and one safe log line", async () => {
    const res = ingressRefusal(h({ "x-forwarded-for": "203.0.113.99, 172.30.10.3", cookie: "teka_session=abc" }), { edgeProofDigest: DIGEST }, "api");
    expect(res?.status).toBe(403);
    expect(((await res!.json()) as { code: string }).code).toBe("forbidden");
    expect(res?.headers.get("cache-control")).toContain("no-store");
    expect(res?.headers.getSetCookie()).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith("[ingress] refused area=api reason=proof_missing");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("203.0.113.99");
    expect(ingressRefusal(h(TRUSTED), { edgeProofDigest: DIGEST }, "api")).toBeNull();
  });

  it("answers readiness privately only in production", () => {
    const prod = { edgeProofDigest: DIGEST };
    expect(privateProbeOnly(h({}), prod)).toBe(true);
    for (const local of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) expect(privateProbeOnly(h({ "x-forwarded-for": local }), prod)).toBe(true);
    expect(privateProbeOnly(h(TRUSTED), prod)).toBe(false);
    expect(privateProbeOnly(h({ [PRODUCTION_EDGE.proofHeader]: "wrong" }), prod)).toBe(false);
    expect(privateProbeOnly(h({ "x-forwarded-for": "172.30.10.7" }), prod)).toBe(false);
    expect(privateProbeOnly(h({ "x-forwarded-for": "127.0.0.1, 172.30.10.3" }), prod)).toBe(false);
  });
});

const req = (path: string, headers: Record<string, string> = {}, method = "GET") => new NextRequest(new URL(path, "https://edu.tootiye.com"), { method, headers });

describe("src/proxy.ts production ingress gate", () => {
  it("keeps the earlier page matcher entry byte-for-byte and adds only the API / prefetch entries", () => {
    expect(config.matcher[0]).toEqual({
      source: "/((?!api/|_next/static|_next/image|media/|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    });
    expect(config.matcher.slice(1)).toEqual([
      { source: "/((?!api/|_next/static|_next/image|media/|favicon.ico).*)", has: [{ type: "header", key: "next-router-prefetch" }] },
      { source: "/((?!api/|_next/static|_next/image|media/|favicon.ico).*)", has: [{ type: "header", key: "purpose", value: "prefetch" }] },
      { source: "/api/v1/:path*" },
    ]);
  });

  it.each([
    ["a protected page", "/app", {}],
    ["a staff page", "/admin", {}],
    ["a public page", "/", {}],
    ["a page prefetch", "/app", { "next-router-prefetch": "1" }],
    ["an API route", "/api/v1/me", {}],
    ["an auth route with a forged chain", "/api/v1/auth/sign-in/email", { "x-forwarded-for": "203.0.113.7, 172.30.10.3" }],
    ["a page with a wrong proof", "/app", { [PRODUCTION_EDGE.proofHeader]: "edge_wrong_" + "x".repeat(40), "x-forwarded-for": "203.0.113.7, 172.30.10.3" }],
  ])("production: refuses %s before any session lookup", async (_label, path, headers) => {
    state.env = PRODUCTION_ENV;
    const res = await proxy(req(path, headers));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("forbidden");
    expect(res.headers.getSetCookie()).toHaveLength(0);
    expect(actor.resolveIdentity).not.toHaveBeenCalled();
  });

  it("production: a trusted request proceeds (API untouched; protected page reaches the session lookup)", async () => {
    state.env = PRODUCTION_ENV;
    const api = await proxy(req("/api/v1/me", TRUSTED));
    expect(api.headers.get("x-middleware-next")).toBe("1");
    expect(api.headers.get("content-security-policy")).toBeNull();
    const page = await proxy(req("/app", TRUSTED));
    expect(actor.resolveIdentity).toHaveBeenCalledTimes(1);
    expect(page.status).toBe(303);
  });

  it("outside production the newly matched API and prefetch requests pass through untouched, with no lookup", async () => {
    state.env = LOCAL_ENV;
    for (const r of [req("/api/v1/me"), req("/api/v1/auth/sign-in/email", {}, "POST"), req("/app", { "next-router-prefetch": "1" }), req("/app", { purpose: "prefetch" })]) {
      const res = await proxy(r);
      expect(res.headers.get("x-middleware-next")).toBe("1");
      expect(res.headers.get("content-security-policy")).toBeNull();
      expect(res.headers.get("x-middleware-override-headers")).toBeNull();
      expect(res.headers.get("strict-transport-security")).toBeNull();
    }
    expect(actor.resolveIdentity).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("/api/health/ready privacy", () => {
  it("production: 404 through the edge, before the database probe; 200 for the private loopback probe", async () => {
    state.env = PRODUCTION_ENV;
    const viaEdge = await ready.GET(new Request("http://127.0.0.1:3000/api/health/ready", { headers: TRUSTED }));
    expect(viaEdge.status).toBe(404);
    expect(health.checkReadiness).not.toHaveBeenCalled();
    const direct = await ready.GET(new Request("http://127.0.0.1:3000/api/health/ready", { headers: { "x-forwarded-for": "127.0.0.1" } }));
    expect(direct.status).toBe(200);
    expect(await direct.json()).toEqual({ status: "ready", release: "f".repeat(40) });
  });

  it("outside production the readiness route is unchanged", async () => {
    state.env = LOCAL_ENV;
    const res = await ready.GET(new Request("http://localhost:3000/api/health/ready", { headers: TRUSTED }));
    expect(res.status).toBe(200);
  });
});
