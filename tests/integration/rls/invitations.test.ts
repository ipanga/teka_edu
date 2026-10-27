/**
 * Phase 3B.2 - database-level proofs for invitations, caregiver memberships and grants
 * (migrations 0005 + 0006) on real PostgreSQL 17. Every authorisation assertion runs as
 * the RESTRICTED RUNTIME ROLE teka_app with real sessions and real policies; the
 * privileged fixture connection (superuser, this disposable database only) is used to
 * prove constraints and triggers that hold for EVERY role (RLS bypassed on purpose there)
 * and to age an invitation (controlled clock).
 *
 * The invitation token context: the server binds the SHA-256 of the token (from the
 * private handoff cookie) to the transaction with set_config(..., true) and the current
 * top-level transaction id (src/server/db/context.ts bindInvitationToken). These tests set
 * exactly the same settings.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { failsWith, fictional, inTx, rawAdult, rows, type Ids } from "../helpers/rls";
import { childOf, ownerWithHousehold } from "../helpers/scenario";
import { createTestDb, type TestDb } from "../helpers/test-db";

type Row = Record<string, unknown>;

let t: TestDb;
let app: pg.Client;
let fx: pg.Client;

let ownerA: Ids;
let ownerB: Ids;
let hidA: string;
let hidB: string;
let ownerMidA: string;
let ownerMidB: string;
let mila: string;
let noe: string;
let sami: string;

const tokenPair = () => {
  const raw = randomBytes(32);
  return { token: raw.toString("base64url"), hash: createHash("sha256").update(raw).digest("hex") };
};

async function bindToken(c: pg.Client, hash: string): Promise<void> {
  await c.query("select set_config('teka.invitation_token_hash', $1, true), set_config('teka.invitation_xact', pg_current_xact_id()::text, true)", [hash]);
}

/** Runs `fn` as teka_app with the session context of `ids` and (optionally) a bound token hash. */
async function asInvitee<T>(ids: Ids, hash: string | null, fn: () => Promise<T>): Promise<T> {
  return inTx(app, ids, async () => {
    if (hash) await bindToken(app, hash);
    return fn();
  });
}

/** Owner creates an invitation (+ proposed grants) through the runtime role and its policies. */
async function ownerInvites(owner: Ids, hid: string, ownerMid: string, email: string, grants: [string, "read" | "record"][]): Promise<{ id: string; hash: string }> {
  const { hash } = tokenPair();
  const id = randomUUID();
  await inTx(app, owner, async () => {
    await app.query("insert into household_invitation (id, household_id, invited_email, token_hash, inviter_membership_id, created_by_user_id) values ($1, $2, $3, $4, $5, $6)", [
      id,
      hid,
      email,
      hash,
      ownerMid,
      owner.userId,
    ]);
    for (const [cid, perm] of grants) {
      await app.query("insert into invitation_child_grant (invitation_id, household_id, child_id, permission) values ($1, $2, $3, $4)", [id, hid, cid, perm]);
    }
  });
  return { id, hash };
}

/** A verified adult (with session) and its canonical address. */
async function person(label: string): Promise<{ ids: Ids; email: string }> {
  const email = fictional(label);
  return { ids: await rawAdult(app, email), email };
}

async function fxq<T extends pg.QueryResultRow>(statement: string, params: unknown[] = []): Promise<T[]> {
  return (await fx.query<T>(statement, params)).rows;
}

async function fxFails(statement: string, params: unknown[] = []): Promise<string> {
  try {
    await fx.query("begin");
    await fx.query(statement, params);
    await fx.query("commit");
  } catch (e) {
    await fx.query("rollback").catch(() => undefined);
    return (e as { code?: string }).code ?? "error";
  }
  throw new Error(`statement unexpectedly succeeded: ${statement}`);
}

