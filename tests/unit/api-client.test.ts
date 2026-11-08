/**
 * B2-UNUSABLE-SUCCESS-BODY. The browser JSON helper (src/components/forms/api.ts) over a
 * REAL local HTTP server (node:http on 127.0.0.1, real fetch transport): a success status
 * whose body is absent, malformed, JSON null, not an object, of the wrong shape, or
 * genuinely interrupted in transit (Content-Length announced, socket destroyed mid-body)
 * is never reported as a usable success; an unshaped 204 stays a success without data,
 * a shaped one must satisfy its shape (B2-SHAPED-204); problem
 * answers and network failures keep their meaning. The response shapes the pages pass in
 * are checked against real-looking DTOs and wrong shapes.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { getJson, outcomeUnknown, postJson, sendJson } from "@/components/forms/api";
import { totpQrSvg } from "@/server/mfa/qr";
import { newA2Bank } from "@/server/mfa/recovery-codes";
import { newTotpSecret, provisioningUri } from "@/server/mfa/totp";
import { newLegacyRecoveryCodes } from "../support/legacy-recovery-codes";

/** Phase 4 Stage 4.0: what the server issues now (A2 display form); throwaway, booleans only. */
const newRecoveryCodes = () => newA2Bank("44444444-4444-4444-8444-444444444444").codes;
import {
  accountSecurityResponse,
  accountViewResponse,
  profileUpdatedResponse,
  recoveryCodesResponse,
  revokeResponse,
  sessionListResponse,
  stepUpResponse,
} from "@/shared/contracts/account";
import { passwordChangedResponse, signInResponse } from "@/shared/contracts/auth";
import { childCreatedResponse } from "@/shared/contracts/children";
import {
  mfaCancelledResponse,
  mfaEnrolledResponse,
  mfaEnrollmentStartedResponse,
  mfaRecoveryResponse,
  mfaReplacementResponse,
  mfaSignedInResponse,
  mfaStateResponse,
} from "@/shared/contracts/mfa";
import { invitationAcceptResponse, invitationCreatedResponse, invitationPreviewResponse } from "@/shared/contracts/invitations";

const JSON_HEADERS = { "Content-Type": "application/json" };
const H = "11111111-1111-4111-8111-111111111111";
const M = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const ACCEPTED = { householdId: H, membershipId: M, grants: [{ childId: C, permission: "read" }] };

const ROUTES: Record<string, (res: http.ServerResponse) => void> = {
  "/object-200": (res) => res.writeHead(200, JSON_HEADERS).end('{"status":"accepted"}'),
  "/accepted-201": (res) => res.writeHead(201, JSON_HEADERS).end(JSON.stringify(ACCEPTED)),
  "/no-content-204": (res) => res.writeHead(204).end(),
  "/empty-201": (res) => res.writeHead(201, JSON_HEADERS).end(),
  "/malformed-201": (res) => res.writeHead(201, JSON_HEADERS).end('{"membershipId":'),
  "/null-200": (res) => res.writeHead(200, JSON_HEADERS).end("null"),
  "/array-200": (res) => res.writeHead(200, JSON_HEADERS).end("[]"),
  "/string-200": (res) => res.writeHead(200, JSON_HEADERS).end('"ok"'),
  "/html-200": (res) => res.writeHead(200, { "Content-Type": "text/html" }).end("<html>proxy</html>"),
  "/wrong-shape-201": (res) => res.writeHead(201, JSON_HEADERS).end("{}"),
  "/truncated-201": (res) => {
    res.writeHead(201, { ...JSON_HEADERS, "Content-Length": "1000" });
    res.flushHeaders();
    res.write('{"householdId":"');
    setTimeout(() => res.destroy(), 40);
  },
  "/problem-409": (res) => res.writeHead(409, { "Content-Type": "application/problem+json" }).end('{"status":409,"code":"version_conflict"}'),
  "/empty-503": (res) => res.writeHead(503).end(),
  "/truncated-500": (res) => {
    res.writeHead(500, { ...JSON_HEADERS, "Content-Length": "1000" });
    res.flushHeaders();
    res.write('{"code":');
    setTimeout(() => res.destroy(), 40);
  },
};

