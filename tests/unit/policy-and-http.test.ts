import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Actor } from "@/server/actor/actor";
import { ALLOWED_AUTH_ROUTES, RATE_BUCKET_FAMILY, rateBucketLockLabel } from "@/server/auth/http";
import { nativeRateKey } from "@/server/auth/rate-storage";
import { DISABLED_NATIVE_PATHS } from "@/server/auth/auth";
import { decideHouseholdRead, decideInitialHousehold, decideStaffArea, roleCoversArea, STAFF_FUNCTIONS_AVAILABLE } from "@/server/authz/policy";
import { checkSameOriginJson, MAX_JSON_BYTES, readBoundedBytes, readJson } from "@/server/http/request";

const actor = (memberships: Actor["memberships"] = [], extra: Partial<Actor> = {}): Actor => ({
  userId: "00000000-0000-4000-8000-000000000001",
  email: "a.parent@exemple.test",
  emailVerified: true,
  status: "active",
  sessionId: "s",
  sessionExpiresAt: new Date(),
  assurance: "password",
  lifetime: "parent_sliding",
  authenticatedAt: new Date(),
  staffRoles: [],
  mfaEnrolled: false,
  memberships,
  ...extra,
});

describe("staff areas (Phase 3B.3: MFA foundation, functions still closed)", () => {
  it("an MFA-verified staff session whose role covers the area gets the safe state, never access; the Superadmin is not the editorial owner", () => {
    const sa = actor([], { assurance: "password_totp", lifetime: "staff_absolute", staffRoles: ["superadmin"], mfaEnrolled: true });
    expect(decideStaffArea({ kind: "identity", identity: sa }, "admin")).toEqual({ allow: false, status: 403, code: "staff_functions_unavailable" });
    expect(decideStaffArea({ kind: "identity", identity: sa }, "pedagogie")).toEqual({ allow: false, status: 403, code: "forbidden" });
    const ed = actor([], { assurance: "password_totp", lifetime: "staff_absolute", staffRoles: ["editorial_owner"], mfaEnrolled: true });
    expect(decideStaffArea({ kind: "actor", actor: ed }, "pedagogie")).toEqual({ allow: false, status: 403, code: "staff_functions_unavailable" });
    expect(decideStaffArea({ kind: "actor", actor: ed }, "admin")).toEqual({ allow: false, status: 403, code: "forbidden" });
    expect(decideStaffArea({ kind: "denied", code: "mfa_required", staffRoles: ["superadmin"] }, "admin")).toEqual({ allow: false, status: 403, code: "mfa_required" });
    expect(decideStaffArea({ kind: "denied", code: "session_expired" }, "admin")).toEqual({ allow: false, status: 401, code: "unauthenticated" });
    // A former staff member with a factor (no grant) is an ordinary adult here.
    const former = actor([], { assurance: "password_totp", mfaEnrolled: true });
    expect(decideStaffArea({ kind: "identity", identity: former }, "admin")).toEqual({ allow: false, status: 403, code: "forbidden" });
  });
});

describe("staff areas (Phase 3A: always closed)", () => {
  it("answers 401 to anonymous, 403 forbidden to parents, 403 mfa_required to staff", () => {
    expect(decideStaffArea({ kind: "denied", code: "unauthenticated" }, "admin")).toMatchObject({ allow: false, status: 401 });
    expect(decideStaffArea({ kind: "actor", actor: actor() }, "admin")).toMatchObject({ allow: false, status: 403, code: "forbidden" });
    // Phase 3B.1: pages and the proxy decide on the identity resolution (same answer).
    expect(decideStaffArea({ kind: "identity", identity: actor() }, "admin")).toMatchObject({ allow: false, status: 403, code: "forbidden" });
    expect(decideStaffArea({ kind: "denied", code: "staff_access_disabled", staffRoles: ["superadmin"] }, "admin")).toMatchObject({
      allow: false,
      status: 403,
      code: "mfa_required",
    });
    expect(decideStaffArea({ kind: "denied", code: "staff_access_disabled", staffRoles: ["superadmin"] }, "pedagogie")).toMatchObject({ allow: false });
  });

  it("has no switch that enables staff functions without MFA", () => {
    expect(STAFF_FUNCTIONS_AVAILABLE).toBe(false);
  });

  it("never lets the Superadmin role cover the editorial-owner capability", () => {
    expect(roleCoversArea("superadmin", "admin")).toBe(true);
    expect(roleCoversArea("superadmin", "pedagogie")).toBe(false);
    expect(roleCoversArea("superadmin", "editorial_decision")).toBe(false);
    expect(roleCoversArea("pedagogical_admin", "editorial_decision")).toBe(false);
    expect(roleCoversArea("editorial_owner", "editorial_decision")).toBe(true);
  });
});