/** Accepts through the runtime role exactly as the service does (membership, grants, status). */
async function acceptAs(ids: Ids, inv: { id: string; hash: string }, hid: string, grants: [string, "read" | "record"][], grantedBy: string): Promise<string> {
  const mid = randomUUID();
  await asInvitee(ids, inv.hash, async () => {
    await app.query("insert into household_membership (id, household_id, user_id, role, invitation_id) values ($1, $2, $3, 'caregiver', $4)", [mid, hid, ids.userId, inv.id]);
    for (const [cid, perm] of grants) {
      await app.query("insert into child_grant (household_id, membership_id, child_id, permission, granted_by_user_id) values ($1, $2, $3, $4, $5)", [hid, mid, cid, perm, grantedBy]);
    }
    const u = await app.query("update household_invitation set status = 'accepted', accepted_by_user_id = $2, accepted_membership_id = $3 where id = $1 returning id", [inv.id, ids.userId, mid]);
    expect(u.rowCount).toBe(1);
  });
  return mid;
}

beforeAll(async () => {
  t = await createTestDb("rlsinv");
  app = new pg.Client({ connectionString: t.appUrl });
  fx = new pg.Client({ connectionString: t.fixtureUrl });
  await Promise.all([app.connect(), fx.connect()]);
  const a = await ownerWithHousehold(app, "inv.owner.a", "Foyer A");
  const b = await ownerWithHousehold(app, "inv.owner.b", "Foyer B");
  ownerA = a.ids;
  ownerB = b.ids;
  hidA = a.hid;
  hidB = b.hid;
  mila = await childOf(app, ownerA, hidA, "Mila", "PS");
  noe = await childOf(app, ownerA, hidA, "Noé", "PS");
  sami = await childOf(app, ownerB, hidB, "Sami", "PS");
  ownerMidA = (await rows<{ id: string }>(app, ownerA, "select id from household_membership where user_id = $1", [ownerA.userId]))[0]!.id;
  ownerMidB = (await rows<{ id: string }>(app, ownerB, "select id from household_membership where user_id = $1", [ownerB.userId]))[0]!.id;
});
afterAll(async () => {
  await Promise.all([app?.end(), fx?.end()]);
  await t?.drop();
});

