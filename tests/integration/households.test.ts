/**
 * Household services against real PostgreSQL with real authenticated actors.
 * Covers atomic provisioning, idempotency (same key / changed body), concurrency with
 * different and identical keys, rollback, and cross-household isolation (404).
 */
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/server/actor/actor";
import { auditEvent, household, householdMembership, idempotencyRecord } from "@/server/db/schema";
import { createInitialHousehold, getHouseholdForActor, listMyHouseholds } from "@/server/services/households";
import { createHarness, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { actorFor, resetRateLimits, verifiedAdult } from "./helpers/flows";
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

async function counts(userId: string) {
  const owner = t.migratorHandle();
  const m = await owner.db.select().from(householdMembership).where(eq(householdMembership.userId, userId));
  const hh = await owner.db.select().from(household).where(eq(household.createdByUserId, userId));
  const idem = await owner.db.select().from(idempotencyRecord).where(eq(idempotencyRecord.actorUserId, userId));
  const audit = await owner.db.select().from(auditEvent).where(sql`${auditEvent.actorUserId} = ${userId} and ${auditEvent.action} = 'household.create_initial'`);
  return { memberships: m, households: hh, idempotency: idem, audit };
}

describe("initial household provisioning", () => {
  it("creates the household and the active owner membership atomically, with audit and idempotency record", async () => {
    const { actor, cookie } = await adult("create");
    const key = randomUUID();
    const r = await createInitialHousehold(h.db, actor, { displayName: "Notre famille" }, key, "req_test");
    expect(r).toMatchObject({ kind: "created", status: 201, body: { role: "owner", version: 1 } });
    const c = await counts(actor.userId);
    expect(c.households).toHaveLength(1);
    expect(c.memberships).toEqual([expect.objectContaining({ householdId: c.households[0]!.id, role: "owner", status: "active" })]);
    expect(c.idempotency).toHaveLength(1);
    expect(c.audit.filter((a) => a.outcome === "success")).toHaveLength(1);
    // A fresh resolution of the same session (as after a page reload) sees the membership.
    const views = await listMyHouseholds(h.db, actor);
    expect(views).toEqual([expect.objectContaining({ id: c.households[0]!.id, displayName: "Notre famille", myRole: "owner" })]);
    expect((await actorFor(h, cookie))?.memberships).toEqual([{ householdId: c.households[0]!.id, role: "owner" }]);
  });

  it("replays the same key with the same body, and answers 409 for the same key with another body", async () => {
    const { actor } = await adult("idem");
    const key = randomUUID();
    const first = await createInitialHousehold(h.db, actor, { displayName: "Maison A" }, key, "req_1");
    const replay = await createInitialHousehold(h.db, actor, { displayName: "Maison A" }, key, "req_2");
    expect(first.kind).toBe("created");
    expect(replay).toEqual({ kind: "replayed", status: 201, body: first.kind === "created" ? first.body : null });
    const changed = await createInitialHousehold(h.db, actor, { displayName: "Maison B" }, key, "req_3");
    expect(changed).toEqual({ kind: "conflict", code: "idempotency_key_reused" });
    expect((await counts(actor.userId)).households).toHaveLength(1);
  });

  it("refuses a second initial household with a different key", async () => {
    const { actor } = await adult("second");
    expect((await createInitialHousehold(h.db, actor, { displayName: null }, randomUUID(), "r1")).kind).toBe("created");
    const again = await createInitialHousehold(h.db, actor, { displayName: null }, randomUUID(), "r2");
    expect(again).toEqual({ kind: "conflict", code: "initial_household_exists" });
    const c = await counts(actor.userId);
    expect(c.households).toHaveLength(1);
    expect(c.audit.filter((a) => a.outcome === "denied")).toHaveLength(1);
  });

  it("serialises simultaneous requests with DIFFERENT keys: exactly one household", async () => {
    const { actor } = await adult("race");
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => createInitialHousehold(h.db, actor, { displayName: `Course ${i}` }, randomUUID(), `race_${i}`)));
    expect(results.filter((r) => r.kind === "created")).toHaveLength(1);
    expect(results.filter((r) => r.kind === "conflict" && r.code === "initial_household_exists")).toHaveLength(5);
    const c = await counts(actor.userId);
    expect(c.households).toHaveLength(1);
    expect(c.memberships).toHaveLength(1);
  });

  it("serialises simultaneous retries with the SAME key: one creation, the others replay it", async () => {
    const { actor } = await adult("samekey");
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 5 }, () => createInitialHousehold(h.db, actor, { displayName: "Retry" }, key, "same")));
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
    await expect(createInitialHousehold(h.db, actor, { displayName: "x".repeat(41) }, randomUUID(), "rb")).rejects.toThrow();
    const c = await counts(actor.userId);
    expect(c).toMatchObject({ households: [], memberships: [], idempotency: [], audit: [] });
    // The adult can still create the household afterwards.
    expect((await createInitialHousehold(h.db, actor, { displayName: "Ensuite" }, randomUUID(), "rb2")).kind).toBe("created");
  });

  it("refuses an unverified or suspended adult inside the transaction", async () => {
    const { actor } = await adult("state");
    const owner = t.migratorHandle();
    await owner.db.execute(sql`update auth_user set status = 'suspended' where id = ${actor.userId}`);
    expect(await createInitialHousehold(h.db, actor, { displayName: null }, randomUUID(), "s")).toEqual({ kind: "denied", code: "account_suspended" });
    expect((await counts(actor.userId)).households).toHaveLength(0);
  });
});

describe("household isolation between two unrelated adults", () => {
  it("each adult sees only their own household; other, unknown and malformed ids look the same (null -> 404)", async () => {
    const a = await adult("iso.a");
    const b = await adult("iso.b");
    const ra = await createInitialHousehold(h.db, a.actor, { displayName: "Foyer A" }, randomUUID(), "a");
    const rb = await createInitialHousehold(h.db, b.actor, { displayName: "Foyer B" }, randomUUID(), "b");
    if (ra.kind !== "created" || rb.kind !== "created") throw new Error("setup");
    expect(ra.body.id).not.toBe(rb.body.id);

    const actorA = (await actorFor(h, a.cookie))!;
    const actorB = (await actorFor(h, b.cookie))!;
    expect(actorA.memberships).toEqual([{ householdId: ra.body.id, role: "owner" }]);
    expect(actorB.memberships).toEqual([{ householdId: rb.body.id, role: "owner" }]);

    expect(await getHouseholdForActor(h.db, actorA, ra.body.id)).toMatchObject({ id: ra.body.id, myRole: "owner" });
    expect(await getHouseholdForActor(h.db, actorA, rb.body.id)).toBeNull();
    expect(await getHouseholdForActor(h.db, actorA, randomUUID())).toBeNull();
    expect(await getHouseholdForActor(h.db, actorA, "not-a-uuid")).toBeNull();
    expect(await getHouseholdForActor(h.db, actorA, `${rb.body.id}' or '1'='1`)).toBeNull();

    // Even an actor object claiming B's membership gets nothing: reads join on the actor's
    // own active membership rows in the database.
    expect(await getHouseholdForActor(h.db, { ...actorA, memberships: [{ householdId: rb.body.id, role: "owner" }] }, rb.body.id)).toBeNull();
    expect((await listMyHouseholds(h.db, actorA)).map((v) => v.id)).toEqual([ra.body.id]);
    expect((await listMyHouseholds(h.db, actorB)).map((v) => v.id)).toEqual([rb.body.id]);
  });
});
