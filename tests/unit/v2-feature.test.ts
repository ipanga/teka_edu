/**
 * TEKA-V2-P02-C1: the inactive V2 foundations boundary.
 * - canUseV2Foundations: false by default, false in production even with the flag, false on an incompatible database
 *   target, false on absent / malformed flags; true only for the fixture flag in test/ci on a disposable local database;
 *   never throws, never logs.
 * - GET /api/v2/foundation: disabled → no-store JSON 404 with no identity, auth, database, route-plumbing or catalog
 *   readiness call; enabled → the existing withActor boundary, then v2CatalogReadiness (TEKA-V2-P02-C2) on withActor's
 *   request transaction, readiness metadata only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ACTOR = vi.hoisted(() => ({ userId: "00000000-0000-4000-8000-000000000001", email: "parent@example.test", memberships: [] }));
/** Sentinel request-context transaction handed by the mocked withActor; the route must pass exactly this to the read. */
const TX = vi.hoisted(() => ({ sentinel: "request-context-tx" }));

vi.mock("@/server/http/route", () => ({
  withActor: vi.fn((_req: Request, fn: (actor: unknown, ctx: unknown) => Promise<Response>) => fn(ACTOR, { tx: TX, requestId: "req-1" })),
}));
vi.mock("@/server/v2/application/lookup", () => ({
  v2CatalogReadiness: vi.fn(() => Promise.resolve({ version: null, ready: false })),
}));
vi.mock("@/server/actor/actor", () => ({ resolveIdentity: vi.fn(), loadActor: vi.fn(), DENIAL_STATUS: {} }));
vi.mock("@/server/auth/instance", () => ({ getAuth: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDb: vi.fn() }));
vi.mock("@/server/config/env", () => ({ getEnv: vi.fn() }));

const { canUseV2Foundations, v2FoundationProbe } = await import("@/server/v2/feature");
const routeModule = await import("@/server/http/route");
const actor = await import("@/server/actor/actor");
const auth = await import("@/server/auth/instance");
const db = await import("@/server/db/client");
const config = await import("@/server/config/env");
const lookup = await import("@/server/v2/application/lookup");
const foundation = await import("@/app/api/v2/foundation/route");

const DISPOSABLE = "postgres://teka_app:x@127.0.0.1:5433/teka_test_v2abc1";
const ENABLED = { TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "test", DATABASE_URL: DISPOSABLE };
const URL_ = "http://localhost:3000/api/v2/foundation";

const logs = ["log", "info", "warn", "error", "debug"] as const;
const spyConsole = () => logs.map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
let consoleSpies: ReturnType<typeof spyConsole> = [];
beforeEach(() => {
  consoleSpies = spyConsole();
});
afterEach(() => {
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const f of [routeModule.withActor, actor.resolveIdentity, actor.loadActor, auth.getAuth, db.getDb, config.getEnv, lookup.v2CatalogReadiness]) vi.mocked(f).mockClear();
});