describe("addressee visibility: token hash bound to the transaction AND the verified addressee", () => {
  it("with the bound token, the addressee sees exactly that invitation, the minimal preview and its proposals; without it nothing", async () => {
    const invitee = await person("rls.invitee");
    const inv = await ownerInvites(ownerA, hidA, ownerMidA, invitee.email, [[mila, "read"]]);
    // No token: nothing.
    expect(await asInvitee(invitee.ids, null, async () => (await app.query<Row>("select id from household_invitation")).rows)).toEqual([]);
    expect(await asInvitee(invitee.ids, null, async () => (await app.query<Row>("select * from teka_invitation_lookup()")).rows)).toEqual([]);
    expect(await asInvitee(invitee.ids, null, async () => (await app.query<Row>("select * from teka_invitation_preview()")).rows)).toEqual([]);
    // Bound token: that invitation only, the preview (names + permission, no id).
    expect(await asInvitee(invitee.ids, inv.hash, async () => (await app.query<Row>("select id, status from household_invitation")).rows)).toEqual([{ id: inv.id, status: "pending" }]);
    expect(await asInvitee(invitee.ids, inv.hash, async () => (await app.query<Row>("select iid::text, mine from teka_invitation_lookup()")).rows)).toEqual([{ iid: inv.id, mine: true }]);
    expect(await asInvitee(invitee.ids, inv.hash, async () => (await app.query<Row>("select * from teka_invitation_preview()")).rows)).toEqual([
      { preferred_name: "Mila", permission: "read", child_archived: false },
    ]);
    expect(await asInvitee(invitee.ids, inv.hash, async () => (await app.query<Row>("select child_id, permission from invitation_child_grant")).rows)).toEqual([{ child_id: mila, permission: "read" }]);
    // Never the household, the children or the other invitations.
    expect(await asInvitee(invitee.ids, inv.hash, async () => (await app.query<Row>("select id from household")).rows)).toEqual([]);
    expect(await asInvitee(invitee.ids, inv.hash, async () => (await app.query<Row>("select id from child_profile")).rows)).toEqual([]);
  });

  it("an unrelated verified adult holding the token sees NOTHING (no row, no name); lookup only says 'not yours' without the id", async () => {
    const invitee = await person("rls.target");
    const stranger = await person("rls.stranger");
    const inv = await ownerInvites(ownerA, hidA, ownerMidA, invitee.email, [[mila, "read"]]);
    expect(await asInvitee(stranger.ids, inv.hash, async () => (await app.query<Row>("select id from household_invitation")).rows)).toEqual([]);
    expect(await asInvitee(stranger.ids, inv.hash, async () => (await app.query<Row>("select * from teka_invitation_preview()")).rows)).toEqual([]);
    expect(await asInvitee(stranger.ids, inv.hash, async () => (await app.query<Row>("select * from invitation_child_grant")).rows)).toEqual([]);
    expect(await asInvitee(stranger.ids, inv.hash, async () => (await app.query<Row>("select iid, mine from teka_invitation_lookup()")).rows)).toEqual([{ iid: null, mine: false }]);
    // Writes refused as well.
    expect(await failsWith(app, stranger.ids, "insert into household_membership (household_id, user_id, role, invitation_id) values ($1, $2, 'caregiver', $3)", [hidA, stranger.ids.userId, inv.id])).toBe("42501");
  });

  it("a token hash that is not bound to the CURRENT transaction (session-level SET, wrong xact, earlier transaction) or set without a valid session context counts for nothing", async () => {
    const invitee = await person("rls.stale");
    const inv = await ownerInvites(ownerA, hidA, ownerMidA, invitee.email, []);
    // Session-level settings (as a bug or an injected default would leave them).
    await app.query("select set_config('teka.invitation_token_hash', $1, false), set_config('teka.invitation_xact', '1', false)", [inv.hash]);
    try {
      expect(await asInvitee(invitee.ids, null, async () => (await app.query<Row>("select id from household_invitation")).rows)).toEqual([]);
      expect(await asInvitee(invitee.ids, null, async () => (await app.query<Row>("select * from teka_invitation_lookup()")).rows)).toEqual([]);
    } finally {
      await app.query("reset teka.invitation_token_hash");
      await app.query("reset teka.invitation_xact");
    }
    // Transaction-local hash with a mismatching transaction id.
    expect(
      await asInvitee(invitee.ids, null, async () => {
        await app.query("select set_config('teka.invitation_token_hash', $1, true), set_config('teka.invitation_xact', '42', true)", [inv.hash]);
        return (await app.query<Row>("select id from household_invitation")).rows;
      }),
    ).toEqual([]);
    // Bound in an earlier transaction: gone at commit.
    await asInvitee(invitee.ids, inv.hash, () => Promise.resolve(undefined));
    expect(await asInvitee(invitee.ids, null, async () => (await app.query<Row>("select id from household_invitation")).rows)).toEqual([]);
    // A bound hash without a session context: nothing (restrictive context policy, helpers NULL).
    expect(
      await inTx(app, null, async () => {
        await app.query("select pg_current_xact_id()");
        await bindToken(app, inv.hash);
        return [(await app.query<Row>("select id from household_invitation")).rows, (await app.query<Row>("select * from teka_invitation_lookup()")).rows];
      }),
    ).toEqual([[], []]);
    // Positive control: bound in this transaction with the addressee's context.
    expect(await asInvitee(invitee.ids, inv.hash, async () => (await app.query<Row>("select id from household_invitation")).rows)).toEqual([{ id: inv.id }]);
  });

  it("the runtime role can never read a token hash (column privilege), not even the owner of the invitation", async () => {
    expect(await failsWith(app, ownerA, "select token_hash from household_invitation")).toBe("42501");
    expect(await failsWith(app, ownerA, "select * from household_invitation")).toBe("42501");
    expect((await rows<{ n: number }>(app, ownerA, "select count(*)::int as n from household_invitation"))[0]!.n).toBeGreaterThan(0); // positive control
  });
});

