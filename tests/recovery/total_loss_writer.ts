/**
 * TEST-ONLY controlled writer for the total-loss lab (deploy/ovh/backup/tests/integration_total_loss_docker.py).
 * Not a vitest suite, never wired into the application, never run against a real database. It is the DISPATCH half
 * of the operating contract; it never acknowledges anything itself:
 *
 *   0. the INDEPENDENT witness (host side, total_loss_witness.py) journals `intent` BEFORE this process starts;
 *   1. ONE write transaction on the primary through the app's own code (removeMember / setArchived under
 *      withRequestContext), the app's exact auth statements as teka_app (password = Better Auth's own hashPassword,
 *      MFA state; real triggers), or one bounded lab-operator deletion of a fictional unreferenced adult;
 *   2. inside the transaction, after its statements, the xid is printed as `{"bound": xid}` and the writer WAITS for
 *      the witness's `GO` on stdin (the witness has durably journalled `bound`); only then is COMMIT sent;
 *   3. any WARNING notice (PostgreSQL's "canceling wait for synchronous replication ... already committed
 *      locally"), any error or lost connection during COMMIT => UNCERTAIN (never success, never "rolled back");
 *      a clean COMMIT => COMMITTED + L = pg_current_wal_insert_lsn() (>= the commit record's end).
 *   The witness then verifies the standby itself (TLS verify-full, probe certificate) before journalling `applied`.
 *
 * Two DB-less helpers use the same Better Auth primitive the app uses: `hash` (fictional lab passwords -> verifiers)
 * and `verify` (a recovered verifier against candidate passwords). Secrets arrive on stdin only; stdout carries
 * verifiers only for `hash` (captured by the harness, never printed) and booleans for `verify`.
 *
 * Runs in a node container sharing ONLY the disposable primary's network namespace (`--network container:<P>`), or
 * `--network none` for the helpers. Same per-run lab identity preflight as recovery_source_seed.ts (cluster_name +
 * sentinel + system identifier) before any write. Prints JSON lines only: op, result, reason code, xid, LSN.
 */
import { createInterface } from "node:readline";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { normalizePassword } from "../../src/shared/password-policy";
import type { Identity } from "../../src/server/actor/actor";
import type { Db } from "../../src/server/db/client";
import { withRequestContext } from "../../src/server/db/context";
import * as schema from "../../src/server/db/schema";
import { setArchived } from "../../src/server/services/children";
import { removeMember } from "../../src/server/services/members";

const PARENT1 = { userId: "a0000000-0000-4000-8000-000000000001", sessionId: "40000000-0000-4000-8000-000000000001" };
const HOUSEHOLD1 = "d0000000-0000-4000-8000-000000000001";
const CARER_MEMBERSHIP = "e0000000-0000-4000-8000-000000000003";
const CHILD2 = "f0000000-0000-4000-8000-000000000002";
const STAFF_OWNER = "a0000000-0000-4000-8000-000000000004";
const DELETABLE_ADULT = { id: "a0000000-0000-4000-8000-000000000006", email: "rcanary.deletable@recovery-lab.invalid" };
const USERS = { p1: "a0000000-0000-4000-8000-000000000001", p2: "a0000000-0000-4000-8000-000000000002", carer: "a0000000-0000-4000-8000-000000000003" };

type Result = { op: string; result: "COMMITTED" | "UNCERTAIN" | "REFUSED"; reason: string; xid?: string; lsn?: string; warnings?: number };
type Config = { pw?: string; passwords?: string[]; hash?: string; candidates?: string[] };

const env = process.env;
const need = (k: string, re: RegExp): string => {
  const v = env[k] ?? "";
  if (!re.test(v)) throw new Error(`lab parameter missing or malformed: ${k}`);
  return v;
};

/** stdin as a line queue: line 1 = JSON config, then the witness's GO. EOF => "" (never GO). */
const lines: string[] = [];
const waiters: ((l: string) => void)[] = [];
let closed = false;
const rl = createInterface({ input: process.stdin });
rl.on("line", (l) => {
  const w = waiters.shift();
  if (w) w(l);
  else lines.push(l);
});
rl.on("close", () => {
  closed = true;
  for (const w of waiters.splice(0)) w("");
});
const nextLine = (): Promise<string> =>
  lines.length > 0 ? Promise.resolve(lines.shift()!) : closed ? Promise.resolve("") : new Promise((res) => waiters.push(res));
const emit = (o: unknown) => process.stdout.write(`${JSON.stringify(o)}\n`);

