/**
 * Phase 3B.2 - caregiver invitations, members and per-child grants through the REAL
 * /api/v1 route handlers (exported Next.js route functions called with WHATWG Requests:
 * real session validation, origin guard, strict contracts, request-context transaction,
 * services, row-level security as the restricted role teka_app) on a disposable
 * PostgreSQL 17 database. Real HTTP and the browser flow: tests/e2e/invitations.spec.ts.
 *
 * Fixtures (owner request §7): household A (owner A) with two Petite Section children
 * Mila and Noé (same class) and Imani (GS); household B (owner B) with an unrelated child
 * Sami. Caregivers are created ONLY through the real invitation flow: owner creates the
 * invitation, the e-mailed link is read from the labelled RECORDING mailer (the E2E suite
 * uses the real Mailpit inbox), the token from its fragment goes through the real handoff
 * route into the private cookie, and the invitee previews and accepts. The privileged
 * fixture connection (superuser, THIS disposable database only) is used only to read
 * ground truth, age an invitation past its expiry (controlled clock) and hold row locks;
 * it never decides an authorisation assertion.
 *
 * Every refusal is paired with a positive control on the SAME implemented route (an
 * unknown /api/v1 path would also answer 404, which proves nothing).
 */
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as childRoute from "@/app/api/v1/children/[childId]/route";
import * as invitationsRoute from "@/app/api/v1/households/[householdId]/invitations/route";
import * as revokeRoute from "@/app/api/v1/households/[householdId]/invitations/[invitationId]/revoke/route";
import * as hhChildrenRoute from "@/app/api/v1/households/[householdId]/children/route";
import * as membersRoute from "@/app/api/v1/households/[householdId]/members/route";
import * as memberRoute from "@/app/api/v1/households/[householdId]/members/[membershipId]/route";
import * as grantsRoute from "@/app/api/v1/households/[householdId]/members/[membershipId]/grants/route";
import * as leaveRoute from "@/app/api/v1/households/[householdId]/members/me/leave/route";
import * as householdsRoute from "@/app/api/v1/households/route";
import * as acceptRoute from "@/app/api/v1/invitations/accept/route";
import * as handoffRoute from "@/app/api/v1/invitations/handoff/route";
import * as clearRoute from "@/app/api/v1/invitations/handoff/clear/route";
import * as previewRoute from "@/app/api/v1/invitations/preview/route";
import * as archiveRoute from "@/app/api/v1/children/[childId]/archive/route";
import type { Actor } from "@/server/actor/actor";
import type { Mailer } from "@/server/auth/mailer";
import { INVITATION_COOKIE } from "@/server/config/cookies";
import { resetEnvCacheForTests } from "@/server/config/env";
import { createHarness, GOOD_PASSWORD, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { registeredApi } from "./helpers/secrets";
import { resetRateLimits, signIn, signUp, verifiedAdult, verifyFromMail } from "./helpers/flows";
import { fixtureExec } from "./helpers/scenario";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;

type Adult = { cookie: string; actor: Actor; email: string };
let ownerA: Adult;
let ownerB: Adult;
let hidA: string;
let hidB: string;
let mila: string;
let noe: string;
let imani: string;
let sami: string;

const P = <T>(v: T) => ({ params: Promise.resolve(v) });
const MAILER_KEY = Symbol.for("teka.mailer");

function req(method: string, path: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}): Request {
  const headers = new Headers(opts.headers ?? {});
  if (method !== "GET" && !headers.has("origin") && !("origin" in (opts.headers ?? {}))) headers.set("origin", ORIGIN);
  if (opts.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (opts.cookie) headers.set("cookie", opts.cookie);
  return new Request(ORIGIN + path, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
}
const body = async <T = Record<string, unknown>>(r: Response) => (await r.json()) as T;
const code = async (r: Response) => [r.status, ((await r.clone().json()) as { code?: string }).code];

type Grant = { childId: string; permission: "read" | "record" };
const api = registeredApi({
  createChild: (a: Adult, hid: string, name: string, level = "PS") =>
    hhChildrenRoute.POST(
      req("POST", `/api/v1/households/${hid}/children`, { cookie: a.cookie, body: { preferredName: name, level, academicYear: "2026-2027" }, headers: { "idempotency-key": randomUUID() } }),
      P({ householdId: hid }),
    ),
  invite: (a: Adult, hid: string, b: unknown, key: string | null = randomUUID(), headers: Record<string, string> = {}) =>
    invitationsRoute.POST(
      req("POST", `/api/v1/households/${hid}/invitations`, { cookie: a.cookie, body: b, headers: key ? { "idempotency-key": key, ...headers } : headers }),
      P({ householdId: hid }),
    ),
  invitations: (a: Adult, hid: string) => invitationsRoute.GET(req("GET", `/api/v1/households/${hid}/invitations`, { cookie: a.cookie }), P({ householdId: hid })),
  revoke: (a: Adult, hid: string, iid: string) =>
    revokeRoute.POST(req("POST", `/api/v1/households/${hid}/invitations/${iid}/revoke`, { cookie: a.cookie, body: {} }), P({ householdId: hid, invitationId: iid })),
  handoff: (token: unknown, headers: Record<string, string> = {}) => handoffRoute.POST(req("POST", "/api/v1/invitations/handoff", { body: { token }, headers })),
  clear: (cookie: string) => clearRoute.POST(req("POST", "/api/v1/invitations/handoff/clear", { cookie, body: {} })),
  preview: (cookie: string, headers: Record<string, string> = {}) => previewRoute.POST(req("POST", "/api/v1/invitations/preview", { cookie, body: {}, headers })),
  accept: (cookie: string, b: unknown = {}) => acceptRoute.POST(req("POST", "/api/v1/invitations/accept", { cookie, body: b })),
  members: (a: Adult, hid: string) => membersRoute.GET(req("GET", `/api/v1/households/${hid}/members`, { cookie: a.cookie }), P({ householdId: hid })),
  grants: (a: Adult, hid: string, mid: string, b: unknown) =>
    grantsRoute.PUT(req("PUT", `/api/v1/households/${hid}/members/${mid}/grants`, { cookie: a.cookie, body: b }), P({ householdId: hid, membershipId: mid })),
  remove: (a: Adult, hid: string, mid: string, v: number) =>
    memberRoute.DELETE(req("DELETE", `/api/v1/households/${hid}/members/${mid}`, { cookie: a.cookie, body: { expectedVersion: v } }), P({ householdId: hid, membershipId: mid })),
  leave: (a: Adult, hid: string) => leaveRoute.POST(req("POST", `/api/v1/households/${hid}/members/me/leave`, { cookie: a.cookie, body: {} }), P({ householdId: hid })),
  child: (a: Adult, cid: string) => childRoute.GET(req("GET", `/api/v1/children/${cid}`, { cookie: a.cookie }), P({ childId: cid })),
  children: (a: Adult, hid: string) => hhChildrenRoute.GET(req("GET", `/api/v1/households/${hid}/children`, { cookie: a.cookie }), P({ householdId: hid })),
  archive: (a: Adult, cid: string, v: number) => archiveRoute.POST(req("POST", `/api/v1/children/${cid}/archive`, { cookie: a.cookie, body: { expectedVersion: v } }), P({ childId: cid })),
});

async function adult(label: string): Promise<Adult> {
  await resetRateLimits(h);
  const email = uniqueEmail(label);
  return { ...(await verifiedAdult(h, email)), email };
}

async function withHousehold(label: string, name: string): Promise<{ a: Adult; hid: string }> {
  const a = await adult(label);
  const r = await householdsRoute.POST(req("POST", "/api/v1/households", { cookie: a.cookie, body: { displayName: name }, headers: { "idempotency-key": randomUUID() } }));
  expect(r.status).toBe(201);
  return { a, hid: (await body<{ id: string }>(r)).id };
}

async function childId(r: Response): Promise<string> {
  expect(r.status).toBe(201);
  return (await body<{ child: { id: string } }>(r)).child.id;
}

/** The token of the LAST invitation e-mailed to `email`, read from the link's fragment. */
function mailedToken(email: string): string {
  const url = h.mailer.last("invitation", email)?.url;
  if (!url) throw new Error("no invitation e-mailed");
  const u = new URL(url);
  expect(u.origin).toBe(ORIGIN);
  expect(u.pathname).toBe("/invitation/ouvrir");
  expect(u.search).toBe("");
  const m = /^#jeton=([A-Za-z0-9_-]{43})$/.exec(u.hash);
  if (!m) throw new Error("unexpected invitation link shape");
  return m[1]!;
}

/** The real handoff: POST the token, return the "name=value" of the private cookie. */
async function handoffCookie(token: string): Promise<string> {
  const r = await api.handoff(token);
  expect(r.status).toBe(204);
  const set = r.headers.getSetCookie().find((c) => c.startsWith(`${INVITATION_COOKIE}=`));
  if (!set) throw new Error("no handoff cookie");
  return set.split(";")[0]!;
}

async function invite(owner: Adult, hid: string, email: string, grants: Grant[]): Promise<{ id: string; token: string }> {
  const r = await api.invite(owner, hid, { email, grants });
  expect(r.status).toBe(201);
  const b = await body<{ invitation: { id: string }; emailDelivery: string }>(r);
  expect(b.emailDelivery).toBe("sent");
  return { id: b.invitation.id, token: mailedToken(email) };
}

/** Invite + handoff + accept through the real routes; returns the caregiver membership id. */
async function invitedCaregiver(owner: Adult, hid: string, invitee: Adult, grants: Grant[]): Promise<{ membershipId: string; invitationId: string; token: string }> {
  const inv = await invite(owner, hid, invitee.email, grants);
  const r = await api.accept(`${invitee.cookie}; ${await handoffCookie(inv.token)}`);
  expect(r.status).toBe(201);
  return { membershipId: (await body<{ membershipId: string }>(r)).membershipId, invitationId: inv.id, token: inv.token };
}

async function fx<T extends pg.QueryResultRow>(statement: string, params: unknown[] = []): Promise<T[]> {
  return (await fixtureExec(t, statement, params)).rows as T[];
}

/** PRIVILEGED FIXTURE (controlled clock): moves an invitation 8 days into the past. */
async function ageInvitation(id: string): Promise<void> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  try {
    await c.query("begin");
    // Superuser-only, this transaction only: the immutability guard would refuse the
    // shift of the database-chosen timestamps (which is the point of the guard).
    await c.query("set local session_replication_role = replica");
    await c.query("update household_invitation set created_at = created_at - interval '8 days', expires_at = expires_at - interval '8 days' where id = $1", [id]);
    await c.query("commit");
  } finally {
    await c.end();
  }
}

const savedEnv = { DATABASE_URL: process.env.DATABASE_URL, APP_ORIGIN: process.env.APP_ORIGIN, MAIL_FROM: process.env.MAIL_FROM };

beforeAll(async () => {
  t = await createTestDb("invitations");
  h = createHarness(t);
  process.env.DATABASE_URL = t.appUrl;
  process.env.APP_ORIGIN = ORIGIN;
  process.env.MAIL_FROM ||= "Teka Edu (test) <ne-pas-repondre@teka-local.test>";
  resetEnvCacheForTests();
  const g = globalThis as Record<symbol, unknown>;
  delete g[Symbol.for("teka.db")];
  delete g[Symbol.for("teka.auth")];
  // LABELLED RECORDING MAILER (tests only): the routes' process-wide mailer.
  g[MAILER_KEY] = h.mailer;

  const a = await withHousehold("inv.owner.a", "Foyer A");
  const b = await withHousehold("inv.owner.b", "Foyer B");
  ownerA = a.a;
  hidA = a.hid;
  ownerB = b.a;
  hidB = b.hid;
  mila = await childId(await api.createChild(ownerA, hidA, "Mila", "PS"));
  noe = await childId(await api.createChild(ownerA, hidA, "Noé", "PS"));
  imani = await childId(await api.createChild(ownerA, hidA, "Imani", "GS"));
  sami = await childId(await api.createChild(ownerB, hidB, "Sami", "PS"));
});
afterAll(async () => {
  const g = globalThis as Record<symbol, { pool?: { end: () => Promise<void> } } | undefined>;
  await g[Symbol.for("teka.db")]?.pool?.end();
  delete g[Symbol.for("teka.db")];
  delete g[Symbol.for("teka.auth")];
  delete g[MAILER_KEY];
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetEnvCacheForTests();
  await t?.drop();
});
/**
 * PRIVILEGED FIXTURE (controlled clock): this suite creates far more invitations in
 * households A and B than the real limit of 20 per household per 24 h allows. Before each
 * test the creation time of the existing invitations is moved 25 h back (expiry
 * untouched), so earlier tests never consume a later test's daily allowance. The limit
 * itself is asserted in its own test.
 */
async function shiftDailyInvitationWindow(): Promise<void> {
  const c = new pg.Client({ connectionString: t.fixtureUrl });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query("update household_invitation set created_at = created_at - interval '25 hours'");
    await c.query("commit");
  } finally {
    await c.end();
  }
}