describe("household decisions", () => {
  const hid = "11111111-1111-4111-8111-111111111111";
  it("read requires an active membership of that household", () => {
    expect(decideHouseholdRead(actor([{ householdId: hid, role: "owner" }]), hid)).toEqual({ allow: true });
    expect(decideHouseholdRead(actor(), hid)).toMatchObject({ allow: false, status: 404 });
  });
  it("one initial household per adult in the onboarding scope", () => {
    expect(decideInitialHousehold(actor())).toEqual({ allow: true });
    expect(decideInitialHousehold(actor([{ householdId: hid, role: "owner" }]))).toMatchObject({ status: 409, code: "initial_household_exists" });
  });
});

describe("same-origin JSON guard", () => {
  const origin = "http://localhost:3000";
  const req = (headers: Record<string, string>) => new Request(`${origin}/api/v1/households`, { method: "POST", headers });
  it("accepts a same-origin JSON request", () => {
    expect(checkSameOriginJson(req({ origin, "content-type": "application/json; charset=utf-8" }), origin)).toBeNull();
  });
  it.each([
    [{ "content-type": "application/json" }, 403],
    [{ origin: "null", "content-type": "application/json" }, 403],
    [{ origin: "http://evil.example", "content-type": "application/json" }, 403],
    [{ origin: "http://127.0.0.1:3000", "content-type": "application/json" }, 403],
    [{ origin, "sec-fetch-site": "cross-site", "content-type": "application/json" }, 403],
    [{ origin, "content-type": "text/plain" }, 415],
    [{ origin, "content-type": "application/x-www-form-urlencoded" }, 415],
  ])("refuses %o", (headers, status) => {
    expect(checkSameOriginJson(req(headers), origin)?.status).toBe(status);
  });
});

describe("restricted native auth surface", () => {
  // Phase 3B.3: the nine wrapped routes. POST /change-password is now served by the strict
  // wrapper (per-adult lock, step-up for MFA-required adults, verified-hash binding, one
  // rotated session); every other dangerous native path stays disabled.
  it("is exactly the nine implemented routes", () => {
    expect([...ALLOWED_AUTH_ROUTES].sort()).toEqual(
      [
        "GET /reset-password/:token",
        "GET /verify-email",
        "POST /change-password",
        "POST /request-password-reset",
        "POST /reset-password",
        "POST /send-verification-email",
        "POST /sign-in/email",
        "POST /sign-out",
        "POST /sign-up/email",
      ].sort(),
    );
    expect(ALLOWED_AUTH_ROUTES.some((r) => r.includes("/two-factor/") || r.includes("teka"))).toBe(false);
  });
  it("maps every route to the constant library rate-limit family its bucket lock covers (B3-RATE-LIMIT-FIRST-INSERT-RACE)", () => {
    expect(Object.keys(RATE_BUCKET_FAMILY).sort()).toEqual([...ALLOWED_AUTH_ROUTES].sort());
    for (const [route, family] of Object.entries(RATE_BUCKET_FAMILY)) {
      const path = route.split(" ")[1]!;
      expect([route, family]).toEqual([route, path.endsWith("/:token") ? path.replace("/:token", "/*") : path]);
      expect(rateBucketLockLabel(family)).toBe(`teka.auth-rate:127.0.0.1|${family}`);
    }
  });
  it("stores native rate-limit keys as an opaque, stable, domain-separated SHA-256 of the whole library key (B3-NATIVE-RATE-KEY-SECRET)", () => {
    const raw = "127.0.0.1|/reset-password/NONSECRETMARKER0000000001";
    const k = nativeRateKey(raw);
    expect(k).toBe(`native:v1:${createHash("sha256").update(`teka.auth-rate.native.v1\n${raw}`, "utf8").digest("hex")}`);
    expect(/^native:v1:[0-9a-f]{64}$/.test(k)).toBe(true);
    expect(k.includes("NONSECRETMARKER") || k.includes("reset-password") || k.includes("127.0.0.1")).toBe(false);
    expect(nativeRateKey(raw)).toBe(k);
    expect(nativeRateKey(`${raw}2`)).not.toBe(k);
    expect(nativeRateKey("127.0.0.1|/verify-email")).not.toBe(nativeRateKey("127.0.0.2|/verify-email"));
    // Never inside the "teka:" domain-limit namespace, never a plain library key.
    expect(k.startsWith("teka:") || k.includes("|")).toBe(false);
  });
  it("also disables the dangerous native paths inside the library (all two-factor endpoints included)", () => {
    for (const p of [
      "/delete-user",
      "/change-email",
      "/set-password",
      "/update-user",
      "/get-session",
      "/list-sessions",
      "/revoke-session",
      "/revoke-sessions",
      "/revoke-other-sessions",
      "/verify-password",
      "/two-factor/enable",
      "/two-factor/disable",
      "/two-factor/get-totp-uri",
      "/two-factor/verify-totp",
      "/two-factor/send-otp",
      "/two-factor/verify-otp",
      "/two-factor/verify-backup-code",
      "/two-factor/generate-backup-codes",
    ]) {
      expect(DISABLED_NATIVE_PATHS).toContain(p);
    }
    // Deliberately reachable, and only through its wrapper.
    expect(DISABLED_NATIVE_PATHS).not.toContain("/change-password");
  });
});