describe("acceptance writes: only the addressee, only exactly the proposed access", () => {
  it("membership: only a CAREGIVER row for oneself, from an acceptable invitation of THAT household", async () => {
    const invitee = await person("rls.member");
    const inv = await ownerInvites(ownerA, hidA, ownerMidA, invitee.email, []);
    const insert = "insert into household_membership (household_id, user_id, role, invitation_id) values ($1, $2, $3, $4)";
    // Without the token context.
    expect(await failsWith(app, invitee.ids, insert, [hidA, invitee.ids.userId, "caregiver", inv.id])).toBe("42501");
    // With the bound token: every other shape is refused.
    for (const [label, hid, user, role, iid, expected] of [
      ["owner role through an invitation", hidA, invitee.ids.userId, "owner", inv.id, /^(42501|23514)$/],
      ["someone else's membership", hidA, ownerB.userId, "caregiver", inv.id, /^42501$/],
      ["another household", hidB, invitee.ids.userId, "caregiver", inv.id, /^42501$/],
      ["no invitation link", hidA, invitee.ids.userId, "caregiver", null, /^42501$/],
    ] as const) {
      const code = await inTx(app, invitee.ids, async () => {
        await bindToken(app, inv.hash);
        await app.query("savepoint s");
        try {
          await app.query(insert, [hid, user, role, iid]);
          return "ok";
        } catch (e) {
          await app.query("rollback to savepoint s");
          return (e as { code?: string }).code;
        }
      });
      expect([label, code]).toEqual([label, expect.stringMatching(expected)]);
    }
    // Positive control.
    await asInvitee(invitee.ids, inv.hash, () => app.query(insert, [hidA, invitee.ids.userId, "caregiver", inv.id]));
    expect(await fxq("select role, status, invitation_id from household_membership where user_id = $1", [invitee.ids.userId])).toEqual([
      { role: "caregiver", status: "active", invitation_id: inv.id },
    ]);
  });

  it("grants: exactly a proposed (child, permission) granted by the inviter - no other child, no wider permission, no other granter", async () => {
    const invitee = await person("rls.grants");
    const inv = await ownerInvites(ownerA, hidA, ownerMidA, invitee.email, [[mila, "read"]]);
    const mid = randomUUID();
    await asInvitee(invitee.ids, inv.hash, () => app.query("insert into household_membership (id, household_id, user_id, role, invitation_id) values ($1, $2, $3, 'caregiver', $4)", [mid, hidA, invitee.ids.userId, inv.id]));
    const grant = "insert into child_grant (household_id, membership_id, child_id, permission, granted_by_user_id) values ($1, $2, $3, $4, $5)";
    const attempt = (cid: string, perm: string, by: string) =>
      inTx(app, invitee.ids, async () => {
        await bindToken(app, inv.hash);
        try {
          await app.query(grant, [hidA, mid, cid, perm, by]);
          throw new Error("unexpected success");
        } catch (e) {
          return (e as { code?: string }).code;
        }
      }).catch((e: { code?: string }) => e.code);
    expect(await attempt(mila, "record", ownerA.userId)).toBe("42501"); // wider permission
    expect(await attempt(noe, "read", ownerA.userId)).toBe("42501"); // not proposed
    expect(await attempt(mila, "read", invitee.ids.userId)).toBe("42501"); // self-granted
    expect(await attempt(sami, "read", ownerA.userId)).toBe("42501"); // other household
    // Accepting without copying the proposal is refused by the exactness check.
    const incomplete = await inTx(app, invitee.ids, async () => {
      await bindToken(app, inv.hash);
      try {
        await app.query("update household_invitation set status = 'accepted', accepted_by_user_id = $2, accepted_membership_id = $3 where id = $1", [inv.id, invitee.ids.userId, mid]);
        return "ok";
      } catch (e) {
        return (e as { code?: string }).code;
      }
    }).catch((e: { code?: string }) => e.code);
    expect(incomplete).toBe("23514");
    // Positive control: the exact grant, then the acceptance.
    await asInvitee(invitee.ids, inv.hash, async () => {
      await app.query(grant, [hidA, mid, mila, "read", ownerA.userId]);
      await app.query("update household_invitation set status = 'accepted', accepted_by_user_id = $2, accepted_membership_id = $3 where id = $1", [inv.id, invitee.ids.userId, mid]);
    });
    expect((await rows<{ id: string }>(app, invitee.ids, "select id from child_profile")).map((r) => r.id)).toEqual([mila]);
  });

  it("an acceptance cannot name someone else's membership, and an accepted, revoked or expired invitation accepts nothing more", async () => {
    const invitee = await person("rls.final");
    const other = await person("rls.final.other");
    const inv = await ownerInvites(ownerA, hidA, ownerMidA, invitee.email, []);
    const otherInv = await ownerInvites(ownerA, hidA, ownerMidA, other.email, []);
    const otherMid = await acceptAs(other.ids, otherInv, hidA, [], ownerA.userId);
    expect(
      await inTx(app, invitee.ids, async () => {
        await bindToken(app, inv.hash);
        return (await app.query<Row>("update household_invitation set status = 'accepted', accepted_by_user_id = $2, accepted_membership_id = $3 where id = $1", [inv.id, invitee.ids.userId, otherMid])).rowCount;
      }).catch((e: { code?: string }) => e.code),
    ).toBe("42501");
    const mid = await acceptAs(invitee.ids, inv, hidA, [], ownerA.userId);
    // Accepted: a second membership from the same invitation is impossible.
    expect(
      await inTx(app, invitee.ids, async () => {
        await bindToken(app, inv.hash);
        return app.query("insert into household_membership (household_id, user_id, role, invitation_id) values ($1, $2, 'caregiver', $3)", [hidA, invitee.ids.userId, inv.id]);
      }).catch((e: { code?: string }) => e.code),
    ).toBe("42501");
    expect(await fxFails("insert into household_membership (household_id, user_id, role, invitation_id) values ($1, $2, 'caregiver', $3)", [hidA, other.ids.userId, inv.id])).toBe("23505");
    expect(await fxq("select id from household_membership where invitation_id = $1", [inv.id])).toEqual([{ id: mid }]);
  });
});