beforeEach(async () => {
  await resetRateLimits(h);
  await shiftDailyInvitationWindow();
});

/* ======================================================================== create */
describe("create (POST /api/v1/households/{hid}/invitations)", () => {
  it("owner: 201 pending with exactly the proposed grants; only the SHA-256 of the 32-byte token is stored; the e-mail names no child or household; audit and idempotency hold no secret", async () => {
    const email = uniqueEmail("inv.create");
    const key = randomUUID();
    const r = await api.invite(ownerA, hidA, { email: `  ${email.toUpperCase()} `, grants: [{ childId: mila, permission: "read" }] }, key);
    expect(r.status).toBe(201);
    expect(r.headers.get("cache-control")).toContain("no-store");
    const b = await body<{ invitation: { id: string; status: string; expiresAt: string }; grants: Grant[]; emailDelivery: string }>(r);
    expect(b).toMatchObject({ invitation: { status: "pending" }, grants: [{ childId: mila, permission: "read" }], emailDelivery: "sent" });
    const token = mailedToken(email); // canonical address (trimmed, lower case)
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    const [row] = await fx<{ token_hash: string; invited_email: string; status: string; days: number }>(
      "select token_hash, invited_email, status, round(extract(epoch from expires_at - created_at) / 86400)::int as days from household_invitation where id = $1",
      [b.invitation.id],
    );
    expect(row).toEqual({ token_hash: createHash("sha256").update(Buffer.from(token, "base64url")).digest("hex"), invited_email: email, status: "pending", days: 7 });
    expect(await fx("select child_id, permission from invitation_child_grant where invitation_id = $1", [b.invitation.id])).toEqual([{ child_id: mila, permission: "read" }]);
    // No secret (token) and no address in the audit trail or the idempotency record.
    const audit = await fx("select * from audit_event where target_id = $1", [b.invitation.id]);
    const idem = await fx("select * from idempotency_record where idempotency_key = $1", [key]);
    expect(audit).toEqual([expect.objectContaining({ action: "invitation.created", outcome: "success", actor_user_id: ownerA.actor.userId })]);
    expect(idem).toHaveLength(1);
    for (const blob of [JSON.stringify(audit), JSON.stringify(idem)]) {
      expect(blob).not.toContain(token);
      expect(blob).not.toContain(row!.token_hash);
    }
    expect(JSON.stringify(audit)).not.toContain(email);
    // Recorded mail: the link only (fragment), never a household label or child name.
    const mail = h.mailer.last("invitation", email)!;
    expect(mail.url).not.toMatch(/Mila|Foyer/);
  });

  it("idempotency: same key + same body replays (no second e-mail, emailDelivery not_resent); same key + other body 409; no key 400", async () => {
    const email = uniqueEmail("inv.idem");
    const key = randomUUID();
    const first = await api.invite(ownerA, hidA, { email, grants: [] }, key);
    expect(first.status).toBe(201);
    const sent = h.mailer.sent.filter((m) => m.to === email).length;
    const replay = await api.invite(ownerA, hidA, { email, grants: [] }, key);
    expect(replay.status).toBe(201);
    expect(replay.headers.get("idempotent-replay")).toBe("true");
    const rb = await body<{ invitation: { id: string }; emailDelivery: string }>(replay);
    expect(rb.emailDelivery).toBe("not_resent");
    expect(rb.invitation.id).toBe((await body<{ invitation: { id: string } }>(first)).invitation.id);
    expect(h.mailer.sent.filter((m) => m.to === email)).toHaveLength(sent);
    expect(await code(await api.invite(ownerA, hidA, { email, grants: [{ childId: mila, permission: "read" }] }, key))).toEqual([409, "idempotency_key_reused"]);
    expect(await code(await api.invite(ownerA, hidA, { email: uniqueEmail("nokey"), grants: [] }, null))).toEqual([400, "idempotency_key_required"]);
    expect((await fx<{ n: number }>("select count(*)::int as n from household_invitation where invited_email = $1", [email]))[0]!.n).toBe(1);
  });

  it("refusals before any write: self-invitation 422, pending address 409, unknown fields 422, duplicate child 422, other-household / unknown child 404, archived child 409 - each with a positive control", async () => {
    expect(await code(await api.invite(ownerA, hidA, { email: ownerA.email, grants: [] }))).toEqual([422, "self_invitation"]);
    const email = uniqueEmail("inv.dup");
    expect((await api.invite(ownerA, hidA, { email, grants: [] })).status).toBe(201); // positive control
    expect(await code(await api.invite(ownerA, hidA, { email, grants: [] }))).toEqual([409, "invitation_pending"]);
    for (const extra of [{ householdId: hidB }, { role: "owner" }, { status: "accepted" }, { expiresAt: "2099-01-01" }, { tokenHash: "a".repeat(64) }]) {
      expect(await code(await api.invite(ownerA, hidA, { email: uniqueEmail("x"), grants: [], ...extra })), JSON.stringify(extra)).toEqual([422, "unknown_field"]);
    }
    expect(await code(await api.invite(ownerA, hidA, { email: uniqueEmail("x"), grants: [{ childId: mila, permission: "read", membershipId: randomUUID() }] }))).toEqual([422, "unknown_field"]);
    const dup = await api.invite(ownerA, hidA, { email: uniqueEmail("x"), grants: [{ childId: mila, permission: "read" }, { childId: mila, permission: "record" }] });
    expect(await code(dup)).toEqual([422, "validation_failed"]);
    expect(JSON.stringify(await body(dup))).toContain("duplicate_child");
    // Manipulated child ids: B's child, a random uuid, a malformed id.
    expect(await code(await api.invite(ownerA, hidA, { email: uniqueEmail("x"), grants: [{ childId: sami, permission: "read" }] }))).toEqual([404, "not_found"]);
    expect(await code(await api.invite(ownerA, hidA, { email: uniqueEmail("x"), grants: [{ childId: randomUUID(), permission: "read" }] }))).toEqual([404, "not_found"]);
    expect((await api.invite(ownerA, hidA, { email: uniqueEmail("x"), grants: [{ childId: "nope", permission: "read" }] })).status).toBe(422);
    expect(await code(await api.invite(ownerA, hidA, { email: uniqueEmail("x"), grants: [{ childId: mila, permission: "admin" }] }))).toEqual([422, "validation_failed"]);
    // Archived child (its own household): 409; restored state is not touched here.
    const kito = await childId(await api.createChild(ownerA, hidA, "Kito"));
    expect((await api.archive(ownerA, kito, 1)).status).toBe(200);
    expect(await code(await api.invite(ownerA, hidA, { email: uniqueEmail("x"), grants: [{ childId: kito, permission: "read" }] }))).toEqual([409, "child_archived"]);
    expect((await api.invite(ownerA, hidA, { email: uniqueEmail("x"), grants: [{ childId: imani, permission: "record" }] })).status).toBe(201); // positive control
  });

  it("manipulated household ids: owner A on B's path, unknown and malformed household: the same 404; the owner of B can invite into B (positive control)", async () => {
    const b = { email: uniqueEmail("x"), grants: [] };
    expect(await code(await api.invite(ownerA, hidB, b))).toEqual([404, "not_found"]);
    expect(await code(await api.invite(ownerA, randomUUID(), b))).toEqual([404, "not_found"]);
    expect(await code(await api.invite(ownerA, "not-a-uuid", b))).toEqual([404, "not_found"]);
    expect((await api.invite(ownerB, hidB, b)).status).toBe(201);
    expect(await code(await api.invitations(ownerA, hidB))).toEqual([404, "not_found"]);
    expect((await api.invitations(ownerB, hidB)).status).toBe(200);
  });

  it("delivery failure is reported honestly (emailDelivery failed, audited), the invitation exists, no token persisted; a missing Origin is 403 and writes nothing", async () => {
    const g = globalThis as Record<symbol, unknown>;
    const failing: Mailer = { ...h.mailer, sendInvitation: () => Promise.reject(new Error("smtp down")) };
    g[MAILER_KEY] = failing;
    try {
      const email = uniqueEmail("inv.fail");
      const r = await api.invite(ownerA, hidA, { email, grants: [] });
      expect(r.status).toBe(201);
      const b = await body<{ invitation: { id: string }; emailDelivery: string }>(r);
      expect(b.emailDelivery).toBe("failed");
      expect(await fx("select action, outcome from audit_event where target_id = $1 order by id", [b.invitation.id])).toEqual([
        { action: "invitation.created", outcome: "success" },
        { action: "invitation.email_delivery", outcome: "failure" },
      ]);
    } finally {
      g[MAILER_KEY] = h.mailer;
    }
    const email = uniqueEmail("inv.origin");
    expect(await code(await api.invite(ownerA, hidA, { email, grants: [] }, randomUUID(), { origin: "" }))).toEqual([403, "origin_required"]);
    expect(await code(await api.invite(ownerA, hidA, { email, grants: [] }, randomUUID(), { origin: "http://evil.test" }))).toEqual([403, "origin_mismatch"]);
    expect(await fx("select id from household_invitation where invited_email = $1", [email])).toEqual([]);
  });

  it("rate limit: 20 invitations per household per 24 h (429 with Retry-After); other households unaffected", async () => {
    const o = await withHousehold("inv.rl", "Foyer RL");
    const [om] = await fx<{ id: string }>("select id from household_membership where household_id = $1 and role = 'owner'", [o.hid]);
    // PRIVILEGED FIXTURE: 20 recent invitations (database-chosen timestamps).
    await fx(
      "insert into household_invitation (household_id, invited_email, token_hash, inviter_membership_id, created_by_user_id) select $1, 'rl' || g || '@exemple.test', md5(g::text || $3) || md5($3 || g::text), $2, $3::uuid from generate_series(1, 20) g",
      [o.hid, om!.id, o.a.actor.userId],
    );
    const r = await api.invite(o.a, o.hid, { email: uniqueEmail("x"), grants: [] });
    expect(await code(r)).toEqual([429, "rate_limited"]);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await api.invite(ownerB, hidB, { email: uniqueEmail("x"), grants: [] })).status).toBe(201);
  });
});