let server: http.Server;
let base = "";
let closedPort = 0;
beforeAll(async () => {
  server = http.createServer((req, res) => (ROUTES[req.url ?? ""] ?? ((r) => r.writeHead(404).end()))(res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // A port that was open and is now closed: a real connection refusal.
  const spare = http.createServer();
  await new Promise<void>((resolve) => spare.listen(0, "127.0.0.1", resolve));
  closedPort = (spare.address() as AddressInfo).port;
  await new Promise<void>((resolve) => spare.close(() => resolve()));
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("postJson/sendJson over a real HTTP transport", () => {
  it("a success with a JSON object is usable; with a shape, only a matching object is", async () => {
    expect(await postJson(`${base}/object-200`, {})).toEqual({ ok: true, status: 200, data: { status: "accepted" } });
    expect(await postJson(`${base}/accepted-201`, {}, {}, invitationAcceptResponse)).toEqual({ ok: true, status: 201, data: ACCEPTED });
  });

  it("204 No Content stays a success without data, for every method (handoff, clear, removal, leave)", async () => {
    for (const m of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      expect(await sendJson(m, `${base}/no-content-204`, {})).toEqual({ ok: true, status: 204, data: null });
    }
  });

  it("B2-SHAPED-204: a 204 must satisfy an explicitly supplied shape like any body (null checked, not assumed)", async () => {
    // An object shape cannot be met by no body: unusable, original status kept, no data.
    expect(await postJson(`${base}/no-content-204`, {}, {}, invitationAcceptResponse)).toEqual({ ok: false, status: 204, problem: null, unusable: true });
    expect(await sendJson("PUT", `${base}/no-content-204`, {}, {}, invitationPreviewResponse)).toEqual({ ok: false, status: 204, problem: null, unusable: true });
    // A caller that explicitly expects nothing (null shape) gets a normal success.
    expect(await sendJson("DELETE", `${base}/no-content-204`, {}, {}, z.null())).toEqual({ ok: true, status: 204, data: null });
    // Controls: the same object shape on a valid 201, and an unshaped 204, stay successes.
    expect(await postJson(`${base}/accepted-201`, {}, {}, invitationAcceptResponse)).toEqual({ ok: true, status: 201, data: ACCEPTED });
    expect(await postJson(`${base}/no-content-204`, {})).toEqual({ ok: true, status: 204, data: null });
  });

  it.each([
    ["empty-201", 201],
    ["malformed-201", 201],
    ["null-200", 200],
    ["array-200", 200],
    ["string-200", 200],
    ["html-200", 200],
    ["truncated-201", 201],
  ])("a success status with an unusable body (%s) is NOT ok: unusable, original status kept, no data", async (path, status) => {
    const r = await postJson(`${base}/${path}`, {});
    expect(r).toEqual({ ok: false, status, problem: null, unusable: true });
  });

  it("valid JSON of the wrong shape is unusable when the caller gives a shape (never an invented success)", async () => {
    expect(await postJson(`${base}/wrong-shape-201`, {}, {}, invitationAcceptResponse)).toEqual({ ok: false, status: 201, problem: null, unusable: true });
    // Without a shape an object is passed through (callers that read nothing from it).
    expect(await postJson(`${base}/wrong-shape-201`, {})).toEqual({ ok: true, status: 201, data: {} });
  });

  it("errors keep their meaning: problem bodies parsed, empty or interrupted error bodies give no problem, a refused connection is a network failure", async () => {
    expect(await sendJson("PUT", `${base}/problem-409`, {})).toEqual({ ok: false, status: 409, problem: { status: 409, code: "version_conflict" } });
    expect(await postJson(`${base}/empty-503`, {})).toEqual({ ok: false, status: 503, problem: null });
    expect(await postJson(`${base}/truncated-500`, {})).toEqual({ ok: false, status: 500, problem: null });
    expect(await postJson(`http://127.0.0.1:${closedPort}/x`, {})).toEqual({ ok: false, status: 0, problem: null, network: true });
  });
});

describe("getJson (Phase 3B.3 account page reads) over a real HTTP transport", () => {
  const anyObject = z.object({ status: z.string() });
  it("same rules as the state-changing helper: only a matching object is usable", async () => {
    expect(await getJson(`${base}/object-200`, anyObject)).toEqual({ ok: true, status: 200, data: { status: "accepted" } });
    for (const path of ["null-200", "array-200", "html-200", "wrong-shape-201", "truncated-201", "empty-201"]) {
      const r = await getJson(`${base}/${path}`, anyObject);
      expect([path, r.ok, !r.ok && r.unusable]).toEqual([path, false, true]);
    }
    expect(await getJson(`${base}/no-content-204`, anyObject)).toEqual({ ok: false, status: 204, problem: null, unusable: true });
    expect(await getJson(`${base}/problem-409`, anyObject)).toEqual({ ok: false, status: 409, problem: { status: 409, code: "version_conflict" } });
    expect(await getJson(`http://127.0.0.1:${closedPort}/x`, anyObject)).toEqual({ ok: false, status: 0, problem: null, network: true });
  });

  it("outcomeUnknown: network, unusable, 5xx and problem-less errors may have committed; a readable refusal did not", () => {
    expect(outcomeUnknown({ ok: false, status: 0, problem: null, network: true })).toBe(true);
    expect(outcomeUnknown({ ok: false, status: 200, problem: null, unusable: true })).toBe(true);
    expect(outcomeUnknown({ ok: false, status: 500, problem: { type: "", title: "", status: 500, code: "unknown_outcome" } })).toBe(true);
    expect(outcomeUnknown({ ok: false, status: 502, problem: null })).toBe(true);
    expect(outcomeUnknown({ ok: false, status: 409, problem: { type: "", title: "", status: 409, code: "version_conflict" } })).toBe(false);
  });
});

describe("Phase 3B.3 account / MFA / sign-in answers", () => {
  const ok = (s: { safeParse(v: unknown): { success: boolean } }, v: unknown) => s.safeParse(v).success;
  const instant = "2026-10-27T10:00:00.000Z";

  it("sign-in: exactly the three documented outcomes", () => {
    for (const status of ["signed_in", "mfa_required", "mfa_enrollment_required"]) expect(ok(signInResponse, { status })).toBe(true);
    for (const bad of [null, {}, { status: "accepted" }, { status: "two_factor_redirect" }, { twoFactorRedirect: true }]) expect([bad, ok(signInResponse, bad)]).toEqual([bad, false]);
    expect(ok(passwordChangedResponse, { status: "password_changed" })).toBe(true);
    expect(ok(passwordChangedResponse, { status: "signed_in" })).toBe(false);
  });

  it("account, security and sessions views; staffFunctionsAvailable must stay false", () => {
    const account = { email: "a@exemple.test", emailVerified: true, displayName: null, profileVersion: 1, deferred: { emailChange: "deferred", export: "deferred", deletion: "deferred", ownershipTransfer: "deferred", parentMfa: "deferred" } };
    expect(ok(accountViewResponse, account)).toBe(true);
    expect(ok(accountViewResponse, { ...account, deferred: { ...account.deferred, export: "available" } })).toBe(false);
    expect(ok(accountViewResponse, { ...account, emailVerified: false })).toBe(false);
    const security = {
      mfa: { enrolled: true, required: true, staffRoles: ["superadmin"], recoveryCodesRemaining: 10 },
      session: { assurance: "password_totp", lifetime: "staff_absolute", expiresAt: instant, authenticatedAt: instant },
      stepUp: { required: "password_totp", validUntil: null },
      staffFunctionsAvailable: false,
    };
    expect(ok(accountSecurityResponse, security)).toBe(true);
    expect(ok(accountSecurityResponse, { ...security, staffFunctionsAvailable: true })).toBe(false);
    expect(ok(accountSecurityResponse, { ...security, mfa: { ...security.mfa, staffRoles: ["admin"] } })).toBe(false);
    expect(ok(sessionListResponse, { sessions: [{ id: "s1", browser: "Chrome", os: "Linux", lastActiveDay: "2026-10-27", current: true }] })).toBe(true);
    expect(ok(sessionListResponse, { sessions: [{ id: "s1", browser: "Chrome", os: "Linux", lastActiveDay: instant, current: true }] })).toBe(false);
    expect(ok(revokeResponse, { status: "revoked", revoked: 2, currentRevoked: false })).toBe(true);
    expect(ok(revokeResponse, { status: "revoked" })).toBe(false);
    expect(ok(stepUpResponse, { status: "verified", method: "password", validUntil: instant })).toBe(true);
    expect(ok(stepUpResponse, { status: "verified", method: "trusted_device", validUntil: instant })).toBe(false);
    expect(ok(profileUpdatedResponse, { displayName: "Ama", profileVersion: 2 })).toBe(true);
    expect(ok(profileUpdatedResponse, {})).toBe(false);
  });

  it("MFA answers: the REAL server QR, manual key and recovery codes match; anything else is unusable", () => {
    const { uri, manualKey } = provisioningUri(newTotpSecret(), "a@exemple.test");
    const started = { status: "enrollment_started", qrSvg: totpQrSvg(uri), manualKey, issuer: "Teka Edu", digits: 6, period: 30, restartsLeft: 2 };
    expect(ok(mfaEnrollmentStartedResponse, started)).toBe(true);
    expect(ok(mfaEnrollmentStartedResponse, { ...started, qrSvg: "<img src=x>" })).toBe(false);
    expect(ok(mfaEnrollmentStartedResponse, { ...started, manualKey: "not base32!" })).toBe(false);
    expect(ok(mfaEnrollmentStartedResponse, { ...started, digits: 8 })).toBe(false);
    expect(ok(mfaEnrolledResponse, { status: "enrolled", recoveryCodes: newRecoveryCodes() })).toBe(true);
    expect(ok(recoveryCodesResponse, { status: "regenerated", recoveryCodes: newRecoveryCodes() })).toBe(true);
    for (const bad of [{ status: "enrolled", recoveryCodes: [] }, { status: "enrolled" }, { status: "enrolled", recoveryCodes: ["<script>"] }, { status: "signed_in", recoveryCodes: newRecoveryCodes() }]) {
      expect(ok(mfaEnrolledResponse, bad)).toBe(false);
    }
    // The server never issues a legacy (5-5) or a non-display A2 form any more: unusable.
    expect(ok(mfaEnrolledResponse, { status: "enrolled", recoveryCodes: newLegacyRecoveryCodes() })).toBe(false);
    expect(ok(recoveryCodesResponse, { status: "regenerated", recoveryCodes: newLegacyRecoveryCodes() })).toBe(false);
    expect(ok(mfaEnrolledResponse, { status: "enrolled", recoveryCodes: newRecoveryCodes().map((c) => c.toUpperCase()) })).toBe(false);
    expect(ok(mfaEnrolledResponse, { status: "enrolled", recoveryCodes: newRecoveryCodes().map((c) => c.replace(/-/g, "")) })).toBe(false);
    expect(ok(mfaStateResponse, { purpose: "sign_in", step: "code", expiresAt: instant, staff: true, operatorPath: false })).toBe(true);
    expect(ok(mfaStateResponse, { purpose: "sign_in", step: "code", expiresAt: instant, staff: true, operatorPath: true })).toBe(true);
    expect(ok(mfaStateResponse, { purpose: "sign_in", step: "code", expiresAt: instant, staff: true })).toBe(false);
    expect(ok(mfaStateResponse, { purpose: "sign_in", step: "code", expiresAt: instant, staff: true, operatorPath: "yes" })).toBe(false);
    expect(ok(mfaStateResponse, { purpose: "admin", step: "code", expiresAt: instant, staff: true, operatorPath: false })).toBe(false);
    expect(ok(mfaSignedInResponse, { status: "signed_in" })).toBe(true);
    expect(ok(mfaRecoveryResponse, { status: "recovery_accepted", next: "replacement", remainingRecoveryCodes: 9 })).toBe(true);
    expect(ok(mfaRecoveryResponse, { status: "recovery_accepted", next: "session", remainingRecoveryCodes: 9 })).toBe(false);
    expect(ok(mfaReplacementResponse, { status: "replacement_ready" })).toBe(true);
    expect(ok(mfaCancelledResponse, { status: "cancelled" })).toBe(true);
  });
});

describe("response shapes the pages dereference", () => {
  const ok = (s: { safeParse(v: unknown): { success: boolean } }, v: unknown) => s.safeParse(v).success;

  it("invitation preview: pending (grants + valid instant) or accepted; anything else rejected", () => {
    expect(ok(invitationPreviewResponse, { status: "pending", grants: [{ preferredName: "Mila", permission: "read" }], expiresAt: "2026-11-02T10:00:00.000Z" })).toBe(true);
    expect(ok(invitationPreviewResponse, { status: "accepted" })).toBe(true);
    for (const bad of [
      null,
      {},
      { status: "pending" },
      { status: "pending", grants: [] },
      { status: "pending", grants: [], expiresAt: "not a date" },
      { status: "pending", grants: [{ preferredName: "Mila", permission: "admin" }], expiresAt: "2026-11-02T10:00:00.000Z" },
      { status: "revoked" },
    ]) {
      expect([bad, ok(invitationPreviewResponse, bad)]).toEqual([bad, false]);
    }
  });

  it("acceptance: a new membership (household, membership, grants) or a replay; {} and partial bodies rejected", () => {
    expect(ok(invitationAcceptResponse, ACCEPTED)).toBe(true);
    expect(ok(invitationAcceptResponse, { membershipId: M, replay: true })).toBe(true);
    for (const bad of [{}, { replay: true }, { membershipId: M }, { membershipId: M, replay: false }, { householdId: "x", membershipId: M, grants: [] }, { householdId: H, membershipId: M }]) {
      expect([bad, ok(invitationAcceptResponse, bad)]).toEqual([bad, false]);
    }
  });

  it("invitation creation and child creation answers", () => {
    const created = { invitation: { id: M, status: "pending", expiresAt: "2026-11-02T10:00:00.000Z" }, grants: [], emailDelivery: "sent" };
    expect(ok(invitationCreatedResponse, created)).toBe(true);
    expect(ok(invitationCreatedResponse, { ...created, emailDelivery: "maybe" })).toBe(false);
    expect(ok(invitationCreatedResponse, {})).toBe(false);
    expect(ok(childCreatedResponse, { child: { id: C, version: 1 }, enrollment: { id: M, level: "PS" } })).toBe(true);
    expect(ok(childCreatedResponse, { child: {} })).toBe(false);
    expect(ok(childCreatedResponse, {})).toBe(false);
  });
});