describe("owner and caregiver scopes on invitations", () => {
  it("owner B cannot read, revoke or create invitations of household A; a caregiver of A cannot read A's invitations; owner A can revoke (positive control)", async () => {
    const invitee = await person("rls.scope");
    const inv = await ownerInvites(ownerA, hidA, ownerMidA, invitee.email, [[mila, "read"]]);
    expect(await rows(app, ownerB, "select id from household_invitation where id = $1", [inv.id])).toEqual([]);
    expect(await rows(app, ownerB, "select * from invitation_child_grant where invitation_id = $1", [inv.id])).toEqual([]);
    expect((await inTx(app, ownerB, () => app.query("update household_invitation set status = 'revoked', revoked_by_user_id = $2 where id = $1", [inv.id, ownerB.userId]))).rowCount).toBe(0);
    expect(
      await failsWith(app, ownerB, "insert into household_invitation (household_id, invited_email, token_hash, inviter_membership_id, created_by_user_id) values ($1, $2, $3, $4, $5)", [
        hidA,
        fictional("x"),
        tokenPair().hash,
        ownerMidB,
        ownerB.userId,
      ]),
    ).toMatch(/^(42501|23503)$/);
    const care = await person("rls.scope.care");
    const careInv = await ownerInvites(ownerA, hidA, ownerMidA, care.email, []);
    await acceptAs(care.ids, careInv, hidA, [], ownerA.userId);
    expect(await rows(app, care.ids, "select id from household_invitation")).toEqual([]);
    expect(await failsWith(app, care.ids, "insert into household_invitation (household_id, invited_email, token_hash, inviter_membership_id, created_by_user_id) values ($1, $2, $3, $4, $5)", [hidA, fictional("x"), tokenPair().hash, ownerMidA, care.ids.userId])).toBe("42501");
    const revoked = await inTx(app, ownerA, () => app.query("update household_invitation set status = 'revoked', revoked_by_user_id = $2 where id = $1 returning status", [inv.id, ownerA.userId]));
    expect(revoked.rows).toEqual([{ status: "revoked" }]);
  });

  it("proposed grants are written only in the creating transaction, by the owner, for active children of the household", async () => {
    const inv = await ownerInvites(ownerA, hidA, ownerMidA, fictional("rls.closed"), []);
    expect(await failsWith(app, ownerA, "insert into invitation_child_grant (invitation_id, household_id, child_id, permission) values ($1, $2, $3, 'read')", [inv.id, hidA, mila])).toBe("42501");
    expect(await failsWith(app, ownerA, "update invitation_child_grant set permission = 'record' where invitation_id = $1", [inv.id])).toBe("42501");
    expect(await failsWith(app, ownerA, "delete from invitation_child_grant where invitation_id = $1", [inv.id])).toBe("42501");
  });

  it("caregiver management: the owner ends a caregiver membership and revokes grants; a caregiver can only leave (own row, status left); nobody updates the owner membership or a role", async () => {
    const care = await person("rls.manage");
    const inv = await ownerInvites(ownerA, hidA, ownerMidA, care.email, [[noe, "read"]]);
    const mid = await acceptAs(care.ids, inv, hidA, [[noe, "read"]], ownerA.userId);
    // Caregiver: cannot mark itself "removed" (only "left"), cannot touch the owner row,
    // cannot change its role.
    expect(await failsWith(app, care.ids, "update household_membership set status = 'removed' where id = $1", [mid])).toBe("42501");
    expect(await failsWith(app, care.ids, "update household_membership set version = version + 1 where id = $1", [mid])).toBe("42501");
    expect((await inTx(app, care.ids, () => app.query("update household_membership set version = version + 1 where id = $1", [ownerMidA]))).rowCount).toBe(0);
    expect(await failsWith(app, ownerA, "update household_membership set role = 'owner' where id = $1", [mid])).toBe("42501");
    expect((await inTx(app, ownerA, () => app.query("update household_membership set status = 'removed' where id = $1", [ownerMidA]))).rowCount).toBe(0);
    // Owner B cannot end A's caregiver.
    expect((await inTx(app, ownerB, () => app.query("update household_membership set status = 'removed' where id = $1", [mid]))).rowCount).toBe(0);
    // A caregiver may revoke its own grants then leave (positive control of the leave path).
    await inTx(app, care.ids, async () => {
      expect((await app.query<Row>("update child_grant set revoked_at = now(), revoked_by_user_id = $2 where membership_id = $1 and revoked_at is null returning id", [mid, care.ids.userId])).rowCount).toBe(1);
      expect((await app.query<Row>("update household_membership set status = 'left' where id = $1 returning version", [mid])).rows).toEqual([{ version: 2 }]);
    });
    expect(await rows(app, care.ids, "select id from child_profile")).toEqual([]);
  });
});