/* ===================================================================== handoff */
describe("handoff (POST /api/v1/invitations/handoff) and the private cookie", () => {
  it("valid token: 204 and an HttpOnly, SameSite=Lax cookie scoped to exactly ONE path (/api/v1/invitations), 30 min; never echoed", async () => {
    const inv = await invite(ownerA, hidA, uniqueEmail("inv.handoff"), []);
    const r = await api.handoff(inv.token);
    expect(r.status).toBe(204);
    expect(r.headers.get("cache-control")).toContain("no-store");
    const set = r.headers.getSetCookie();
    expect(set).toHaveLength(1);
    expect(set[0]).toMatch(new RegExp(`^${INVITATION_COOKIE.replace(".", "\\.")}=${inv.token}; Path=/api/v1/invitations; Max-Age=1800; HttpOnly; SameSite=Lax$`));
    expect(await r.text()).toBe("");
  });

  it("malformed / wrong-length / missing token: 404 invitation_invalid and the cookie cleared; unknown field 422; no Origin 403", async () => {
    for (const bad of ["", "abc", "x".repeat(43) + "=", "A".repeat(44), Buffer.alloc(31).toString("base64url"), 12]) {
      const r = await api.handoff(bad);
      expect([String(bad).slice(0, 8), r.status]).toEqual([String(bad).slice(0, 8), typeof bad === "number" ? 422 : 404]);
      if (typeof bad !== "number") expect(r.headers.getSetCookie().join()).toMatch(/Max-Age=0/);
    }
    const r = await handoffRoute.POST(req("POST", "/api/v1/invitations/handoff", { body: { token: "x".repeat(43), extra: 1 } }));
    expect(await code(r)).toEqual([422, "unknown_field"]);
    expect(await code(await api.handoff(Buffer.alloc(32).toString("base64url"), { origin: "" }))).toEqual([403, "origin_required"]);
    // Clearing route: same single path, Max-Age=0.
    const c = await api.clear("x=y");
    expect(c.status).toBe(204);
    expect(c.headers.getSetCookie()).toEqual([expect.stringMatching(/^teka3c\.invitation=; Path=\/api\/v1\/invitations; Max-Age=0; HttpOnly; SameSite=Lax$/)]);
  });
});

