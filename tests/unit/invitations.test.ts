/**
 * Phase 3B.2 pure rules: invitation token format and hashing, the fragment-only link, the
 * private handoff cookie (one path, HttpOnly, SameSite=Lax, short-lived) and when it is
 * kept or cleared, strict request contracts, and the problem codes' copy. Behaviour on
 * PostgreSQL and through the real handlers: tests/integration/invitations.test.ts and
 * tests/integration/rls/invitations.test.ts; over HTTP: tests/e2e/invitations.spec.ts.
 */
import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { INVITATION_COOKIE, INVITATION_COOKIE_PATH } from "@/server/config/cookies";
import { problem } from "@/server/http/problem";
import { applyHandoffCookieRules } from "@/server/invitations/http";
import {
  clearedInvitationCookie,
  invitationCookie,
  invitationLink,
  invitationTokenFromCookie,
  invitationTokenHash,
  isWellFormedInvitationToken,
  newInvitationToken,
} from "@/server/invitations/token";
import { createInvitationBody, handoffBody, MAX_GRANTS, noFieldsBody, removeMemberBody, replaceGrantsBody } from "@/shared/contracts/invitations";
import { PROBLEM_CODES } from "@/shared/contracts/problem";
import { GENERIC_ERROR, maskEmail, messageFor } from "@/shared/i18n/fr";

const C1 = "11111111-1111-4111-8111-111111111111";
const C2 = "22222222-2222-4222-8222-222222222222";

describe("invitation tokens", () => {
  it("are 32 random bytes, base64url (43 characters); only the SHA-256 of the raw bytes is the stored hash", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const { token, hash } = newInvitationToken();
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(token, "base64url")).toHaveLength(32);
      expect(hash).toBe(createHash("sha256").update(Buffer.from(token, "base64url")).digest("hex"));
      expect(invitationTokenHash(token)).toBe(hash);
      seen.add(token);
    }
    expect(seen.size).toBe(50);
  });

  it("only the canonical 43-character encoding of exactly 32 bytes is well formed", () => {
    const ok = randomBytes(32).toString("base64url");
    expect(isWellFormedInvitationToken(ok)).toBe(true);
    for (const bad of ["", "abc", `${ok}=`, `${ok}A`, ok.slice(0, 42), randomBytes(31).toString("base64url"), ok.replace(/.$/, "+"), "x".repeat(43), null, 12, undefined]) {
      expect([String(bad).slice(0, 6), isWellFormedInvitationToken(bad)]).toEqual([String(bad).slice(0, 6), false]);
    }
    expect(invitationTokenHash("x".repeat(43))).toBeNull(); // decodes, but not canonical
  });

  it("the e-mailed link carries the token in the FRAGMENT only (never a query or a path segment)", () => {
    const { token } = newInvitationToken();
    const u = new URL(invitationLink("http://localhost:3001", token));
    expect([u.origin, u.pathname, u.search, u.hash]).toEqual(["http://localhost:3001", "/invitation/ouvrir", "", `#jeton=${token}`]);
  });
});

describe("the private handoff cookie", () => {
  it("is HttpOnly, SameSite=Lax, scoped to exactly ONE path (the invitation API), 30 minutes at most, Secure on HTTPS", () => {
    const { token } = newInvitationToken();
    expect(invitationCookie(token, 1800, false)).toBe(`${INVITATION_COOKIE}=${token}; Path=/api/v1/invitations; Max-Age=1800; HttpOnly; SameSite=Lax`);
    expect(invitationCookie(token, 99_999, true)).toBe(`${INVITATION_COOKIE}=${token}; Path=/api/v1/invitations; Max-Age=1800; HttpOnly; SameSite=Lax; Secure`);
    expect(invitationCookie(token, 120.7, false)).toContain("Max-Age=120;"); // shortened to the invitation's own expiry
    expect(invitationCookie(token, -5, false)).toContain("Max-Age=1;");
    expect(clearedInvitationCookie(false)).toBe(`${INVITATION_COOKIE}=; Path=/api/v1/invitations; Max-Age=0; HttpOnly; SameSite=Lax`);
    expect(INVITATION_COOKIE).toBe("teka3d.invitation");
    expect(INVITATION_COOKIE_PATH).toBe("/api/v1/invitations");
  });

  it("is read only under its exact name", () => {
    const req = (cookie: string) => new Request("http://localhost/x", { headers: { cookie } });
    expect(invitationTokenFromCookie(req(`a=1; ${INVITATION_COOKIE}=tok; b=2`))).toBe("tok");
    expect(invitationTokenFromCookie(req(`x${INVITATION_COOKIE}=tok`))).toBeNull();
    expect(invitationTokenFromCookie(req("teka.invitation=tok"))).toBeNull(); // the Phase 3A prefix is not ours
    expect(invitationTokenFromCookie(new Request("http://localhost/x"))).toBeNull();
  });

  it("is KEPT on 401, unverified, suspended, 409, 429 and 500 (the adult can still sign in, verify or retry) and CLEARED on the final answers", async () => {
    const cleared = async (res: Response, clearOnSuccess = false) =>
      (await applyHandoffCookieRules(res, { clearOnSuccess, secure: false })).headers.getSetCookie().some((c) => c.startsWith(`${INVITATION_COOKIE}=;`));
    for (const [status, c] of [
      [401, "unauthenticated"],
      [403, "email_unverified"],
      [403, "account_suspended"],
      [403, "staff_access_disabled"],
      [409, "already_member"],
      [409, "invitation_grants_stale"],
      [429, "rate_limited"],
      [500, "internal_error"],
    ] as const) {
      expect([c, await cleared(problem(status, c))]).toEqual([c, false]);
    }
    for (const [status, c] of [
      [403, "invitation_wrong_account"],
      [404, "invitation_invalid"],
      [410, "invitation_expired"],
      [410, "invitation_revoked"],
      [410, "invitation_used"],
    ] as const) {
      expect([c, await cleared(problem(status, c))]).toEqual([c, true]);
    }
    expect(await cleared(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }), true)).toBe(true);
    expect(await cleared(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }), false)).toBe(false);
  });
});