describe("row invariants that hold for EVERY role (privileged fixture, RLS bypassed on purpose)", () => {
  it("invitations: created pending with database timestamps (7 days); address, token, household, inviter and expiry immutable; final states final; expiry rules", async () => {
    const id = randomUUID();
    const { hash } = tokenPair();
    const email = fictional("inv.guard");
    const ins = "insert into household_invitation (id, household_id, invited_email, token_hash, inviter_membership_id, created_by_user_id, status) values ($1, $2, $3, $4, $5, $6, $7)";
    expect(await fxFails(ins, [randomUUID(), hidA, fictional("x"), tokenPair().hash, ownerMidA, ownerA.userId, "accepted"])).toBe("23514");
    await fxq(
      "insert into household_invitation (id, household_id, invited_email, token_hash, inviter_membership_id, created_by_user_id, created_at, expires_at) values ($1, $2, $3, $4, $5, $6, now() - interval '1 year', now() + interval '1 year')",
      [id, hidA, email, hash, ownerMidA, ownerA.userId],
    );
    expect(await fxq<{ days: number; recent: boolean }>("select round(extract(epoch from expires_at - created_at) / 86400)::int as days, created_at > now() - interval '1 minute' as recent from household_invitation where id = $1", [id])).toEqual([
      { days: 7, recent: true },
    ]);
    for (const [col, value] of [
      ["token_hash", tokenPair().hash],
      ["invited_email", fictional("other")],
      ["household_id", hidB],
      ["inviter_membership_id", ownerMidB],
      ["expires_at", "2099-01-01"],
      ["created_by_user_id", ownerB.userId],
    ] as const) {
      expect([col, await fxFails(`update household_invitation set ${col} = $2 where id = $1`, [id, value])]).toEqual([col, "23514"]);
    }
    expect(await fxFails("update household_invitation set status = 'expired' where id = $1", [id])).toBe("23514"); // not expired yet
    expect(await fxFails("update household_invitation set status = 'pending' where id = $1", [id])).toBe("23514"); // no no-op transition
    await fxq("update household_invitation set status = 'revoked', revoked_by_user_id = $2 where id = $1", [id, ownerA.userId]);
    expect(await fxFails("update household_invitation set status = 'pending', revoked_at = null, revoked_by_user_id = null where id = $1", [id])).toBe("23514");
    // Expired: cannot be accepted; can be retired.
    const old = await ownerInvites(ownerA, hidA, ownerMidA, fictional("inv.old"), []);
    await fx.query("begin");
    await fx.query("set local session_replication_role = replica");
    await fx.query("update household_invitation set created_at = created_at - interval '8 days', expires_at = expires_at - interval '8 days' where id = $1", [old.id]);
    await fx.query("commit");
    const someone = await person("inv.old.someone");
    const mid = (await fxq<{ id: string }>("insert into household_membership (household_id, user_id, role, invitation_id) values ($1, $2, 'caregiver', $3) returning id", [hidA, someone.ids.userId, old.id]))[0]!.id;
    expect(await fxFails("update household_invitation set status = 'accepted', accepted_by_user_id = $2, accepted_membership_id = $3 where id = $1", [old.id, someone.ids.userId, mid])).toBe("23514");
    await fxq("update household_invitation set status = 'expired' where id = $1", [old.id]);
    expect(await fxq("select status, retired_at is not null as retired from household_invitation where id = $1", [old.id])).toEqual([{ status: "expired", retired: true }]);
  });

  it("constraints: canonical address, token hash format, one pending per (household, address), composite tenant FKs (inviter is an owner of the same household, proposals and memberships in the same household, accepted membership is a caregiver)", async () => {
    const ins = "insert into household_invitation (household_id, invited_email, token_hash, inviter_membership_id, created_by_user_id) values ($1, $2, $3, $4, $5)";
    expect(await fxFails(ins, [hidA, "Upper@Exemple.test", tokenPair().hash, ownerMidA, ownerA.userId])).toBe("23514");
    expect(await fxFails(ins, [hidA, " x@exemple.test", tokenPair().hash, ownerMidA, ownerA.userId])).toBe("23514");
    expect(await fxFails(ins, [hidA, fictional("x"), "ABC", ownerMidA, ownerA.userId])).toBe("23514");
    const email = fictional("one.pending");
    await fxq(ins, [hidA, email, tokenPair().hash, ownerMidA, ownerA.userId]);
    expect(await fxFails(ins, [hidA, email, tokenPair().hash, ownerMidA, ownerA.userId])).toBe("23505");
    expect(await fxFails(ins, [hidA, fictional("x"), tokenPair().hash, ownerMidB, ownerA.userId])).toBe("23503"); // inviter of another household
    const care = await person("fk.care");
    const careInv = await ownerInvites(ownerA, hidA, ownerMidA, care.email, []);
    const careMid = await acceptAs(care.ids, careInv, hidA, [], ownerA.userId);
    expect(await fxFails(ins, [hidA, fictional("x"), tokenPair().hash, careMid, ownerA.userId])).toBe("23503"); // inviter is a caregiver
    const inv = await ownerInvites(ownerA, hidA, ownerMidA, fictional("fk.target"), []);
    expect(await fxFails("insert into invitation_child_grant (invitation_id, household_id, child_id, permission) values ($1, $2, $3, 'read')", [inv.id, hidA, sami])).toBe("23503");
    expect(await fxFails("insert into invitation_child_grant (invitation_id, household_id, child_id, permission) values ($1, $2, $3, 'read')", [inv.id, hidB, sami])).toBe("23503");
    expect(await fxFails("insert into household_membership (household_id, user_id, role, invitation_id) values ($1, $2, 'caregiver', $3)", [hidB, care.ids.userId, inv.id])).toBe("23503");
    expect(await fxFails("insert into household_membership (household_id, user_id, role, invitation_id) values ($1, $2, 'owner', $3)", [hidA, care.ids.userId, inv.id])).toBe("23514");
    expect(await fxFails("update household_invitation set status = 'accepted', accepted_by_user_id = $2, accepted_membership_id = $3 where id = $1", [inv.id, ownerA.userId, ownerMidA])).toBe("23503"); // owner membership
    expect(await fxFails("update household_invitation set status = 'accepted', accepted_by_user_id = $2 where id = $1", [inv.id, ownerA.userId])).toBe("23514"); // incomplete acceptance
  });

  it("memberships: version 1 at creation and +1 on every update; an ended membership is never reactivated; the invitation link is immutable; proposals are never updated", async () => {
    const care = await person("mem.guard");
    const inv = await ownerInvites(ownerA, hidA, ownerMidA, care.email, [[mila, "read"]]);
    const mid = await acceptAs(care.ids, inv, hidA, [[mila, "read"]], ownerA.userId);
    expect(await fxFails("insert into household_membership (household_id, user_id, role, version) values ($1, $2, 'caregiver', 5)", [hidB, care.ids.userId])).toBe("23514");
    expect(await fxFails("insert into household_membership (household_id, user_id, role, status, ended_at) values ($1, $2, 'caregiver', 'removed', now())", [hidB, care.ids.userId])).toBe("23514");
    await fxq("update household_membership set version = 77 where id = $1", [mid]);
    expect(await fxq("select version from household_membership where id = $1", [mid])).toEqual([{ version: 2 }]);
    expect(await fxFails("update household_membership set invitation_id = null where id = $1", [mid])).toBe("23514");
    await fxq("update child_grant set revoked_at = now(), revoked_by_user_id = $2 where membership_id = $1", [mid, ownerA.userId]);
    await fxq("update household_membership set status = 'removed' where id = $1", [mid]);
    expect(await fxFails("update household_membership set status = 'active', ended_at = null where id = $1", [mid])).toBe("23514");
    expect(await fxFails("update invitation_child_grant set permission = 'record' where invitation_id = $1", [inv.id])).toBe("42501");
  });

  it("the record permission predicate: true for record and owner, false for read (Phase 3C.2: it now guards exactly the three learning-record tables)", async () => {
    const r = await person("pred.read");
    const w = await person("pred.record");
    await acceptAs(r.ids, await ownerInvites(ownerA, hidA, ownerMidA, r.email, [[mila, "read"]]), hidA, [[mila, "read"]], ownerA.userId);
    await acceptAs(w.ids, await ownerInvites(ownerA, hidA, ownerMidA, w.email, [[mila, "record"]]), hidA, [[mila, "record"]], ownerA.userId);
    const q = "select teka_rls_can_read_child($1, $2) as can_read, teka_rls_can_record_child($1, $2) as can_record";
    expect(await rows(app, r.ids, q, [hidA, mila])).toEqual([{ can_read: true, can_record: false }]);
    expect(await rows(app, w.ids, q, [hidA, mila])).toEqual([{ can_read: true, can_record: true }]);
    expect(await rows(app, ownerA, q, [hidA, mila])).toEqual([{ can_read: true, can_record: true }]);
    expect(await rows(app, w.ids, q, [hidA, noe])).toEqual([{ can_read: false, can_record: false }]);
    // Phase 3B asserted that no learning table existed. Phase 3C.2 adds learning_session,
    // session_day_binding and activity_event (observation arrives in 3C.3); their INSERT /
    // UPDATE policies call exactly this record predicate, and a read grant writes nothing.
    // Phase 3C.3 adds observation, written under the same record predicate.
    expect(
      (await fxq<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public' and tablename in ('learning_session', 'session_day_binding', 'activity_event', 'observation') order by 1")).map((x) => x.t),
    ).toEqual(["activity_event", "learning_session", "observation", "session_day_binding"]);
    const recordPolicies = await fxq<{ p: string; expr: string }>(
      "select policyname as p, coalesce(qual, '') || ' ' || coalesce(with_check, '') as expr from pg_policies where tablename in ('learning_session', 'session_day_binding', 'activity_event', 'observation') and cmd in ('INSERT', 'UPDATE') order by 1",
    );
    expect(recordPolicies.map((x) => x.p)).toEqual([
      "activity_event_record_insert",
      "learning_session_record_insert",
      "learning_session_record_update",
      "observation_record_insert",
      "session_day_binding_record_insert",
    ]);
    for (const x of recordPolicies) expect([x.p, x.expr.includes("teka_rls_can_record_child(household_id, child_id)")]).toEqual([x.p, true]);
    expect(await failsWith(app, r.ids, "insert into session_day_binding (child_id, actual_local_date, session_id, household_id) values ($1, '2026-10-21', gen_random_uuid(), $2)", [mila, hidA])).toBe("42501");
  });
});
