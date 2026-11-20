/**
 * TEST-ONLY controlled writer + replica-confirmed acknowledgment barrier for the total-loss lab
 * (deploy/ovh/backup/tests/integration_total_loss_docker.py). Not a vitest suite, never wired into the application,
 * never run against a real database. It proves the OPERATING CONTRACT of the design, not an app integration:
 *
 *   1. run ONE write transaction on the primary through the app's own code (removeMember / setArchived under
 *      withRequestContext) or the app's exact auth statements as teka_app (password / MFA state, real triggers);
 *      the top-level xid is read INSIDE the transaction;
 *   2. any NOTICE of severity WARNING (PostgreSQL's "canceling wait for synchronous replication ... already committed
 *      locally"), any error or lost connection during COMMIT => UNCERTAIN (never success, never "rolled back");
 *   3. after a clean COMMIT, L = pg_current_wal_insert_lsn() (>= the commit record's end) and the barrier asks the
 *      OFF-HOST STANDBY over TLS verify-full (pinned lab CA, probe client certificate, database `postgres` only):
 *      in recovery, enrolled system identifier, enrolled timeline, replay LSN >= L, pg_xact_status(xid) = committed;
 *      only then ACK, and the ACK is appended to the hash-chained high-water witness (fsync) BEFORE the result line.
 *      Deadline exceeded, standby unreachable or any mismatch => UNCERTAIN. Independent of synchronous_commit.
 *
 * Runs in a node container sharing ONLY the disposable primary's network namespace (`--network container:<P>`); the
 * primary is reached on 127.0.0.1 (lab trust line), the standby by its lab alias. Same per-run lab identity preflight
 * as recovery_source_seed.ts (cluster_name + sentinel + system identifier) before any write. Prints one JSON line:
 * op, result, reason code, xid, LSN; never a row.
 */
import { createHash } from "node:crypto";
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, writeSync } from "node:fs";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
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

type Result = { op: string; result: "ACK" | "UNCERTAIN" | "REFUSED"; reason: string; xid?: string; lsn?: string; warnings?: number };

const env = process.env;
const need = (k: string, re: RegExp): string => {
  const v = env[k] ?? "";
  if (!re.test(v)) throw new Error(`lab parameter missing or malformed: ${k}`);
  return v;
};

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}
const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

