/**
 * Household services against real PostgreSQL with real authenticated actors.
 * Covers atomic provisioning, idempotency (same key / changed body), concurrency with
 * different and identical keys, rollback, and cross-household isolation (404).
 *
 * Phase 3B.1 provenance: services now run inside the real request context (inCtx, as
 * teka_app under FORCE ROW LEVEL SECURITY). The ground-truth counts used to read the
 * table owner's view (migratorHandle); FORCE RLS intentionally hides every household row
 * from the owner, so they now read through the labelled privileged fixture connection
 * (superuser, disposable database only). No assertion was removed or weakened.
 */
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/server/actor/actor";
import { auditEvent, household, householdMembership, idempotencyRecord } from "@/server/db/schema";
import { createInitialHousehold, getHouseholdForActor, listMyHouseholds } from "@/server/services/households";
import { createHarness, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { actorFor, inCtx, resetRateLimits, verifiedAdult } from "./helpers/flows";
import { createTestDb, type TestDb } from "./helpers/test-db";

let t: TestDb;
let h: Harness;
beforeAll(async () => {
  t = await createTestDb("hh");
  h = createHarness(t);
});
afterAll(async () => t?.drop());
beforeEach(async () => resetRateLimits(h));

async function adult(label: string): Promise<{ actor: Actor; cookie: string }> {
  await resetRateLimits(h);
  return verifiedAdult(h, uniqueEmail(label));
}

const create = (actor: Actor, displayName: string | null, key: string, requestId: string) =>
  inCtx(h, actor, (tx) => createInitialHousehold(tx, actor, { displayName }, key, requestId));

async function counts(userId: string) {
  // PRIVILEGED FIXTURE READ (ground truth; not an authorisation assertion).
  const fx = t.fixtureHandle();
  const m = await fx.db.select().from(householdMembership).where(eq(householdMembership.userId, userId));
  const hh = await fx.db.select().from(household).where(eq(household.createdByUserId, userId));
  const idem = await fx.db.select().from(idempotencyRecord).where(eq(idempotencyRecord.actorUserId, userId));
  const audit = await fx.db.select().from(auditEvent).where(sql`${auditEvent.actorUserId} = ${userId} and ${auditEvent.action} = 'household.create_initial'`);
  return { memberships: m, households: hh, idempotency: idem, audit };
}

describe("initial household provisioning", () => {
  it("creates the household and the active owner membership atomically, with audit and idempotency record", async () => {
    const { actor, cookie } = await adult("create");
    const key = randomUUID();
    const r = await create(actor, "Notre famille", key, "req_test");
    expect(r).toMatchObject({ kind: "created", status: 201, body: { role: "owner", version: 1 } });
    const c = await counts(actor.userId);
    expect(c.households).toHaveLength(1);
    expect(c.memberships).toEqual([expect.objectContaining({ householdId: c.households[0]!.id, role: "owner", status: "active" })]);
    expect(c.idempotency).toHaveLength(1);
    expect(c.audit.filter((a) => a.outcome === "success")).toHaveLength(1);
    // A fresh resolution of the same session (as after a page reload) sees the membership.
    const views = await inCtx(h, actor, (tx) => listMyHouseholds(tx, actor));
    expect(views).toEqual([expect.objectContaining({ id: c.households[0]!.id, displayName: "Notre famille", myRole: "owner" })]);
    expect((await actorFor(h, cookie))?.memberships).toEqual([{ householdId: c.households[0]!.id, role: "owner" }]);
  });

  it("replays the same key with the same body, and answers 409 for the same key with another body", async () => {
    const { actor } = await adult("idem");
    const key = randomUUID();
    const first = await create(actor, "Maison A", key, "req_1");
    const replay = await create(actor, "Maison A", key, "req_2");
    expect(first.kind).toBe("created");
    expect(replay).toEqual({ kind: "replayed", status: 201, body: first.kind === "created" ? first.body : null });
    const changed = await create(actor, "Maison B", key, "req_3");
    expect(changed).toEqual({ kind: "conflict", code: "idempotency_key_reused" });
    expect((await counts(actor.userId)).households).toHaveLength(1);
  });

  it("refuses a second initial household with a different key", async () => {
    const { actor } = await adult("second");
    expect((await create(actor, null, randomUUID(), "r1")).kind).toBe("created");
    const again = await create(actor, null, randomUUID(), "r2");
    expect(again).toEqual({ kind: "conflict", code: "initial_household_exists" });
    const c = await counts(actor.userId);
    expect(c.households).toHaveLength(1);
    expect(c.audit.filter((a) => a.outcome === "denied")).toHaveLength(1);
  });

  it("serialises simultaneous requests with DIFFERENT keys: exactly one household", async () => {
    const { actor } = await adult("race");
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => create(actor, `Course ${i}`, randomUUID(), `race_${i}`)));
    expect(results.filter((r) => r.kind === "created")).toHaveLength(1);
    expect(results.filter((r) => r.kind === "conflict" && r.code === "initial_household_exists")).toHaveLength(5);
    const c = await counts(actor.userId);
    expect(c.households).toHaveLength(1);
    expect(c.memberships).toHaveLength(1);
  });

  it("serialises simultaneous retries with the SAME key: one creation, the others replay it", async () => {
    const { actor } = await adult("samekey");
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 5 }, () => create(actor, "Retry", key, "same")));
    const created = results.filter((r) => r.kind === "created");
    expect(created).toHaveLength(1);
    const id = created[0]!.kind === "created" ? created[0]!.body.id : "";
    // Every other request is an actual replay of that same response (none is a conflict or denial).
    const replayed = results.filter((x) => x.kind === "replayed");
    expect(replayed).toHaveLength(results.length - 1);
    for (const r of replayed) expect(r).toEqual({ kind: "replayed", status: 201, body: { id, role: "owner", version: 1 } });
    const c = await counts(actor.userId);
    expect(c.households).toHaveLength(1);
    expect(c.idempotency).toHaveLength(1);
  });

  it("rolls everything back when a database constraint fails (no orphan household, no record)", async () => {
    const { actor } = await adult("rollback");
    // Bypasses the request contract on purpose: 41 characters violate the database CHECK.
    await expect(create(actor, "x".repeat(41), randomUUID(), "rb")).rejects.toThrow();
    const c = await counts(actor.userId);
    expect(c).toMatchObject({ households: [], memberships: [], idempotency: [], audit: [] });
    // The adult can still create the household afterwards.
    expect((await create(actor, "Ensuite", randomUUID(), "rb2")).kind).toBe("created");
  });

  it("refuses an unverified or suspended adult inside the transaction", async () => {
    const { actor } = await adult("state");
    const owner = t.migratorHandle();
    await owner.db.execute(sql`update auth_user set status = 'suspended' where id = ${actor.userId}`);
    expect(await create(actor, null, randomUUID(), "s")).toEqual({ kind: "denied", code: "account_suspended" });
    expect((await counts(actor.userId)).households).toHaveLength(0);
  });
});