describe("canUseV2Foundations", () => {
  it("is enabled only for the fixture flag in test/ci on a verified disposable local database", () => {
    expect(canUseV2Foundations(ENABLED)).toBe(true);
    expect(canUseV2Foundations({ ...ENABLED, TEKA_ENV: "ci" })).toBe(true);
    expect(canUseV2Foundations({ ...ENABLED, DATABASE_URL: "postgresql://teka_app:x@localhost:5432/teka_e2e_abcdef" })).toBe(true);
  });

  it("is false by default (empty env, and the unit runner's own process.env)", () => {
    expect(canUseV2Foundations({})).toBe(false);
    vi.stubEnv("TEKA_V2_FOUNDATION", undefined);
    expect(canUseV2Foundations()).toBe(false);
  });

  it("is false in production even with the flag and any database setting", () => {
    expect(canUseV2Foundations({ ...ENABLED, TEKA_ENV: "production" })).toBe(false);
    expect(canUseV2Foundations({ TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "production" })).toBe(false);
  });

  it.each([
    ["local env", { ...ENABLED, TEKA_ENV: "local" }],
    ["absent env", { TEKA_V2_FOUNDATION: "fixture", DATABASE_URL: DISPOSABLE }],
    ["staging env", { ...ENABLED, TEKA_ENV: "staging" }],
    ["padded env", { ...ENABLED, TEKA_ENV: " test" }],
  ])("is false outside test/ci (%s)", (_label, env) => {
    expect(canUseV2Foundations(env)).toBe(false);
  });

  it.each([
    ["absent", undefined],
    ["empty", ""],
    ["on", "on"],
    ["true", "true"],
    ["1", "1"],
    ["upper case", "FIXTURE"],
    ["padded", " fixture"],
    ["trailing newline", "fixture\n"],
    ["production", "production"],
    ["canonical", "canonical"],
  ])("is false for an absent or invalid flag (%s)", (_label, flag) => {
    expect(canUseV2Foundations({ ...ENABLED, TEKA_V2_FOUNDATION: flag })).toBe(false);
  });

  it.each([
    ["absent", undefined],
    ["empty", ""],
    ["dev database", "postgres://teka_app:x@127.0.0.1:5432/teka_dev"],
    ["ci database", "postgres://teka_app:x@127.0.0.1:5432/teka_ci"],
    ["production name", "postgres://teka_app:x@127.0.0.1:5432/teka_production"],
    ["maintenance database", "postgres://teka_app:x@127.0.0.1:5432/postgres"],
    ["remote host", "postgres://teka_app:x@db.example.org:5432/teka_test_v2abc1"],
    ["public address", "postgres://teka_app:x@51.222.220.79:5432/teka_test_v2abc1"],
    ["query override", `${DISPOSABLE}?host=192.0.2.55`],
    ["fragment", `${DISPOSABLE}#x`],
    ["short suffix", "postgres://teka_app:x@127.0.0.1:5432/teka_test_ab"],
    ["other protocol", "mysql://teka_app:x@127.0.0.1:5432/teka_test_v2abc1"],
    ["malformed", "not a url"],
  ])("is false for an incompatible database target (%s)", (_label, url) => {
    expect(canUseV2Foundations({ ...ENABLED, DATABASE_URL: url })).toBe(false);
  });

  it("never throws on a malformed environment object", () => {
    const throwing = new Proxy({}, { get: () => { throw new Error("boom"); } }) as Record<string, string>;
    expect(() => canUseV2Foundations(throwing)).not.toThrow();
    expect(canUseV2Foundations(throwing)).toBe(false);
    expect(canUseV2Foundations(null as unknown as Record<string, string>)).toBe(false);
    expect(canUseV2Foundations("fixture" as unknown as Record<string, string>)).toBe(false);
  });

  it("reads process.env when called without an argument", () => {
    for (const [k, v] of Object.entries(ENABLED)) vi.stubEnv(k, v);
    expect(canUseV2Foundations()).toBe(true);
    vi.stubEnv("TEKA_ENV", "production");
    expect(canUseV2Foundations()).toBe(false);
  });
});

function expectNoStore(res: Response): void {
  expect(res.headers.get("cache-control")).toBe("no-store, max-age=0");
  expect(res.headers.get("pragma")).toBe("no-cache");
}

function expectUntouched(): void {
  expect(routeModule.withActor).not.toHaveBeenCalled();
  expect(actor.resolveIdentity).not.toHaveBeenCalled();
  expect(actor.loadActor).not.toHaveBeenCalled();
  expect(auth.getAuth).not.toHaveBeenCalled();
  expect(db.getDb).not.toHaveBeenCalled();
  expect(config.getEnv).not.toHaveBeenCalled();
  expect(lookup.v2CatalogReadiness).not.toHaveBeenCalled();
}

describe("v2FoundationProbe", () => {
  it("defaults to not ready with no version", () => {
    expect(v2FoundationProbe()).toEqual({ capability: "v2_foundation", probeVersion: 1, mode: "fixture", catalog: { version: null, ready: false } });
  });

  it("copies only version and ready, and is never ready without a version", () => {
    expect(v2FoundationProbe({ version: "fixture-r1", ready: true }).catalog).toEqual({ version: "fixture-r1", ready: true });
    expect(v2FoundationProbe({ version: "fixture-r1", ready: false }).catalog).toEqual({ version: "fixture-r1", ready: false });
    expect(v2FoundationProbe({ version: null, ready: true }).catalog).toEqual({ version: null, ready: false });
    const extra = { version: "fixture-r1", ready: true, householdId: "h", tx: TX } as unknown as { version: string; ready: boolean };
    expect(v2FoundationProbe(extra).catalog).toEqual({ version: "fixture-r1", ready: true });
  });
});