/** Appends one ACK to the hash-chained witness (O_APPEND + fsync). Genesis `prev` = the enrolment record SHA-256. */
function appendWitness(path: string, genesis: string, e: { op: string; sysid: string; timeline: number; xid: string; lsn: string }): void {
  let seq = 1;
  let prev = genesis;
  if (existsSync(path)) {
    const lines = readFileSync(path, "utf8").split("\n").filter((l) => l.length > 0);
    if (lines.length > 0) {
      const last = JSON.parse(lines[lines.length - 1]!) as { seq: number; h: string };
      seq = last.seq + 1;
      prev = last.h;
    }
  }
  const body = { at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"), lsn: e.lsn, op: e.op, prev, seq, sysid: e.sysid, timeline: e.timeline, xid: e.xid };
  const line = canonical({ ...body, h: sha256(canonical(body)) }) + "\n";
  const fd = openSync(path, "a", 0o600);
  try {
    writeSync(fd, line);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

const lsnValue = (l: string): bigint => {
  const [hi, lo] = l.split("/");
  return (BigInt(`0x${hi}`) << 32n) + BigInt(`0x${lo}`);
};

/** The off-host standby's own evidence, polled until the deadline. */
async function barrier(xid: string, lsn: string, deadlineMs: number): Promise<{ ok: true } | { ok: false; reason: string }> {
  const host = need("TEKA_TL_STANDBY_HOST", /^[a-z0-9-]{1,40}$/);
  const sysid = need("TEKA_TL_SYSID", /^[1-9][0-9]{5,19}$/);
  const timeline = Number(need("TEKA_TL_TIMELINE", /^[1-9][0-9]{0,3}$/));
  const end = Date.now() + deadlineMs;
  let reason = "barrier_deadline";
  while (Date.now() <= end) {
    const left = Math.max(1, end - Date.now());
    const c = new pg.Client({
      host,
      port: 5432,
      user: "dr_probe",
      database: "postgres",
      application_name: "teka-tl-barrier",
      connectionTimeoutMillis: Math.min(left, 2000),
      query_timeout: Math.min(left, 2000),
      ssl: { ca: readFileSync("/tls/ca.crt"), cert: readFileSync("/tls/probe.crt"), key: readFileSync("/tls/probe.key"), servername: host, rejectUnauthorized: true },
    });
    c.on("error", () => undefined);
    try {
      await c.connect();
      const r = (await c.query<{ rec: boolean; sysid: string; tl: number; applied: boolean; st: string | null; tls: boolean }>(
        `select pg_is_in_recovery() as rec, (select system_identifier::text from pg_control_system()) as sysid,
                (select timeline_id from pg_control_checkpoint()) as tl, coalesce(pg_last_wal_replay_lsn() >= $1::pg_lsn, false) as applied,
                pg_xact_status($2::xid8) as st, (select ssl from pg_stat_ssl where pid = pg_backend_pid()) as tls`,
        [lsn, xid],
      )).rows[0]!;
      if (!r.tls) return { ok: false, reason: "barrier_not_tls" };
      if (!r.rec) return { ok: false, reason: "barrier_standby_not_in_recovery" };
      if (r.sysid !== sysid) return { ok: false, reason: "barrier_wrong_cluster" };
      if (r.tl !== timeline) return { ok: false, reason: "barrier_wrong_timeline" };
      if (r.applied && r.st === "committed") return { ok: true };
      reason = "barrier_deadline";
    } catch {
      reason = "barrier_unreachable";
    } finally {
      await c.end().catch(() => undefined);
    }
    if (deadlineMs === 0) break;
    await new Promise((res) => setTimeout(res, 100));
  }
  return { ok: false, reason };
}

async function assertLab(client: pg.Client): Promise<void> {
  const clusterName = need("TEKA_DBREC_SEED_CLUSTER_NAME", /^teka_dbrec_src_[0-9a-f]{24}$/);
  const sentinel = need("TEKA_DBREC_SEED_SENTINEL", /^[0-9a-f]{64}$/);
  const sysid = need("TEKA_DBREC_SEED_SYSID", /^[1-9][0-9]{5,19}$/);
  const r = (await client.query<{ cn: string; addr: string | null; s: string }>(
    "select current_setting('cluster_name') as cn, host(inet_server_addr()) as addr, (select system_identifier::text from pg_catalog.pg_control_system()) as s",
  )).rows[0]!;
  if (r.cn !== clusterName || r.addr !== "127.0.0.1" || r.s !== sysid) throw new Error("lab cluster identity mismatch");
  const probe = new pg.Client({ host: "127.0.0.1", port: 5432, user: "postgres", database: "postgres" });
  await probe.connect();
  try {
    const t = (await probe.query<{ t: string[] }>("select array(select token from public.teka_dbrec_lab_sentinel) as t")).rows[0]!.t;
    if (t.length !== 1 || t[0] !== sentinel) throw new Error("lab sentinel mismatch");
  } finally {
    await probe.end();
  }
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

const xidOf = async (tx: { execute: Db["execute"] }): Promise<string> =>
  (await tx.execute<{ x: string }>(sql`select pg_current_xact_id()::text as x`)).rows[0]!.x;

/** One write transaction; returns its xid. Throws on refusal (nothing to acknowledge). */
async function runOp(db: Db, op: string, syncMode: string | null): Promise<string> {
  const lower = async (tx: { execute: Db["execute"] }) => {
    // A role's own choice to weaken durability (USERSET): the barrier must not depend on it.
    if (syncMode) await tx.execute(sql.raw(`set local synchronous_commit = ${syncMode === "local" ? "local" : "off"}`));
  };
  const requestId = `tl-${op}`;
  switch (op) {
    case "revoke_member":
      return withRequestContext(db, PARENT1, async (tx) => {
        await lower(tx);
        const x = await xidOf(tx);
        const v = (await tx.execute<{ v: number }>(sql`select version as v from household_membership where id = ${CARER_MEMBERSHIP}`)).rows[0]?.v;
        if (v === undefined) throw new Error("refused:membership_not_visible");
        const r = await removeMember(tx, parentIdentity(), HOUSEHOLD1, CARER_MEMBERSHIP, Number(v), requestId);
        if (r.kind !== "ok") throw new Error(`refused:${r.kind}`);
        return x;
      });
    case "archive_child":
      return withRequestContext(db, PARENT1, async (tx) => {
        await lower(tx);
        const x = await xidOf(tx);
        const v = (await tx.execute<{ v: number }>(sql`select version as v from child_profile where id = ${CHILD2}`)).rows[0]?.v;
        if (v === undefined) throw new Error("refused:child_not_visible");
        const r = await setArchived(tx, parentIdentity(), CHILD2, true, Number(v), requestId);
        if (r.kind !== "ok") throw new Error(`refused:${r.kind}`);
        return x;
      });
    default: {
      // Password change (Better Auth's credential UPDATE; the 0008 trigger bumps credential_version + epoch) or the
      // MFA state change of regenerateRecoveryCodes + a claimed TOTP slot (mfa/service.ts statements), as teka_app.
      const pw = /^password_(p1|p2|carer)_([a-z0-9]{1,16})$/.exec(op);
      return db.transaction(async (tx) => {
        await lower(tx);
        const x = await xidOf(tx);
        if (pw) {
          const user = { p1: "a0000000-0000-4000-8000-000000000001", p2: "a0000000-0000-4000-8000-000000000002", carer: "a0000000-0000-4000-8000-000000000003" }[pw[1] as "p1"];
          const r = await tx.execute(
            sql`update auth_account set password = ${`scrypt:RCANARY-lab-${pw[1]}-${pw[2]}`}, updated_at = now() where user_id = ${user} and provider_id = 'credential' returning user_id`,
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
        return x;
      });
    }
  }
}

async function main(): Promise<Result> {
  if (env.TEKA_DBREC_SEED_DISPOSABLE !== "1") throw new Error("disposable lab only");
  const op = process.argv[2] ?? "";
  const witness = need("TEKA_TL_WITNESS", /^\/witness\/[a-z0-9_.-]{1,64}$/);
  const genesis = need("TEKA_TL_ENROLMENT_SHA256", /^[0-9a-f]{64}$/);
  const deadlineMs = Number(need("TEKA_TL_BARRIER_MS", /^[0-9]{1,6}$/));
  const syncMode = env.TEKA_TL_SYNC ? need("TEKA_TL_SYNC", /^(local|off)$/) : null;
  const pool = new pg.Pool({ host: "127.0.0.1", port: 5432, user: "teka_app", database: "teka_production", max: 1, application_name: `teka-tl-writer-${op}`.slice(0, 60) });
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
    xid = await runOp(db, op, syncMode);
  } catch (e) {
    const m = String((e as Error).message ?? "");
    await pool.end().catch(() => undefined);
    // A refusal BEFORE commit is a clean "not done"; anything else (lost connection, error at COMMIT) may have
    // committed locally: UNCERTAIN, never "rolled back".
    if (m.startsWith("refused:")) return { op, result: "REFUSED", reason: m.slice(8, 60) };
    return { op, result: "UNCERTAIN", reason: "commit_outcome_unknown" };
  }
  if (warnings.length > 0) {
    await pool.end().catch(() => undefined);
    return { op, result: "UNCERTAIN", reason: "commit_warning", xid, warnings: warnings.length };
  }
  let lsn: string;
  try {
    lsn = (await pool.query<{ l: string }>("select pg_current_wal_insert_lsn()::text as l")).rows[0]!.l;
  } catch {
    await pool.end().catch(() => undefined);
    return { op, result: "UNCERTAIN", reason: "commit_lsn_unknown", xid };
  }
  await pool.end().catch(() => undefined);
  const b = await barrier(xid, lsn, deadlineMs);
  if (!b.ok) return { op, result: "UNCERTAIN", reason: b.reason, xid, lsn };
  lsnValue(lsn); // shape check
  appendWitness(witness, genesis, { op, sysid: need("TEKA_TL_SYSID", /^[1-9][0-9]{5,19}$/), timeline: Number(env.TEKA_TL_TIMELINE), xid, lsn });
  return { op, result: "ACK", reason: "standby_applied", xid, lsn };
}

main()
  .then((r) => {
    console.info(JSON.stringify(r));
    process.exit(0);
  })
  .catch((e: unknown) => {
    const x = e as { name?: string; code?: string; message?: string };
    console.error(JSON.stringify({ writer: "failed", name: x.name ?? "Error", code: x.code ?? "", message: String(x.message ?? "").slice(0, 160) }));
    process.exit(3);
  });