describe("bounded JSON body reader", () => {
  /** A counting stream: 1 KiB per pull, up to `chunks` pulls; records cancellation. */
  const countingStream = (chunks: number, fill = 0x20) => {
    const state = { pulls: 0, cancelled: false };
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          if (state.pulls === chunks) return c.close();
          state.pulls++;
          c.enqueue(new Uint8Array(1024).fill(fill));
        },
        cancel() {
          state.cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    return { stream, state };
  };
  const post = (body: BodyInit, headers: Record<string, string> = {}) =>
    new Request("http://localhost:3000/api/v1/households", {
      method: "POST",
      body,
      headers: { "content-type": "application/json", ...headers },
      duplex: "half",
    } as RequestInit);

  it("cancels an oversized stream without a Content-Length right after the cap, not after the whole body", async () => {
    const { stream, state } = countingStream(1024); // would be 1 MiB
    const r = await readJson(post(stream));
    expect(r.ok ? 200 : r.response.status).toBe(413);
    expect(state.cancelled).toBe(true);
    // The cap is 16 KiB: the 17th chunk crosses it; allow one read-ahead pull at most.
    expect(state.pulls).toBeLessThanOrEqual(MAX_JSON_BYTES / 1024 + 2);
  });

  it("does not trust an understated Content-Length", async () => {
    const { stream, state } = countingStream(64);
    const r = await readJson(post(stream, { "content-length": "10" }));
    expect(r.ok ? 200 : r.response.status).toBe(413);
    expect(state.cancelled).toBe(true);
    expect(state.pulls).toBeLessThanOrEqual(MAX_JSON_BYTES / 1024 + 2);
  });

  it("refuses a declared oversized Content-Length before reading anything", async () => {
    const { stream, state } = countingStream(64);
    const r = await readJson(post(stream, { "content-length": String(MAX_JSON_BYTES + 1) }));
    expect(r.ok ? 200 : r.response.status).toBe(413);
    expect(state.pulls).toBe(0);
  });

  it("reads a body of exactly the cap, an empty body, and refuses invalid JSON or UTF-8", async () => {
    const exact = countingStream(MAX_JSON_BYTES / 1024); // 16 KiB of spaces = empty body
    expect(await readJson(post(exact.stream))).toEqual({ ok: true, value: {} });
    expect(exact.state.cancelled).toBe(false);
    expect(await readJson(post(""))).toEqual({ ok: true, value: {} });
    const bad = await readJson(post("{not json"));
    expect(bad.ok ? 200 : bad.response.status).toBe(400);
    const badUtf8 = await readJson(post(new Uint8Array([0x7b, 0xff, 0x7d])));
    expect(badUtf8.ok ? 200 : badUtf8.response.status).toBe(400);
  });

  it("parses a valid JSON body delivered in several chunks", async () => {
    const enc = new TextEncoder();
    const parts = ['{"displayName":', '"Foyer ', 'Test"}'].map((p) => enc.encode(p));
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (const p of parts) c.enqueue(p);
        c.close();
      },
    });
    expect(await readJson(post(stream))).toEqual({ ok: true, value: { displayName: "Foyer Test" } });
  });

  it("readBoundedBytes returns null past the cap and the exact bytes within it", async () => {
    expect(await readBoundedBytes(post(countingStream(3).stream), 2048)).toBeNull();
    expect((await readBoundedBytes(post(countingStream(2).stream), 2048))?.byteLength).toBe(2048);
  });
});