/* ================================================================ preview/accept */
describe("preview and accept (addressee only)", () => {
  it("not signed in: 401 and the cookie is KEPT; an unrelated verified adult: 403 invitation_wrong_account, no detail, cookie cleared, nothing written; missing/forged cookie: 404 invitation_invalid", async () => {
    const invitee = uniqueEmail("inv.target");
    const inv = await invite(ownerA, hidA, invitee, [{ childId: mila, permission: "read" }]);
    const cookie = await handoffCookie(inv.token);
    const anon = await api.preview(cookie);
    expect(await code(anon)).toEqual([401, "unauthenticated"]);
    expect(anon.headers.getSetCookie().join()).not.toMatch(/teka3c\.invitation=;/);
    expect(await code(await api.accept(cookie))).toEqual([401, "unauthenticated"]);

    const stranger = await adult("inv.stranger");
    const wrong = await api.preview(`${stranger.cookie}; ${cookie}`);
    expect(await code(wrong)).toEqual([403, "invitation_wrong_account"]);
    const wb = await body(wrong);
    expect(JSON.stringify(wb)).not.toMatch(/Mila|Foyer|exemple|@/);
    expect(wrong.headers.getSetCookie().join()).toMatch(/teka3c\.invitation=; Path=\/api\/v1\/invitations; Max-Age=0/);
    expect(await code(await api.accept(`${stranger.cookie}; ${cookie}`))).toEqual([403, "invitation_wrong_account"]);
    expect(await fx("select id from household_membership where user_id = $1", [stranger.actor.userId])).toEqual([]);
    expect(await fx<{ status: string }>("select status from household_invitation where id = $1", [inv.id])).toEqual([{ status: "pending" }]);

    expect(await code(await api.preview(stranger.cookie))).toEqual([404, "invitation_invalid"]);
    expect(await code(await api.preview(`${stranger.cookie}; ${INVITATION_COOKIE}=not-a-token`))).toEqual([404, "invitation_invalid"]);
    expect(await code(await api.preview(`${stranger.cookie}; ${INVITATION_COOKIE}=${Buffer.alloc(32, 7).toString("base64url")}`))).toEqual([404, "invitation_invalid"]);
    // A token in the body is not a channel: strict body, 422.
    expect(await code(await api.accept(`${stranger.cookie}; ${cookie}`, { token: inv.token }))).toEqual([422, "unknown_field"]);
  });

  it("the intended adult: minimal preview (names + permission + expiry; no id, no household), then atomic acceptance: one caregiver membership, exactly the proposed grants, audit; cookie cleared", async () => {
    const care = await adult("inv.care.mila");
    const inv = await invite(ownerA, hidA, care.email, [{ childId: mila, permission: "read" }]);
    const cookie = `${care.cookie}; ${await handoffCookie(inv.token)}`;
    const p = await api.preview(cookie);
    expect(p.status).toBe(200);
    const pb = await body<{ status: string; grants: { preferredName: string; permission: string }[]; expiresAt: string }>(p);
    expect(Object.keys(pb).sort()).toEqual(["expiresAt", "grants", "status"]);
    expect([pb.status, pb.grants, typeof pb.expiresAt]).toEqual(["pending", [{ preferredName: "Mila", permission: "read" }], "string"]);
    const raw = JSON.stringify(pb);
    for (const leak of [hidA, mila, noe, "Noé", "Imani", "Foyer A", inv.id]) expect(raw).not.toContain(leak);
    expect(p.headers.getSetCookie().join()).not.toMatch(/Max-Age=0/);

    const a = await api.accept(cookie);
    expect(a.status).toBe(201);
    const ab = await body<{ householdId: string; membershipId: string; grants: Grant[] }>(a);
    expect(Object.keys(ab).sort()).toEqual(["grants", "householdId", "membershipId"]);
    expect([ab.householdId, ab.grants, typeof ab.membershipId]).toEqual([hidA, [{ childId: mila, permission: "read" }], "string"]);
    expect(a.headers.getSetCookie().join()).toMatch(/teka3c\.invitation=; Path=\/api\/v1\/invitations; Max-Age=0/);
    expect(await fx("select role, status, invitation_id, version from household_membership where id = $1", [ab.membershipId])).toEqual([
      { role: "caregiver", status: "active", invitation_id: inv.id, version: 1 },
    ]);
    expect(await fx("select child_id, permission, granted_by_user_id from child_grant where membership_id = $1 and revoked_at is null", [ab.membershipId])).toEqual([
      { child_id: mila, permission: "read", granted_by_user_id: ownerA.actor.userId },
    ]);
    expect(await fx("select status, accepted_by_user_id, accepted_membership_id from household_invitation where id = $1", [inv.id])).toEqual([
      { status: "accepted", accepted_by_user_id: care.actor.userId, accepted_membership_id: ab.membershipId },
    ]);
    expect(await fx("select action, outcome from audit_event where target_id = $1 and action = 'invitation.accepted'", [inv.id])).toEqual([{ action: "invitation.accepted", outcome: "success" }]);
    // Effective authorisation: only the granted child (read-only), the sibling stays a 404.
    expect((await api.child(care, mila)).status).toBe(200);
    expect(await code(await api.child(care, noe))).toEqual([404, "not_found"]);
    expect(await code(await api.child(care, sami))).toEqual([404, "not_found"]);
    const list = await body<{ items: { id: string }[]; myRole: string }>(await api.children(care, hidA));
    expect([list.myRole, list.items.map((c) => c.id)]).toEqual(["caregiver", [mila]]);
  });

  it("a caregiver has NO child access by default (empty invitation): empty list, every child 404", async () => {
    const care = await adult("inv.care.none");
    await invitedCaregiver(ownerA, hidA, care, []);
    const list = await body<{ items: unknown[] }>(await api.children(care, hidA));
    expect(list.items).toEqual([]);
    for (const c of [mila, noe, imani]) expect(await code(await api.child(care, c))).toEqual([404, "not_found"]);
    expect((await api.child(ownerA, mila)).status).toBe(200); // positive control
  });

  it("concurrent acceptance by the same adult x5: exactly one 201, four 200 replays with the SAME membership id; one membership, exact grants", async () => {
    const care = await adult("inv.care.race");
    const inv = await invite(ownerA, hidA, care.email, [
      { childId: mila, permission: "read" },
      { childId: noe, permission: "record" },
    ]);
    const cookie = `${care.cookie}; ${await handoffCookie(inv.token)}`;
    const results = await Promise.all(Array.from({ length: 5 }, () => api.accept(cookie)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 200, 200, 200, 201]);
    const bodies = await Promise.all(results.map((r) => body<{ membershipId: string }>(r)));
    const ids = new Set(bodies.map((b) => b.membershipId));
    expect(ids.size).toBe(1);
    const [mid] = [...ids];
    expect(await fx("select id from household_membership where user_id = $1", [care.actor.userId])).toEqual([{ id: mid }]);
    expect(await fx("select child_id, permission from child_grant where membership_id = $1 and revoked_at is null order by permission", [mid])).toEqual([
      { child_id: mila, permission: "read" },
      { child_id: noe, permission: "record" },
    ]);
    results.forEach((r, i) => {
      if (r.status === 200) expect(bodies[i]).toEqual({ membershipId: mid, replay: true });
    });
  });

  it("accept vs revoke race: exactly one outcome wins; the database is consistent either way (repeated)", async () => {
    for (let i = 0; i < 4; i++) {
      const care = await adult(`inv.care.ar${i}`);
      const inv = await invite(ownerA, hidA, care.email, [{ childId: mila, permission: "read" }]);
      const cookie = `${care.cookie}; ${await handoffCookie(inv.token)}`;
      const [acc, rev] = await Promise.all([api.accept(cookie), api.revoke(ownerA, hidA, inv.id)]);
      const outcome = [acc.status, rev.status];
      const [row] = await fx<{ status: string }>("select status from household_invitation where id = $1", [inv.id]);
      const members = await fx("select id from household_membership where user_id = $1 and household_id = $2", [care.actor.userId, hidA]);
      if (acc.status === 201) {
        expect([outcome, (await body(rev)).code, row!.status, members.length]).toEqual([[201, 409], "invitation_not_pending", "accepted", 1]);
      } else {
        expect([outcome, (await body(acc)).code, row!.status, members.length]).toEqual([[410, 200], "invitation_revoked", "revoked", 0]);
      }
    }
  });

  it("revoked invitation: 410 invitation_revoked on preview and accept (cookie cleared), nothing written; revoking again is 409; the owner list says revoked", async () => {
    const care = await adult("inv.care.revoked");
    const inv = await invite(ownerA, hidA, care.email, [{ childId: mila, permission: "read" }]);
    const cookie = `${care.cookie}; ${await handoffCookie(inv.token)}`;
    expect((await api.preview(cookie)).status).toBe(200); // positive control before revocation
    expect(await body(await api.revoke(ownerA, hidA, inv.id))).toEqual({ status: "revoked" });
    const p = await api.preview(cookie);
    expect(await code(p)).toEqual([410, "invitation_revoked"]);
    expect(p.headers.getSetCookie().join()).toMatch(/Max-Age=0/);
    expect(await code(await api.accept(cookie))).toEqual([410, "invitation_revoked"]);
    expect(await code(await api.revoke(ownerA, hidA, inv.id))).toEqual([409, "invitation_not_pending"]);
    expect(await fx("select id from household_membership where user_id = $1", [care.actor.userId])).toEqual([]);
    const items = (await body<{ items: { id: string; status: string }[] }>(await api.invitations(ownerA, hidA))).items;
    expect(items.find((x) => x.id === inv.id)?.status).toBe("revoked");
  });

  it("expired invitation (controlled clock): 410 invitation_expired, nothing written; the owner list says expired; a resend creates a NEW invitation and retires the old row (history kept)", async () => {
    const care = await adult("inv.care.expired");
    const inv = await invite(ownerA, hidA, care.email, [{ childId: mila, permission: "read" }]);
    const cookie = `${care.cookie}; ${await handoffCookie(inv.token)}`;
    await ageInvitation(inv.id);
    const p = await api.preview(cookie);
    expect(await code(p)).toEqual([410, "invitation_expired"]);
    expect(p.headers.getSetCookie().join()).toMatch(/Max-Age=0/);
    expect(await code(await api.accept(cookie))).toEqual([410, "invitation_expired"]);
    expect(await code(await api.revoke(ownerA, hidA, inv.id))).toEqual([409, "invitation_not_pending"]);
    expect((await body<{ items: { id: string; status: string }[] }>(await api.invitations(ownerA, hidA))).items.find((x) => x.id === inv.id)?.status).toBe("expired");
    // Resend: the derived-expired pending row no longer blocks the address.
    const again = await invite(ownerA, hidA, care.email, [{ childId: mila, permission: "read" }]);
    expect(await fx("select id, status, retired_at is not null as retired from household_invitation where invited_email = $1 order by created_at", [care.email])).toEqual([
      { id: inv.id, status: "expired", retired: true },
      { id: again.id, status: "pending", retired: false },
    ]);
    // The old token still answers "expired"; the new one works.
    expect(await code(await api.accept(cookie))).toEqual([410, "invitation_expired"]);
    expect((await api.accept(`${care.cookie}; ${await handoffCookie(again.token)}`)).status).toBe(201);
  });

  it("concurrent resends after expiry (different keys): exactly one new pending invitation, the other 409 invitation_pending; one retired row", async () => {
    const email = uniqueEmail("inv.resend");
    const inv = await invite(ownerA, hidA, email, []);
    await ageInvitation(inv.id);
    const [r1, r2] = await Promise.all([api.invite(ownerA, hidA, { email, grants: [] }), api.invite(ownerA, hidA, { email, grants: [] })]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    expect((await body(r1.status === 409 ? r1 : r2)).code).toBe("invitation_pending");
    expect(await fx("select status from household_invitation where invited_email = $1 order by created_at", [email])).toEqual([{ status: "expired" }, { status: "pending" }]);
  });

  it("stale grants: a proposed child archived after the invitation -> preview and accept 409 invitation_grants_stale, nothing written", async () => {
    const care = await adult("inv.care.stale");
    const lio = await childId(await api.createChild(ownerA, hidA, "Lio"));
    const inv = await invite(ownerA, hidA, care.email, [{ childId: lio, permission: "read" }]);
    const cookie = `${care.cookie}; ${await handoffCookie(inv.token)}`;
    expect((await api.archive(ownerA, lio, 1)).status).toBe(200);
    expect(await code(await api.preview(cookie))).toEqual([409, "invitation_grants_stale"]);
    expect(await code(await api.accept(cookie))).toEqual([409, "invitation_grants_stale"]);
    expect(await fx("select id from household_membership where user_id = $1", [care.actor.userId])).toEqual([]);
    expect(await fx<{ status: string }>("select status from household_invitation where id = $1", [inv.id])).toEqual([{ status: "pending" }]);
  });

  it("an adult who is already a member (here: invited twice into the same household after accepting) cannot be invited again (409 already_member)", async () => {
    const care = await adult("inv.care.twice");
    await invitedCaregiver(ownerA, hidA, care, []);
    expect(await code(await api.invite(ownerA, hidA, { email: care.email, grants: [] }))).toEqual([409, "already_member"]);
    expect(await code(await api.invite(ownerA, hidA, { email: ownerA.email, grants: [] }))).toEqual([422, "self_invitation"]);
  });

  it("token handoff BEFORE authentication is retained until success: sign-up -> 401 (kept) -> e-mail verification -> sign-in -> preview -> accept", async () => {
    const email = uniqueEmail("inv.newcomer");
    const inv = await invite(ownerA, hidA, email, [{ childId: noe, permission: "read" }]);
    const invCookie = await handoffCookie(inv.token);
    expect((await signUp(h, email)).status).toBe(200);
    // Not verified yet: no session can be opened at all (the library refuses sign-in).
    const early = await signIn(h, email);
    expect(early.res.status).toBe(403);
    const anon = await api.preview(invCookie);
    expect(await code(anon)).toEqual([401, "unauthenticated"]);
    expect(anon.headers.getSetCookie().length).toBe(0);
    expect((await verifyFromMail(h, email)).status).toBe(302);
    const { res, cookie } = await signIn(h, email, GOOD_PASSWORD);
    expect(res.status).toBe(200);
    expect((await api.preview(`${cookie}; ${invCookie}`)).status).toBe(200);
    expect((await api.accept(`${cookie}; ${invCookie}`)).status).toBe(201);
  });

  // Phase 3B.3 (intentional adaptation): a verification change now also DELETES the adult's
  // sessions (security-epoch trigger), so the old session is unauthenticated (401) rather
  // than 403 email_unverified, and it is NOT revived when the address is verified again.
  it("a session whose adult became unverified: 401 (session revoked) and the cookie is KEPT (nothing written)", async () => {
    const care = await adult("inv.care.unverified");
    const inv = await invite(ownerA, hidA, care.email, []);
    const handoff = await handoffCookie(inv.token);
    const cookie = `${care.cookie}; ${handoff}`;
    await fx("update auth_user set email_verified = false where id = $1", [care.actor.userId]); // PRIVILEGED FIXTURE
    try {
      const r = await api.preview(cookie);
      expect(await code(r)).toEqual([401, "unauthenticated"]);
      expect(r.headers.getSetCookie().join()).not.toMatch(/teka3c\.invitation=;/);
      expect(await code(await api.accept(cookie))).toEqual([401, "unauthenticated"]);
      expect(await fx("select id from household_membership where user_id = $1", [care.actor.userId])).toEqual([]);
    } finally {
      await fx("update auth_user set email_verified = true where id = $1", [care.actor.userId]);
    }
    expect(await code(await api.accept(cookie))).toEqual([401, "unauthenticated"]); // flip-back: the old session stays revoked
    await resetRateLimits(h);
    const fresh = await signIn(h, care.email, GOOD_PASSWORD);
    expect(fresh.res.status).toBe(200);
    expect((await api.accept(`${fresh.cookie}; ${handoff}`)).status).toBe(201); // positive control: a new sign-in once verified again
  });

  it("preview/accept attempts are rate limited per adult (429 Retry-After)", async () => {
    const care = await adult("inv.care.rl");
    const inv = await invite(ownerA, hidA, care.email, []);
    const cookie = `${care.cookie}; ${await handoffCookie(inv.token)}`;
    expect((await api.preview(cookie)).status).toBe(200);
    await fx("update auth_rate_limit set count = 30 where key = $1", [`teka:invitation-access:${care.actor.userId}`]);
    const r = await api.preview(cookie);
    expect(await code(r)).toEqual([429, "rate_limited"]);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await code(await api.accept(cookie))).toEqual([429, "rate_limited"]);
    expect(await fx("select id from household_membership where user_id = $1", [care.actor.userId])).toEqual([]);
  });
});