async function assertLab(client: pg.Client): Promise<void> {
  const clusterName = need("TEKA_DBREC_SEED_CLUSTER_NAME", /^teka_dbrec_src_[0-9a-f]{24}$/);
  const sentinel = need("TEKA_DBREC_SEED_SENTINEL", /^[0-9a-f]{64}$/);
  const sysid = need("TEKA_DBREC_SEED_SYSID", /^[1-9][0-9]{5,19}$/);
  const r = (await client.query<{ cn: string; addr: string | null; s: string }>(
    "select current_setting('cluster_name') as cn, host(inet_server_addr()) as addr, (select system_identifier::text from pg_catalog.pg_control_system()) as s",
  )).rows[0]!;
  if (r.cn !== clusterName || r.addr !== "127.0.0.1" || r.s !== sysid) throw new Error("lab cluster identity mismatch");
  const t = (await client.query<{ t: string[] }>("select array(select token from public.teka_dbrec_lab_sentinel) as t")).rows[0]!.t;
  if (t.length !== 1 || t[0] !== sentinel) throw new Error("lab sentinel mismatch");
}

const parentIdentity = (): Identity => ({
  userId: PARENT1.userId,
  email: "rcanary.parent1@recovery-lab.invalid",
  sessionId: PARENT1.sessionId,
  sessionExpiresAt: new Date(Date.now() + 3_600_000),
  assurance: "password",
  lifetime: "parent_sliding",
  authenticatedAt: new Date(),
  staffRoles: [],
  mfaEnrolled: false,
});

type Tx = { execute: Db["execute"] };
const xidOf = async (tx: Tx): Promise<string> => (await tx.execute<{ x: string }>(sql`select pg_current_xact_id()::text as x`)).rows[0]!.x;

/** Inside the transaction, after its statements: publish the xid, wait for the witness's durable `bound`. */
async function bind(tx: Tx): Promise<string> {
  const x = await xidOf(tx);
  emit({ bound: x });
  if ((await nextLine()) !== "GO") throw new Error("refused:witness_did_not_bind");
  return x;
}

/** One write transaction; returns its xid. Throws `refused:` before COMMIT (nothing to acknowledge). */
async function runOp(db: Db, op: string, syncMode: string | null, cfg: Config): Promise<string> {
  const lower = async (tx: Tx) => {
    // A role's own choice to weaken durability (USERSET): the witness must not depend on it.
    if (syncMode) await tx.execute(sql.raw(`set local synchronous_commit = ${syncMode === "local" ? "local" : "off"}`));
  };
  const requestId = `tl-${op}`;
  switch (op) {
    case "revoke_member":
      return withRequestContext(db, PARENT1, async (tx) => {
        await lower(tx);
        const v = (await tx.execute<{ v: number }>(sql`select version as v from household_membership where id = ${CARER_MEMBERSHIP}`)).rows[0]?.v;
        if (v === undefined) throw new Error("refused:membership_not_visible");
        const r = await removeMember(tx, parentIdentity(), HOUSEHOLD1, CARER_MEMBERSHIP, Number(v), requestId);
        if (r.kind !== "ok") throw new Error(`refused:${r.kind}`);
        return bind(tx);
      });
    case "archive_child":
      return withRequestContext(db, PARENT1, async (tx) => {
        await lower(tx);
        const v = (await tx.execute<{ v: number }>(sql`select version as v from child_profile where id = ${CHILD2}`)).rows[0]?.v;
        if (v === undefined) throw new Error("refused:child_not_visible");
        const r = await setArchived(tx, parentIdentity(), CHILD2, true, Number(v), requestId);
        if (r.kind !== "ok") throw new Error(`refused:${r.kind}`);
        return bind(tx);
      });
    case "operator_delete_adult":
      // Bounded lab-operator transaction (owner-fixture authorisation): exactly ONE fictional adult that holds no
      // membership, household, grant or staff role; FK cascades remove its credential / security rows. No new
      // application power: this is the lab operator's superuser session, every trigger and guard live.
      return db.transaction(async (tx) => {
        await lower(tx);
        const r = await tx.execute(
          sql`delete from auth_user u where u.id = ${DELETABLE_ADULT.id} and u.email = ${DELETABLE_ADULT.email}
                and not exists (select 1 from household_membership m where m.user_id = u.id)
                and not exists (select 1 from staff_role_grant g where g.user_id = u.id) returning u.id`,
        );
        if (r.rows.length !== 1) throw new Error("refused:deletable_adult_not_unique");
        return bind(tx);
      });
    default: {
      // Password change (Better Auth's credential UPDATE with its own hashPassword; the 0008 trigger bumps
      // credential_version + epoch and deletes older sessions) or the MFA state change of regenerateRecoveryCodes
      // + a claimed TOTP slot (mfa/service.ts statements), as teka_app.
      const pw = /^password_(p1|p2|carer)_([a-z0-9]{1,16})$/.exec(op);
      const verifier = pw ? await hashPassword(normalizePassword(cfg.pw ?? "")) : "";
      if (pw && (cfg.pw ?? "").length < 15) throw new Error("refused:lab_password_missing");
      return db.transaction(async (tx) => {
        await lower(tx);
        if (pw) {
          const user = USERS[pw[1] as keyof typeof USERS];
          const r = await tx.execute(
            sql`update auth_account set password = ${verifier}, updated_at = now() where user_id = ${user} and provider_id = 'credential' returning user_id`,
          );
          if (r.rows.length !== 1) throw new Error("refused:credential_missing");
        } else if (op === "mfa_staff") {
          const slot = 59000123;
          const c = await tx.execute(
            sql`update auth_mfa_state set last_totp_counter = ${slot} where user_id = ${STAFF_OWNER} and (last_totp_counter is null or last_totp_counter < ${slot}) returning user_id`,
          );
          if (c.rows.length !== 1) throw new Error("refused:slot_not_claimed");
          const b = await tx.execute(
            sql`update auth_two_factor set backup_codes = ${"teka-rc2$RCANARY-lab-rotated-bank"} where user_id = ${STAFF_OWNER} and verified returning user_id`,
          );
          if (b.rows.length !== 1) throw new Error("refused:factor_missing");
          await tx.execute(sql`update auth_security_state set security_epoch = security_epoch + 1 where user_id = ${STAFF_OWNER}`);
          await tx.execute(sql`delete from auth_mfa_challenge where user_id = ${STAFF_OWNER}`);
          await tx.execute(sql`delete from auth_session_permit where user_id = ${STAFF_OWNER}`);
        } else {
          throw new Error("refused:unknown_op");
        }
        return bind(tx);
      });
    }
  }
}