describe("household isolation between two unrelated adults", () => {
  it("each adult sees only their own household; other, unknown and malformed ids look the same (null -> 404)", async () => {
    const a = await adult("iso.a");
    const b = await adult("iso.b");
    const ra = await create(a.actor, "Foyer A", randomUUID(), "a");
    const rb = await create(b.actor, "Foyer B", randomUUID(), "b");
    if (ra.kind !== "created" || rb.kind !== "created") throw new Error("setup");
    expect(ra.body.id).not.toBe(rb.body.id);

    const actorA = (await actorFor(h, a.cookie))!;
    const actorB = (await actorFor(h, b.cookie))!;
    expect(actorA.memberships).toEqual([{ householdId: ra.body.id, role: "owner" }]);
    expect(actorB.memberships).toEqual([{ householdId: rb.body.id, role: "owner" }]);

    const get = (actor: Actor, id: string) => inCtx(h, actor, (tx) => getHouseholdForActor(tx, actor, id));
    expect(await get(actorA, ra.body.id)).toMatchObject({ id: ra.body.id, myRole: "owner" });
    expect(await get(actorA, rb.body.id)).toBeNull();
    expect(await get(actorA, randomUUID())).toBeNull();
    expect(await get(actorA, "not-a-uuid")).toBeNull();
    expect(await get(actorA, `${rb.body.id}' or '1'='1`)).toBeNull();

    // Even an actor object claiming B's membership gets nothing: reads join on the actor's
    // own active membership rows in the database.
    expect(await get({ ...actorA, memberships: [{ householdId: rb.body.id, role: "owner" }] }, rb.body.id)).toBeNull();
    expect((await inCtx(h, actorA, (tx) => listMyHouseholds(tx, actorA))).map((v) => v.id)).toEqual([ra.body.id]);
    expect((await inCtx(h, actorB, (tx) => listMyHouseholds(tx, actorB))).map((v) => v.id)).toEqual([rb.body.id]);
  });
});