/* ======================================================= replay never restores */
describe("same-recipient replay never resurrects access", () => {
  it("after the owner revoked the grant: replay -> 200 with the same membership id, the grant stays revoked, the child stays 404", async () => {
    const care = await adult("inv.replay.grant");
    const c = await invitedCaregiver(ownerA, hidA, care, [{ childId: mila, permission: "read" }]);
    expect((await api.child(care, mila)).status).toBe(200);
    const v = (await body<{ items: { membershipId: string; version: number }[] }>(await api.members(ownerA, hidA))).items.find((m) => m.membershipId === c.membershipId)!.version;
    expect((await api.grants(ownerA, hidA, c.membershipId, { grants: [], expectedVersion: v })).status).toBe(200);
    expect(await code(await api.child(care, mila))).toEqual([404, "not_found"]); // same live session, next request
    const cookie = `${care.cookie}; ${await handoffCookie(c.token)}`;
    expect(await body(await api.preview(cookie))).toEqual({ status: "accepted" });
    const r = await api.accept(`${care.cookie}; ${await handoffCookie(c.token)}`);
    expect([r.status, await body(r)]).toEqual([200, { membershipId: c.membershipId, replay: true }]);
    expect(await fx("select count(*)::int as n from child_grant where membership_id = $1 and revoked_at is null", [c.membershipId])).toEqual([{ n: 0 }]);
    expect(await code(await api.child(care, mila))).toEqual([404, "not_found"]);
  });

  it("after the owner removed the member: replay -> 200 same membership id, membership stays removed, no new membership, household 404", async () => {
    const care = await adult("inv.replay.removed");
    const c = await invitedCaregiver(ownerA, hidA, care, [{ childId: mila, permission: "record" }]);
    expect((await api.remove(ownerA, hidA, c.membershipId, 1)).status).toBe(204);
    const r = await api.accept(`${care.cookie}; ${await handoffCookie(c.token)}`);
    expect([r.status, await body(r)]).toEqual([200, { membershipId: c.membershipId, replay: true }]);
    expect(await fx("select id, status from household_membership where user_id = $1", [care.actor.userId])).toEqual([{ id: c.membershipId, status: "removed" }]);
    expect(await code(await api.members(care, hidA))).toEqual([404, "not_found"]);
    expect(await code(await api.child(care, mila))).toEqual([404, "not_found"]);
  });
});

