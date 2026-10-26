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
import { postJson, sendJson } from "@/components/forms/api";
import { childCreatedResponse } from "@/shared/contracts/children";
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