describe("strict contracts", () => {
  it("create: canonical address, per-child grants (none pre-selected = empty list allowed), no duplicate child, bounded, no client-chosen ids or states", () => {
    const ok = createInvitationBody.parse({ email: "  Tante.A@Exemple.TEST ", grants: [{ childId: C1.toUpperCase(), permission: "read" }] });
    expect(ok).toEqual({ email: "tante.a@exemple.test", grants: [{ childId: C1, permission: "read" }] });
    expect(createInvitationBody.safeParse({ email: "a@exemple.test", grants: [] }).success).toBe(true);
    for (const bad of [
      { email: "a@exemple.test" },
      { email: "not-an-email", grants: [] },
      { email: "a@exemple.test", grants: [{ childId: C1, permission: "admin" }] },
      { email: "a@exemple.test", grants: [{ childId: "x", permission: "read" }] },
      { email: "a@exemple.test", grants: [{ childId: C1, permission: "read" }, { childId: C1, permission: "record" }] },
      { email: "a@exemple.test", grants: Array.from({ length: MAX_GRANTS + 1 }, () => ({ childId: C1, permission: "read" })) },
      { email: "a@exemple.test", grants: [], householdId: C2 },
      { email: "a@exemple.test", grants: [], status: "accepted" },
      { email: "a@exemple.test", grants: [], role: "owner" },
      { email: "a@exemple.test", grants: [{ childId: C1, permission: "read", membershipId: C2 }] },
    ]) {
      expect([JSON.stringify(bad).slice(0, 60), createInvitationBody.safeParse(bad).success]).toEqual([JSON.stringify(bad).slice(0, 60), false]);
    }
  });

  it("grants, removal, handoff and field-less bodies are strict", () => {
    expect(replaceGrantsBody.safeParse({ grants: [{ childId: C1, permission: "record" }], expectedVersion: 2 }).success).toBe(true);
    expect(replaceGrantsBody.safeParse({ grants: [], expectedVersion: 0 }).success).toBe(false);
    expect(replaceGrantsBody.safeParse({ grants: [] }).success).toBe(false);
    expect(replaceGrantsBody.safeParse({ grants: [], expectedVersion: 1, role: "owner" }).success).toBe(false);
    expect(removeMemberBody.safeParse({ expectedVersion: 1 }).success).toBe(true);
    expect(removeMemberBody.safeParse({ expectedVersion: 1, status: "left" }).success).toBe(false);
    expect(handoffBody.safeParse({ token: "x" }).success).toBe(true);
    expect(handoffBody.safeParse({ token: "x".repeat(129) }).success).toBe(false);
    expect(handoffBody.safeParse({ token: "x", householdId: C1 }).success).toBe(false);
    expect(noFieldsBody.safeParse({}).success).toBe(true);
    expect(noFieldsBody.safeParse({ token: "x" }).success).toBe(false);
  });
});

describe("problem codes and copy", () => {
  it("every Phase 3B.2 code has a title and specific French copy; caregivers see masked addresses", async () => {
    const codes = [
      "self_invitation",
      "already_member",
      "invitation_pending",
      "invitation_not_pending",
      "invitation_invalid",
      "invitation_wrong_account",
      "invitation_expired",
      "invitation_revoked",
      "invitation_used",
      "invitation_grants_stale",
      "last_owner",
      "not_caregiver",
      "member_not_active",
    ] as const;
    for (const c of codes) {
      expect(PROBLEM_CODES).toContain(c);
      const b = (await problem(409, c).json()) as { title?: string };
      expect([c, typeof b.title, (b.title ?? "").length > 0]).toEqual([c, "string", true]);
      expect([c, messageFor(c) === GENERIC_ERROR]).toEqual([c, false]);
    }
    expect(maskEmail("tante.a@exemple.test")).toBe("t•••@exemple.test");
  });
});