/* ================================================================ members/grants */
describe("members list, grant replacement, removal and leave", () => {
  let reader: Adult;
  let readerMid: string;
  let other: Adult;
  let otherMid: string;

  beforeAll(async () => {
    reader = await adult("mem.reader");
    readerMid = (await invitedCaregiver(ownerA, hidA, reader, [{ childId: mila, permission: "read" }])).membershipId;
    other = await adult("mem.other");
    otherMid = (await invitedCaregiver(ownerA, hidA, other, [{ childId: noe, permission: "record" }])).membershipId;
  });

  it("owner sees every address, version and grant; a caregiver sees masked addresses of others and ONLY their own grants (no ungranted child name)", async () => {
    const owner = await body<{ myRole: string; items: { membershipId: string; role: string; email: string; isMe: boolean; version: number | null; grants: { preferredName: string }[] | null }[] }>(
      await api.members(ownerA, hidA),
    );
    expect(owner.myRole).toBe("owner");
    expect(owner.items[0]).toMatchObject({ role: "owner", email: ownerA.email, isMe: true, grants: null });
    const r = owner.items.find((m) => m.membershipId === readerMid)!;
    expect(r).toMatchObject({ role: "caregiver", email: reader.email, version: 1, grants: [{ preferredName: "Mila", permission: "read" }] });
    expect(owner.items.find((m) => m.membershipId === otherMid)).toMatchObject({ email: other.email, grants: [{ preferredName: "Noé", permission: "record" }] });

    const asReader = await api.members(reader, hidA);
    const rb = await body<{ myRole: string; items: { membershipId: string; email: string; isMe: boolean; version: number | null; grants: unknown }[] }>(asReader);
    expect(rb.myRole).toBe("caregiver");
    expect(rb.items.find((m) => m.isMe)).toMatchObject({ membershipId: readerMid, email: reader.email, version: null, grants: [{ preferredName: "Mila", permission: "read" }] });
    for (const m of rb.items.filter((x) => !x.isMe)) {
      expect(m.email).toMatch(/^.•••@exemple\.test$/);
      expect([m.version, m.grants]).toEqual([null, null]);
    }
    const raw = JSON.stringify(rb);
    for (const leak of ["Noé", "Imani", noe, imani, ownerA.email, other.email]) expect(raw).not.toContain(leak);
    // Non-member and manipulated household: the same 404.
    expect(await code(await api.members(ownerB, hidA))).toEqual([404, "not_found"]);
    expect(await code(await api.members(reader, hidB))).toEqual([404, "not_found"]);
    expect((await api.members(ownerB, hidB)).status).toBe(200); // positive control
  });

  it("replace grants: read -> record and add a sibling (effective at once); stale version 409 with currentVersion; the record permission is a database predicate only (no learning-record endpoint exists yet)", async () => {
    const before = await fx<{ version: number }>("select version from household_membership where id = $1", [readerMid]);
    const v = before[0]!.version;
    const r = await api.grants(ownerA, hidA, readerMid, { grants: [{ childId: mila, permission: "record" }, { childId: imani, permission: "read" }], expectedVersion: v });
    expect(r.status).toBe(200);
    expect(await body(r)).toEqual({ version: v + 1, grants: [{ childId: mila, permission: "record" }, { childId: imani, permission: "read" }] });
    expect((await api.child(reader, imani)).status).toBe(200);
    expect((await body<{ access: string }>(await api.child(reader, mila))).access).toBe("record");
    // History: the old read grant is revoked (kept), a new record grant exists.
    expect(await fx("select permission, revoked_at is not null as revoked from child_grant where membership_id = $1 and child_id = $2 order by granted_at", [readerMid, mila])).toEqual([
      { permission: "read", revoked: true },
      { permission: "record", revoked: false },
    ]);
    const stale = await api.grants(ownerA, hidA, readerMid, { grants: [], expectedVersion: v });
    expect(await body(stale)).toMatchObject({ status: 409, code: "version_conflict", currentVersion: v + 1 });
    expect((await api.child(reader, imani)).status).toBe(200); // nothing overwritten
    // Same desired set: 200, nothing written, version unchanged.
    const same = await api.grants(ownerA, hidA, readerMid, { grants: [{ childId: imani, permission: "read" }, { childId: mila, permission: "record" }], expectedVersion: v + 1 });
    expect((await body<{ version: number }>(same)).version).toBe(v + 1);
  });

  it("grant refusals: caregiver 403 (audited), other household's membership / child 404, owner membership 409 not_caregiver, new access to an archived child 409, unknown fields 422", async () => {
    const [v] = await fx<{ version: number }>("select version from household_membership where id = $1", [otherMid]);
    const ok = { grants: [{ childId: noe, permission: "record" }], expectedVersion: v!.version };
    expect(await code(await api.grants(reader, hidA, otherMid, ok))).toEqual([403, "forbidden"]);
    expect(await code(await api.grants(ownerB, hidA, otherMid, ok))).toEqual([404, "not_found"]);
    expect(await code(await api.grants(ownerB, hidB, otherMid, ok))).toEqual([404, "not_found"]); // A's membership under B's path
    expect(await code(await api.grants(ownerA, hidA, otherMid, { grants: [{ childId: sami, permission: "read" }], expectedVersion: v!.version }))).toEqual([404, "not_found"]);
    const [ownerMid] = await fx<{ id: string }>("select id from household_membership where household_id = $1 and role = 'owner'", [hidA]);
    expect(await code(await api.grants(ownerA, hidA, ownerMid!.id, { grants: [], expectedVersion: 1 }))).toEqual([409, "not_caregiver"]);
    expect(await code(await api.grants(ownerA, hidA, otherMid, { ...ok, membershipRole: "owner" }))).toEqual([422, "unknown_field"]);
    expect(await code(await api.grants(ownerA, hidA, otherMid, { ...ok, householdId: hidB }))).toEqual([422, "unknown_field"]);
    const zoe = await childId(await api.createChild(ownerA, hidA, "Zoé"));
    expect((await api.archive(ownerA, zoe, 1)).status).toBe(200);
    expect(await code(await api.grants(ownerA, hidA, otherMid, { grants: [{ childId: zoe, permission: "read" }], expectedVersion: v!.version }))).toEqual([409, "child_archived"]);
    expect((await api.grants(ownerA, hidA, otherMid, ok)).status).toBe(200); // positive control (no change)
    expect(await fx("select action, outcome, reason from audit_event where actor_user_id = $1 and action = 'grant.replaced'", [reader.actor.userId])).toEqual([
      { action: "grant.replaced", outcome: "denied", reason: "forbidden" },
    ]);
  });

  it("remove: owner cannot remove themself (409 last_owner); caregiver cannot remove (403); owner removes a caregiver (204): grants revoked, membership kept as history, access gone on the next request; removing again 409", async () => {
    const [ownerMid] = await fx<{ id: string }>("select id from household_membership where household_id = $1 and role = 'owner'", [hidA]);
    expect(await code(await api.remove(ownerA, hidA, ownerMid!.id, 1))).toEqual([409, "last_owner"]);
    const victim = await adult("mem.victim");
    const c = await invitedCaregiver(ownerA, hidA, victim, [{ childId: imani, permission: "read" }]);
    expect(await code(await api.remove(reader, hidA, c.membershipId, 1))).toEqual([403, "forbidden"]);
    expect(await code(await api.remove(ownerB, hidB, c.membershipId, 1))).toEqual([404, "not_found"]);
    expect(await body(await api.remove(ownerA, hidA, c.membershipId, 99))).toMatchObject({ code: "version_conflict", currentVersion: 1 });
    expect((await api.child(victim, imani)).status).toBe(200);
    const r = await api.remove(ownerA, hidA, c.membershipId, 1);
    expect(r.status).toBe(204);
    expect(await r.text()).toBe("");
    expect(await fx("select status, ended_at is not null as ended, version from household_membership where id = $1", [c.membershipId])).toEqual([{ status: "removed", ended: true, version: 2 }]);
    expect(await fx("select count(*)::int as n from child_grant where membership_id = $1 and revoked_at is null", [c.membershipId])).toEqual([{ n: 0 }]);
    expect(await code(await api.child(victim, imani))).toEqual([404, "not_found"]);
    expect(await code(await api.remove(ownerA, hidA, c.membershipId, 2))).toEqual([409, "member_not_active"]);
    expect(await fx("select action from audit_event where target_id = $1 and action = 'member.removed'", [c.membershipId])).toEqual([{ action: "member.removed" }]);
  });

  it("leave: the owner cannot leave (409 last_owner); a caregiver leaves (204): grants revoked, history kept, then 404; re-invitation creates a NEW membership (never reactivates the old one)", async () => {
    expect(await code(await api.leave(ownerA, hidA))).toEqual([409, "last_owner"]);
    const leaver = await adult("mem.leaver");
    const c = await invitedCaregiver(ownerA, hidA, leaver, [{ childId: mila, permission: "read" }]);
    expect(await code(await api.leave(leaver, hidB))).toEqual([404, "not_found"]);
    expect((await api.leave(leaver, hidA)).status).toBe(204);
    expect(await fx("select status from household_membership where id = $1", [c.membershipId])).toEqual([{ status: "left" }]);
    expect(await code(await api.child(leaver, mila))).toEqual([404, "not_found"]);
    expect(await code(await api.leave(leaver, hidA))).toEqual([404, "not_found"]);
    const again = await invitedCaregiver(ownerA, hidA, leaver, []);
    expect(again.membershipId).not.toBe(c.membershipId);
    expect(await fx("select status from household_membership where user_id = $1 order by created_at", [leaver.actor.userId])).toEqual([{ status: "left" }, { status: "active" }]);
    expect(await code(await api.child(leaver, mila))).toEqual([404, "not_found"]); // no grant restored
  });
});

