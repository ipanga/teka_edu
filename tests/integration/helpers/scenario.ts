/**
 * Fictional households for the RLS / tenant-isolation suites (Phase 3B owner request §7):
 *   Household A: owner A, children Mila (PS) and Noé (PS) - two siblings in the SAME
 *                class - and Imani (GS);
 *   Household B: owner B, child Sami (PS) - a same-level child of ANOTHER household;
 *   caregivers of A: R (read grant on Mila only), W (record grant on Noé only), N (an
 *                active caregiver membership with NO grant at all).
 *
 * Owners, households, owner memberships, children and enrollments are created through
 * the REAL runtime path (teka_app with a valid context, real policies). The caregiver
 * memberships and grants are a PRIVILEGED FIXTURE (superuser, disposable database
 * only): Phase 3B.1 has no invitation/grant service yet (Phase 3B.2). They are never used
 * for an authorisation assertion.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import type { TestDb } from "./test-db";
import { fictional, inTx, rawAdult, type Ids } from "./rls";

export type Scenario = {
  ownerA: Ids;
  ownerB: Ids;
  careRead: Ids;
  careRecord: Ids;
  careNone: Ids;
  hidA: string;
  hidB: string;
  mila: string;
  noe: string;
  imani: string;
  sami: string;
  membership: { careRead: string; careRecord: string; careNone: string };
  grants: { milaRead: string; noeRecord: string };
};

const YEAR = ["2026-2027", "2026-09-01", "2027-07-02"] as const;

export async function ownerWithHousehold(app: pg.Client | pg.PoolClient, label: string, name: string): Promise<{ ids: Ids; hid: string }> {
  const ids = await rawAdult(app, fictional(label));
  const hid = randomUUID();
  await inTx(app, ids, async () => {
    // Server-generated id, no RETURNING (the new household is visible only once its
    // owner membership exists), exactly as createInitialHousehold does.
    await app.query("insert into household (id, display_name, created_by_user_id) values ($1, $2, $3)", [hid, name, ids.userId]);
    await app.query("insert into household_membership (household_id, user_id, role) values ($1, $2, 'owner')", [hid, ids.userId]);
  });
  return { ids, hid };
}

export async function childOf(app: pg.Client | pg.PoolClient, owner: Ids, hid: string, name: string, level: "PS" | "GS", startDate: string | null = null): Promise<string> {
  const cid = randomUUID();
  await inTx(app, owner, async () => {
    await app.query("insert into child_profile (id, household_id, preferred_name, created_by_user_id) values ($1, $2, $3, $4)", [cid, hid, name, owner.userId]);
    await app.query(
      "insert into child_enrollment (household_id, child_id, academic_year_id, year_start, year_end, level, start_date, created_by_user_id) values ($1, $2, $3, $4, $5, $6, $7, $8)",
      [hid, cid, ...YEAR, level, startDate, owner.userId],
    );
  });
  return cid;
}

/** PRIVILEGED FIXTURE: an active caregiver membership (no service exists before 3B.2). */
export async function fixtureCaregiver(t: TestDb, hid: string, userId: string): Promise<string> {
  const fx = new pg.Client({ connectionString: t.fixtureUrl });
  await fx.connect();
  try {
    const r = await fx.query<{ id: string }>("insert into household_membership (household_id, user_id, role) values ($1, $2, 'caregiver') returning id", [hid, userId]);
    return r.rows[0]!.id;
  } finally {
    await fx.end();
  }
}

/** PRIVILEGED FIXTURE: a child grant (no service exists before 3B.2). */
export async function fixtureGrant(t: TestDb, hid: string, membershipId: string, childId: string, permission: "read" | "record", grantedBy: string): Promise<string> {
  const fx = new pg.Client({ connectionString: t.fixtureUrl });
  await fx.connect();
  try {
    const r = await fx.query<{ id: string }>(
      "insert into child_grant (household_id, membership_id, child_id, permission, granted_by_user_id) values ($1, $2, $3, $4, $5) returning id",
      [hid, membershipId, childId, permission, grantedBy],
    );
    return r.rows[0]!.id;
  } finally {
    await fx.end();
  }
}

/** PRIVILEGED FIXTURE: arbitrary arrangement statement (revocations, status changes). */
export async function fixtureExec(t: TestDb, statement: string, params: unknown[] = []): Promise<pg.QueryResult> {
  const fx = new pg.Client({ connectionString: t.fixtureUrl });
  await fx.connect();
  try {
    return await fx.query(statement, params);
  } finally {
    await fx.end();
  }
}

export async function buildScenario(t: TestDb, app: pg.Client | pg.PoolClient): Promise<Scenario> {
  const a = await ownerWithHousehold(app, "owner.a", "Foyer A");
  const b = await ownerWithHousehold(app, "owner.b", "Foyer B");
  const mila = await childOf(app, a.ids, a.hid, "Mila", "PS", "2026-10-19");
  const noe = await childOf(app, a.ids, a.hid, "Noé", "PS", "2026-10-21");
  const imani = await childOf(app, a.ids, a.hid, "Imani", "GS");
  const sami = await childOf(app, b.ids, b.hid, "Sami", "PS");
  const careRead = await rawAdult(app, fictional("care.read"));
  const careRecord = await rawAdult(app, fictional("care.record"));
  const careNone = await rawAdult(app, fictional("care.none"));
  const mRead = await fixtureCaregiver(t, a.hid, careRead.userId);
  const mRecord = await fixtureCaregiver(t, a.hid, careRecord.userId);
  const mNone = await fixtureCaregiver(t, a.hid, careNone.userId);
  const milaRead = await fixtureGrant(t, a.hid, mRead, mila, "read", a.ids.userId);
  const noeRecord = await fixtureGrant(t, a.hid, mRecord, noe, "record", a.ids.userId);
  return {
    ownerA: a.ids,
    ownerB: b.ids,
    careRead,
    careRecord,
    careNone,
    hidA: a.hid,
    hidB: b.hid,
    mila,
    noe,
    imani,
    sami,
    membership: { careRead: mRead, careRecord: mRecord, careNone: mNone },
    grants: { milaRead, noeRecord },
  };
}