async function helper(op: string, cfg: Config): Promise<unknown> {
  if (op === "hash") {
    const out: string[] = [];
    for (const p of cfg.passwords ?? []) out.push(await hashPassword(normalizePassword(p)));
    return { hashes: out };
  }
  const ok: boolean[] = [];
  for (const p of cfg.candidates ?? []) ok.push(await verifyPassword({ hash: cfg.hash ?? "", password: normalizePassword(p) }));
  return { ok };
}

async function main(): Promise<unknown> {
  if (env.TEKA_DBREC_SEED_DISPOSABLE !== "1") throw new Error("disposable lab only");
  const op = process.argv[2] ?? "";
  const cfg = JSON.parse((await nextLine()) || "{}") as Config;
  if (op === "hash" || op === "verify") return helper(op, cfg);
  const syncMode = env.TEKA_TL_SYNC ? need("TEKA_TL_SYNC", /^(local|off)$/) : null;
  const user = op === "operator_delete_adult" ? "postgres" : "teka_app";
  const pool = new pg.Pool({ host: "127.0.0.1", port: 5432, user, database: "teka_production", max: 1, application_name: `teka-tl-writer-${op}`.slice(0, 60) });
  const warnings: string[] = [];
  pool.on("connect", (c) => {
    // A terminated backend surfaces as a client 'error' event besides the rejected query: never a crash.
    c.on("error", () => undefined);
    c.on("notice", (n: { severity?: string }) => {
      if (n.severity && n.severity !== "NOTICE" && n.severity !== "INFO" && n.severity !== "LOG" && n.severity !== "DEBUG") warnings.push(n.severity);
    });
  });
  pool.on("error", () => undefined);
  const check = new pg.Client({ host: "127.0.0.1", port: 5432, user: "postgres", database: "postgres" });
  await check.connect();
  try {
    await assertLab(check);
  } finally {
    await check.end();
  }
  const db = drizzle(pool, { schema }) as unknown as Db;
  let xid: string;
  try {
    xid = await runOp(db, op, syncMode, cfg);
  } catch (e) {
    const m = String((e as Error).message ?? "");
    await pool.end().catch(() => undefined);
    // A refusal BEFORE commit is reported as such, but the witness still holds an open intent for it: no
    // disposition is derived from a refusal. Anything else (lost connection, error at COMMIT): UNCERTAIN.
    if (m.startsWith("refused:")) return { op, result: "REFUSED", reason: m.slice(8, 60) } satisfies Result;
    return { op, result: "UNCERTAIN", reason: "commit_outcome_unknown" } satisfies Result;
  }
  if (warnings.length > 0) {
    await pool.end().catch(() => undefined);
    return { op, result: "UNCERTAIN", reason: "commit_warning", xid, warnings: warnings.length } satisfies Result;
  }
  try {
    const lsn = (await pool.query<{ l: string }>("select pg_current_wal_insert_lsn()::text as l")).rows[0]!.l;
    return { op, result: "COMMITTED", reason: "clean_commit", xid, lsn } satisfies Result;
  } catch {
    return { op, result: "UNCERTAIN", reason: "commit_lsn_unknown", xid } satisfies Result;
  } finally {
    await pool.end().catch(() => undefined);
  }
}

main()
  .then((r) => {
    emit(r);
    process.exit(0);
  })
  .catch((e: unknown) => {
    const x = e as { name?: string; code?: string; message?: string };
    console.error(JSON.stringify({ writer: "failed", name: x.name ?? "Error", code: x.code ?? "", message: String(x.message ?? "").slice(0, 160) }));
    process.exit(3);
  });