/* ===================================================== revocation during a write */
describe("session revoked while a new protected write waits for its row lock (real handlers)", () => {
  async function holdLock(statement: string, params: unknown[]): Promise<{ release: () => Promise<void> }> {
    const c = new pg.Client({ connectionString: t.fixtureUrl });
    await c.connect();
    await c.query("begin");
    const r = await c.query(statement, params);
    expect(r.rowCount).toBe(1);
    return {
      release: async () => {
        await c.query("commit");
        await c.end();
      },
    };
  }
  async function blockedOn(like: string): Promise<void> {
    const deadline = Date.now() + 15_000;
    for (;;) {
      const r = await fx<{ n: number }>(
        "select count(*)::int as n from pg_stat_activity where datname = current_database() and usename = 'teka_app' and wait_event_type = 'Lock' and query ilike $1",
        [like],
      );
      if (r[0]!.n > 0) return;
      if (Date.now() > deadline) throw new Error(`the request never waited for the lock (${like})`);
      await new Promise((res) => setTimeout(res, 20));
    }
  }

  it("grant replacement: positive control 200 with the lock; with the owner's session deleted while waiting -> 401, nothing written (grants, version, audit)", async () => {
    const owner = await withHousehold("race.owner", "Foyer R");
    const kid = await childId(await api.createChild(owner.a, owner.hid, "Ana"));
    const care = await adult("race.care");
    const c = await invitedCaregiver(owner.a, owner.hid, care, []);
    // Positive control: same lock, no revocation.
    let lock = await holdLock("select id from household_membership where id = $1 for update", [c.membershipId]);
    const ok = api.grants(owner.a, owner.hid, c.membershipId, { grants: [{ childId: kid, permission: "read" }], expectedVersion: 1 });
    await blockedOn("%household_membership%for update%");
    await lock.release();
    expect((await ok).status).toBe(200);
    // Revocation while waiting.
    lock = await holdLock("select id from household_membership where id = $1 for update", [c.membershipId]);
    const pending = api.grants(owner.a, owner.hid, c.membershipId, { grants: [], expectedVersion: 2 });
    await blockedOn("%household_membership%for update%");
    await fx("delete from auth_session where user_id = $1", [owner.a.actor.userId]);
    await lock.release();
    const r = await pending;
    expect(await code(r)).toEqual([401, "unauthenticated"]);
    expect(await fx("select version from household_membership where id = $1", [c.membershipId])).toEqual([{ version: 2 }]);
    expect(await fx("select permission from child_grant where membership_id = $1 and revoked_at is null", [c.membershipId])).toEqual([{ permission: "read" }]);
    expect(await fx("select id from audit_event where request_id = $1", [r.headers.get("x-request-id")])).toEqual([]);
  });

  it("acceptance: with the invitee's session deleted while waiting for the invitation lock -> 401, no membership, invitation still pending; positive control 201", async () => {
    const care = await adult("race.invitee");
    const inv = await invite(ownerA, hidA, care.email, [{ childId: mila, permission: "read" }]);
    const cookie = `${care.cookie}; ${await handoffCookie(inv.token)}`;
    let lock = await holdLock("select id from household_invitation where id = $1 for update", [inv.id]);
    const pending = api.accept(cookie);
    await blockedOn("%household_invitation%for update%");
    await fx("delete from auth_session where user_id = $1", [care.actor.userId]);
    await lock.release();
    expect(await code(await pending)).toEqual([401, "unauthenticated"]);
    expect(await fx("select id from household_membership where user_id = $1", [care.actor.userId])).toEqual([]);
    expect(await fx("select status from household_invitation where id = $1", [inv.id])).toEqual([{ status: "pending" }]);
    // Positive control: a fresh session, same lock, no revocation.
    const fresh = await signIn(h, care.email);
    lock = await holdLock("select id from household_invitation where id = $1 for update", [inv.id]);
    const ok = api.accept(`${fresh.cookie}; ${await handoffCookie(inv.token)}`);
    await blockedOn("%household_invitation%for update%");
    await lock.release();
    expect((await ok).status).toBe(201);
  });

  it("invitation creation waiting on the household's creation lock: positive control 201; owner session deleted while waiting -> 401, no invitation, no e-mail, no idempotency record", async () => {
    const owner = await withHousehold("race.creator", "Foyer C");
    const kid = await childId(await api.createChild(owner.a, owner.hid, "Ola"));
    const LOCK = "select 1 as locked from (select pg_advisory_xact_lock(hashtextextended('teka.invitations:' || $1, 0))) x";
    let lock = await holdLock(LOCK, [owner.hid]);
    const okEmail = uniqueEmail("race.ok");
    const ok = api.invite(owner.a, owner.hid, { email: okEmail, grants: [{ childId: kid, permission: "read" }] });
    await blockedOn("%pg_advisory_xact_lock%");
    await lock.release();
    expect((await ok).status).toBe(201);
    lock = await holdLock(LOCK, [owner.hid]);
    const email = uniqueEmail("race.revoked");
    const key = randomUUID();
    const pending = api.invite(owner.a, owner.hid, { email, grants: [{ childId: kid, permission: "read" }] }, key);
    await blockedOn("%pg_advisory_xact_lock%");
    await fx("delete from auth_session where user_id = $1", [owner.a.actor.userId]);
    await lock.release();
    expect(await code(await pending)).toEqual([401, "unauthenticated"]);
    expect(await fx("select id from household_invitation where invited_email = $1", [email])).toEqual([]);
    expect(await fx("select id from idempotency_record where idempotency_key = $1", [key])).toEqual([]);
    expect(h.mailer.sent.filter((m) => m.to === email)).toEqual([]);
  });

  it("a revoke waiting behind another transaction's row lock still revokes once the lock is released; the acceptance then answers 410 invitation_revoked", async () => {
    const care = await adult("race.order");
    const inv = await invite(ownerA, hidA, care.email, []);
    const cookie = `${care.cookie}; ${await handoffCookie(inv.token)}`;
    const lock = await holdLock("select id from household_invitation where id = $1 for update", [inv.id]);
    const revoking = api.revoke(ownerA, hidA, inv.id);
    await blockedOn("%household_invitation%for update%");
    await lock.release();
    expect((await revoking).status).toBe(200);
    expect(await code(await api.accept(cookie))).toEqual([410, "invitation_revoked"]);
  });
});