describe("GET /api/v2/foundation", () => {
  it("is a route-segment dynamic handler", () => {
    expect(foundation.dynamic).toBe("force-dynamic");
  });

  it.each([
    ["default", {}],
    ["production with flag", { ...ENABLED, TEKA_ENV: "production" }],
    ["non-disposable database", { ...ENABLED, DATABASE_URL: "postgres://teka_app:x@127.0.0.1:5432/teka_dev" }],
    ["invalid flag", { ...ENABLED, TEKA_V2_FOUNDATION: "on" }],
  ])("disabled (%s): no-store JSON 404 before any actor, auth or database work", async (_label, env) => {
    vi.stubEnv("TEKA_V2_FOUNDATION", undefined);
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const res = await foundation.GET(new Request(URL_, { headers: { cookie: "teka.session_token=x" } }));
    expect(res.status).toBe(404);
    expectNoStore(res);
    expect(res.headers.get("content-type")).toBe("application/problem+json; charset=utf-8");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await res.json()).toMatchObject({ status: 404, code: "not_found" });
    for (const m of [foundation.POST, foundation.PUT, foundation.PATCH, foundation.DELETE]) {
      const other = m();
      expect(other.status).toBe(404);
      expectNoStore(other);
    }
    expectUntouched();
  });

  it("enabled: goes through the existing withActor boundary and reads catalog readiness on its transaction (not ready)", async () => {
    for (const [k, v] of Object.entries(ENABLED)) vi.stubEnv(k, v);
    const req = new Request(URL_);
    const res = await foundation.GET(req);
    expect(routeModule.withActor).toHaveBeenCalledTimes(1);
    expect(vi.mocked(routeModule.withActor).mock.calls[0]?.[0]).toBe(req);
    expect(lookup.v2CatalogReadiness).toHaveBeenCalledTimes(1);
    expect(vi.mocked(lookup.v2CatalogReadiness).mock.calls[0]?.[0]).toBe(TX);
    expect(res.status).toBe(200);
    expectNoStore(res);
    const body: unknown = await res.json();
    expect(body).toEqual(v2FoundationProbe());
    expect(body).toEqual({ capability: "v2_foundation", probeVersion: 1, mode: "fixture", catalog: { version: null, ready: false } });
    const text = JSON.stringify(body);
    expect(text).not.toContain(ACTOR.userId);
    expect(text).not.toContain(ACTOR.email);
  });

  it("enabled: reports the published release pointer returned by v2CatalogReadiness", async () => {
    for (const [k, v] of Object.entries(ENABLED)) vi.stubEnv(k, v);
    vi.mocked(lookup.v2CatalogReadiness).mockResolvedValueOnce({ version: "fixture-v2-r1", ready: true });
    const res = await foundation.GET(new Request(URL_));
    expect(res.status).toBe(200);
    expectNoStore(res);
    expect(vi.mocked(lookup.v2CatalogReadiness).mock.calls[0]?.[0]).toBe(TX);
    const body: unknown = await res.json();
    expect(body).toEqual({ capability: "v2_foundation", probeVersion: 1, mode: "fixture", catalog: { version: "fixture-v2-r1", ready: true } });
    const text = JSON.stringify(body);
    expect(text).not.toContain(ACTOR.userId);
    expect(text).not.toContain(TX.sentinel);
  });

  it("enabled: the actor boundary's refusal is returned unchanged (no V2 payload, no catalog read)", async () => {
    for (const [k, v] of Object.entries(ENABLED)) vi.stubEnv(k, v);
    const { problem } = await import("@/server/http/problem");
    vi.mocked(routeModule.withActor).mockImplementationOnce(() => Promise.resolve(problem(401, "unauthenticated")));
    const res = await foundation.GET(new Request(URL_));
    expect(res.status).toBe(401);
    expectNoStore(res);
    expect(await res.json()).toMatchObject({ code: "unauthenticated" });
    expect(lookup.v2CatalogReadiness).not.toHaveBeenCalled();
  });

  it("enabled: other methods answer 405 without touching the actor boundary", () => {
    for (const [k, v] of Object.entries(ENABLED)) vi.stubEnv(k, v);
    const res = foundation.POST();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
    expectNoStore(res);
    expectUntouched();
  });
});
