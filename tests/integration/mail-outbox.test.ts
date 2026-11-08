/**
 * Phase 3D.1 token-free outbox + metadata ledger on REAL PostgreSQL 17 (migration 0016), as the
 * restricted runtime role teka_app. PREPARED in task phase3d-batch1-source-01; run only after
 * Root's SQL/compose gate. No provider and no external network: capture transports (labelled)
 * and, in the last block, the real local Mailpit inbox.
 *
 * Covered: catalog (columns, no RLS, exact runtime privileges, guard triggers, no definer);
 * no row and no send on rollback; committed staging then one accepted send; a crash after
 * COMMIT leaves a durable job that a later sweep sends; duplicate dispatchers (one claim wins);
 * a pool of ONE connection; post-accept/pre-ack (an expired lease is uncertain: Resend retries
 * with the SAME key and byte-identical payload, SMTP is abandoned_unknown and never re-sent; a
 * late release is refused); the attempt cap; definite refusals then acceptance; the 23-hour
 * window (no blind resend); address / template / sender changes and a missing adult abandon
 * the job; every guard against resurrection, non-sticky uncertainty, early acceptance and
 * column tampering; the real auth flows staging in their transactions; the operator command;
 * the ledger of token-bearing mails holds no address, link or token; logs carry no registered
 * value. Every fictional address comes from helpers (fictional) and is registered as private.
 *
 * Root D1 correction regressions (task phase3d-batch1-correct-resume-03; NOT RUN until Root's
 * SQL gate authorises the D stack): NULL / missing digests and one-sided leases refused by their
 * CHECKs (restricted role; triggers off only through the privileged fixture of this disposable
 * database); row-lock barrier tests where a lease or the 23-hour window ends DURING the wait
 * (fresh clock: no stale "not accepted", no late claim); reclaimed / short lease, closing window,
 * slow lookup and pool wait before the provider call (nothing sent); recovery of RECENT jobs by
 * a committed auth request without a notice and by startup + wakeup with the capacity cap
 * reached (real clocks, ~66 s), and a labelled fixture-aged burst over the sweep limit.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createMailer, createMailerFromRuntime } from "@/server/auth/mailer";
import { stageNotice } from "@/server/auth/scope";
import { runAuthTransaction } from "@/server/auth/transaction";
import { createDbHandle } from "@/server/db/client";
import { MAIL_TEMPLATE_VERSION } from "@/server/mail/catalog";
import { freezeMail, realClock, type FrozenMail, type MailTransport } from "@/server/mail/delivery";
import { createMailLedger } from "@/server/mail/ledger";
import {
  createNoticeOutbox,
  MAX_IN_FLIGHT,
  payloadDigest,
  pendingWakeupMsForTests,
  recipientDigest,
  resetOutboxProcessStateForTests,
  SWEEP_INTERVAL_MS,
  type NoticeIntent,
  type NoticeOutbox,
} from "@/server/mail/outbox";
import { scheduleStartupMailRecovery } from "@/server/mail/recovery";
import type { AttemptResult } from "@/server/mail/outcome";
import { authorizeMfaReplacement } from "../../scripts/operator/authorize-mfa-lib";
import { createHarness, GOOD_PASSWORD, ORIGIN, uniqueEmail, type Harness } from "./helpers/auth-harness";
import { signIn, verifiedAdult } from "./helpers/flows";
import { enrol, staffAdult } from "./helpers/mfa";
import { failsWith, fictional, rawAdult } from "./helpers/rls";
import { noRegisteredSecret, registerLink, registerMailRecipient } from "./helpers/secrets";
import { createTestDb, requireEnv, type TestDb } from "./helpers/test-db";
import { fictionalLink } from "../support/mail-fixtures";

const FROM = "Teka Edu (test) <ne-pas-repondre@teka-local.test>";
const ACCEPTED: AttemptResult = { class: "accepted", code: "accepted" };
const acceptedWithId = (): AttemptResult => ({ class: "accepted", code: "accepted", providerMessageId: randomUUID() });
const UNCERTAIN: AttemptResult = { class: "uncertain", code: "timeout" };

type Script = (m: FrozenMail, n: number, signal: AbortSignal) => Promise<AttemptResult>;

/** LABELLED CAPTURE TRANSPORT: records every frozen message it is given (recipient registered first). */
function capture(provider: "mailpit" | "resend", script?: Script) {
  const sent: FrozenMail[] = [];
  const transport: MailTransport = {
    provider,
    idempotent: provider === "resend",
    send: (m, { signal }) => {
      registerMailRecipient(m.to);
      sent.push(m);
      return script ? script(m, sent.length, signal) : Promise.resolve(provider === "resend" ? acceptedWithId() : ACCEPTED);
    },
  };
  return { sent, transport, mailer: createMailerFromRuntime({ transport, from: FROM, render: { origin: ORIGIN, mode: "local" } }) };
}

const deferred = <T>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};

type Row = {
  id: string;
  idempotency_key: string;
  record_kind: string;
  message_kind: string;
  notice_kind: string | null;
  template_version: string;
  user_id: string | null;
  recipient_digest: string | null;
  payload_digest: string | null;
  status: string;
  uncertain: boolean;
  attempts: number;
  provider: string | null;
  last_outcome: string | null;
  provider_message_id: string | null;
  first_attempt_at: Date | null;
  completed_at: Date | null;
  created_at: Date;
  claim_token: string | null;
  lease_until: Date | null;
};

describe("mail outbox on real PostgreSQL (capture transports)", () => {
  let t: TestDb;
  let app: pg.Client;
  let secret: string;

  const make = (mailer: ReturnType<typeof capture>["mailer"], db = t.handle.db): NoticeOutbox =>
    createNoticeOutbox({ db, mailer, secret, appOrigin: ORIGIN, autoSweep: false, clock: { ...realClock, random: () => 0 } });
  const adult = async (label: string) => {
    const email = fictional(label);
    registerMailRecipient(email);
    const ids = await rawAdult(app, email);
    return { userId: ids.userId, email };
  };
  const notice = (a: { userId: string; email: string }): NoticeIntent => ({ ...a, kind: "security_notice", notice: "sessions_revoked" });
  const stageCommitted = (outbox: NoticeOutbox, intent: NoticeIntent, db = t.handle.db) => db.transaction((tx) => outbox.stage(tx, intent));
  const row = async (id: string) => (await t.fixtureHandle().pool.query<Row>("select * from mail_outbox where id = $1", [id])).rows[0];
  /** PRIVILEGED FIXTURE CLOCK (superuser, disposable database, replica mode: guard triggers off for this statement only). */
  const fixtureShift = async (statement: string, params: unknown[]) => {
    const c = await t.fixtureHandle().pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      await c.query(statement, params);
      await c.query("commit");
    } finally {
      c.release();
    }
  };
  /** "code:constraint" of a refused statement ("ok" when it succeeds). */
  const violation = async (c: pg.Client, statement: string, params: unknown[] = []): Promise<string> => {
    try {
      await c.query(statement, params);
      return "ok";
    } catch (e) {
      const x = e as { code?: string; constraint?: string };
      return `${x.code ?? "?"}:${x.constraint ?? ""}`;
    }
  };
  /** Same as fixtureShift (every trigger OFF: only CHECK constraints remain), returning "code:constraint". */
  const fixtureViolation = async (statement: string, params: unknown[]): Promise<string> => {
    const c = await t.fixtureHandle().pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      await c.query(statement, params);
      await c.query("commit");
      return "ok";
    } catch (e) {
      await c.query("rollback");
      const x = e as { code?: string; constraint?: string };
      return `${x.code ?? "?"}:${x.constraint ?? ""}`;
    } finally {
      c.release();
    }
  };
  /** Number of backends of this test database currently waiting for a lock (fixture view). */
  const lockWaiters = async () =>
    (await t.fixtureHandle().pool.query<{ n: number }>("select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'")).rows[0]!.n;
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  /** The application's outbox exactly as wired in production (autoSweep and wakeups on). */
  const appOutbox = (mailer: ReturnType<typeof capture>["mailer"]) => createNoticeOutbox({ db: t.handle.db, mailer, secret, appOrigin: ORIGIN, clock: { ...realClock, random: () => 0 } });

  beforeAll(async () => {
    t = await createTestDb("mailoutbox");
    secret = requireEnv("BETTER_AUTH_SECRET");
    app = new pg.Client({ connectionString: t.appUrl });
    await app.connect();
  });
  afterAll(async () => {
    await app?.end();
    await t?.drop();
  });
  afterEach(() => {
    resetOutboxProcessStateForTests();
    vi.restoreAllMocks();
  });

  describe("catalog", () => {
    it("22 columns, none holding an address, link, token or body; no RLS; exact runtime privileges; INVOKER guards only", async () => {
      const cols = (await app.query<{ c: string }>("select column_name as c from information_schema.columns where table_name = 'mail_outbox' order by ordinal_position")).rows.map((r) => r.c);
      expect(cols.length).toBe(22);
      expect(cols.filter((c) => /email|address|url|link|subject|body|html|text|secret/.test(c))).toEqual([]);
      expect((await app.query("select relrowsecurity as r, relforcerowsecurity as f from pg_class where relname = 'mail_outbox'")).rows[0]).toEqual({ r: false, f: false });
      const table = await app.query<{ p: string }>(
        "select p from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p where has_table_privilege('teka_app', 'public.mail_outbox', p) order by 1",
      );
      expect(table.rows.map((r) => r.p)).toEqual(["SELECT"]);
      const colPriv = async (p: string) =>
        (await app.query<{ c: string }>("select a.attname as c from pg_attribute a where a.attrelid = 'public.mail_outbox'::regclass and a.attnum > 0 and has_column_privilege('teka_app', a.attrelid, a.attnum, $1) order by 1", [p])).rows.map((r) => r.c);
      expect(await colPriv("INSERT")).toEqual(["attempts", "last_outcome", "message_kind", "notice_kind", "payload_digest", "provider", "provider_message_id", "recipient_digest", "record_kind", "status", "template_version", "uncertain", "user_id"]);
      expect(await colPriv("UPDATE")).toEqual(["attempts", "claim_token", "last_outcome", "lease_until", "not_before", "provider", "provider_message_id", "status", "uncertain"]);
      const triggers = await t.fixtureHandle().pool.query<{ g: string }>("select tgname as g from pg_trigger where tgrelid = 'public.mail_outbox'::regclass and not tgisinternal order by 1");
      expect(triggers.rows.map((r) => r.g)).toEqual(["mail_outbox_insert_guard", "mail_outbox_no_delete", "mail_outbox_no_truncate", "mail_outbox_update_guard"]);
      const fns = await t.fixtureHandle().pool.query<{ n: string; d: boolean; cfg: string[]; pub: boolean }>(
        "select proname as n, prosecdef as d, proconfig as cfg, has_function_privilege('public', oid, 'EXECUTE') as pub from pg_proc where proname like 'teka\\_mail\\_%' order by 1",
      );
      expect(fns.rows).toEqual(
        ["teka_mail_outbox_insert_guard", "teka_mail_outbox_no_delete", "teka_mail_outbox_update_guard"].map((n) => ({ n, d: false, cfg: ["search_path=pg_catalog, pg_temp"], pub: false })),
      );
    });
  });

  describe("staging and rollback", () => {
    it("a rolled-back transaction leaves no job and sends nothing (no dispatch is ever started)", async () => {
      const a = await adult("mail.rollback");
      const cap = capture("mailpit");
      const outbox = make(cap.mailer);
      await expect(
        t.handle.db.transaction(async (tx) => {
          await outbox.stage(tx, notice(a));
          throw new Error("abort");
        }),
      ).rejects.toThrow("abort");
      expect((await t.fixtureHandle().pool.query("select count(*)::int as n from mail_outbox where user_id = $1", [a.userId])).rows[0]).toEqual({ n: 0 });
      expect(cap.sent).toEqual([]);
    });

    it("through the auth request transaction: a throw after stageNotice rolls the job back and runs no after-commit effect", async () => {
      const a = await adult("mail.rollback.auth");
      const h = createHarness(t);
      const effects: Promise<void>[] = [];
      const base = { ...h.base, testHooks: { afterCommitEffect: (p: Promise<void>) => void effects.push(p) } };
      await expect(
        runAuthTransaction(base, async ({ scope }) => {
          await stageNotice(scope, notice(a));
          throw new Error("abort");
        }),
      ).rejects.toThrow("abort");
      expect(effects).toEqual([]);
      expect(h.mailer.sent).toEqual([]);
      expect((await t.fixtureHandle().pool.query("select count(*)::int as n from mail_outbox where user_id = $1", [a.userId])).rows[0]).toEqual({ n: 0 });
    });

    it("COMMIT then dispatch: one accepted send under the row's key; the row binds digests, never the address or content", async () => {
      const a = await adult("mail.commit");
      const cap = capture("resend");
      const outbox = make(cap.mailer);
      const staged = await stageCommitted(outbox, notice(a));
      const pending = await row(staged.id);
      expect(pending).toMatchObject({ status: "pending", attempts: 0, uncertain: false, record_kind: "outbox", message_kind: "security_notice", notice_kind: "sessions_revoked", template_version: MAIL_TEMPLATE_VERSION });
      expect(pending!.idempotency_key).toBe(`teka-mail/v1/${staged.id}`);
      expect(await outbox.dispatch(staged)).toBe("accepted");
      expect(cap.sent.length).toBe(1);
      const m = cap.sent[0]!;
      expect(m.idempotencyKey).toBe(pending!.idempotency_key);
      expect(m.to === a.email).toBe(true);
      const done = (await row(staged.id))!;
      expect(done).toMatchObject({ status: "accepted", attempts: 1, uncertain: false, provider: "resend", last_outcome: "accepted" });
      expect(done.provider_message_id).toMatch(/^[0-9a-f-]{36}$/);
      expect(done.first_attempt_at).not.toBeNull();
      expect(done.completed_at).not.toBeNull();
      expect(done.recipient_digest === recipientDigest(secret, a.email)).toBe(true);
      expect(done.payload_digest === payloadDigest(secret, m)).toBe(true);
      const text = JSON.stringify(done);
      expect([a.email, m.subject, m.text.slice(0, 40), a.email.split("@")[0]!].some((v) => text.includes(v))).toBe(false);
      // A second dispatch of the same job finds nothing to do.
      expect(await outbox.dispatch(staged)).toBe("not_claimed");
      expect(cap.sent.length).toBe(1);
    });
  });

  describe("crashes, duplicates and leases", () => {
    it("crash after COMMIT, before any send: the job is durable and a later sweep sends it exactly once", async () => {
      const a = await adult("mail.crash");
      const cap = capture("mailpit");
      const staged = await stageCommitted(make(cap.mailer), notice(a));
      // "Crash": nothing dispatched. The job waits; sweeps only take jobs older than 30 s.
      await fixtureShift("update mail_outbox set created_at = created_at - interval '1 minute', not_before = not_before - interval '1 minute' where id = $1", [staged.id]);
      const later = make(cap.mailer);
      const r = await later.sweep();
      expect(r.dispatched).toBeGreaterThanOrEqual(1);
      expect(cap.sent.filter((m) => m.dispatchId === staged.id).length).toBe(1);
      expect((await row(staged.id))!.status).toBe("accepted");
    });

    it("duplicate dispatchers (two processes): exactly one claim wins, one send", async () => {
      const a = await adult("mail.dup");
      const gate = deferred<void>();
      const cap = capture("resend", async () => {
        await gate.promise;
        return acceptedWithId();
      });
      const staged = await stageCommitted(make(cap.mailer), notice(a));
      const p1 = make(cap.mailer).dispatch(staged);
      await vi.waitFor(() => expect(cap.sent.length).toBe(1));
      expect(await make(cap.mailer).dispatch(staged)).toBe("not_claimed");
      gate.resolve();
      expect(await p1).toBe("accepted");
      expect(cap.sent.length).toBe(1);
    });

    it("a pool of ONE connection: stage, commit, dispatch and sweep never wait on themselves", async () => {
      const one = createDbHandle(t.appUrl, 1);
      try {
        const a = await adult("mail.pool1");
        const cap = capture("mailpit");
        const outbox = make(cap.mailer, one.db);
        const staged = await stageCommitted(outbox, notice(a), one.db);
        expect(await outbox.dispatch(staged)).toBe("accepted");
        expect(await outbox.sweep()).toMatchObject({ dispatched: expect.any(Number) as number });
      } finally {
        await one.pool.end();
      }
    });

    for (const provider of ["resend", "mailpit"] as const) {
      it(`post-accept / pre-ack (${provider}): the lease expires while the provider holds the request -> uncertain; ${provider === "resend" ? "retried with the SAME key and payload" : "abandoned_unknown, never re-sent"}; the late release is refused`, async () => {
        const a = await adult(`mail.lease.${provider}`);
        const gate = deferred<void>();
        const cap = capture(provider, async (_m, n) => {
          if (n === 1) await gate.promise;
          return provider === "resend" ? acceptedWithId() : ACCEPTED;
        });
        const staged = await stageCommitted(make(cap.mailer), notice(a));
        const first = make(cap.mailer).dispatch(staged);
        await vi.waitFor(() => expect(cap.sent.length).toBe(1));
        await fixtureShift("update mail_outbox set lease_until = statement_timestamp() - interval '1 second' where id = $1", [staged.id]);
        const other = make(cap.mailer);
        resetOutboxProcessStateForTests();
        expect((await other.sweep()).reaped).toBe(1);
        const reaped = (await row(staged.id))!;
        expect(reaped.uncertain).toBe(true);
        expect(reaped.last_outcome).toBe("lease_expired");
        if (provider === "resend") {
          expect(reaped.status).toBe("pending");
          expect(await other.dispatch(staged)).toBe("accepted");
          expect(cap.sent.length).toBe(2);
          const [m1, m2] = cap.sent as [FrozenMail, FrozenMail];
          expect(m1.idempotencyKey === m2.idempotencyKey).toBe(true);
          expect([m1.from, m1.to, m1.subject, m1.text, m1.html]).toEqual([m2.from, m2.to, m2.subject, m2.text, m2.html]);
          expect((await row(staged.id))!).toMatchObject({ status: "accepted", attempts: 2, uncertain: true });
        } else {
          expect(reaped.status).toBe("abandoned_unknown");
          expect(await other.dispatch(staged)).toBe("not_claimed");
          expect(cap.sent.length).toBe(1);
        }
        gate.resolve();
        expect(await first).toBe("lease_lost");
        expect((await row(staged.id))!.status).toBe(provider === "resend" ? "accepted" : "abandoned_unknown");
      });
    }

    it("never more than 3 attempts: uncertain x3 (Resend) -> abandoned_unknown with one key; SMTP: one attempt only", async () => {
      const a = await adult("mail.cap");
      const r = capture("resend", () => Promise.resolve(UNCERTAIN));
      const staged = await stageCommitted(make(r.mailer), notice(a));
      expect(await make(r.mailer).dispatch(staged)).toBe("abandoned_unknown");
      expect(r.sent.length).toBe(3);
      expect(new Set(r.sent.map((m) => m.idempotencyKey)).size).toBe(1);
      expect((await row(staged.id))!).toMatchObject({ status: "abandoned_unknown", attempts: 3, uncertain: true });
      expect(await make(r.mailer).dispatch(staged)).toBe("not_claimed");
      const s = capture("mailpit", () => Promise.resolve(UNCERTAIN));
      const staged2 = await stageCommitted(make(s.mailer), notice(await adult("mail.cap.smtp")));
      expect(await make(s.mailer).dispatch(staged2)).toBe("abandoned_unknown");
      expect(s.sent.length).toBe(1);
    });

    it("definite refusals are retried and an acceptance after them is certain", async () => {
      const a = await adult("mail.refused");
      const refused: AttemptResult = { class: "refused_retryable", code: "connect_failed" };
      const cap = capture("mailpit", (_m, n) => Promise.resolve(n === 1 ? refused : ACCEPTED));
      const staged = await stageCommitted(make(cap.mailer), notice(a));
      expect(await make(cap.mailer).dispatch(staged)).toBe("accepted");
      expect((await row(staged.id))!).toMatchObject({ status: "accepted", attempts: 2, uncertain: false });
    });

    it("the 23-hour window: an old pending job is abandoned by the sweep, never sent; a claim after the window is refused by the database", async () => {
      const cap = capture("resend");
      const fresh = await stageCommitted(make(cap.mailer), notice(await adult("mail.window.fresh")));
      const uncertain = await stageCommitted(make(cap.mailer), notice(await adult("mail.window.unc")));
      await fixtureShift("update mail_outbox set created_at = created_at - interval '23 hours 1 minute', not_before = not_before - interval '23 hours 1 minute' where id = any($1::uuid[])", [[fresh.id, uncertain.id]]);
      await fixtureShift("update mail_outbox set uncertain = true where id = $1", [uncertain.id]);
      expect(await failsWith(app, null, "update mail_outbox set status = 'claimed', attempts = attempts + 1, claim_token = gen_random_uuid(), lease_until = now() + interval '30 seconds', provider = 'resend' where id = $1", [fresh.id])).toBe("23514");
      resetOutboxProcessStateForTests();
      expect((await make(cap.mailer).sweep()).expired).toBeGreaterThanOrEqual(2);
      expect((await row(fresh.id))!).toMatchObject({ status: "abandoned_not_accepted", attempts: 0, last_outcome: "window_expired" });
      expect((await row(uncertain.id))!).toMatchObject({ status: "abandoned_unknown", uncertain: true });
      expect(cap.sent).toEqual([]);
    });
  });

  describe("the payload bound at staging is reproduced exactly, or nothing is sent", () => {
    it("the address changed: abandoned_changed, no send", async () => {
      const a = await adult("mail.addr");
      const cap = capture("resend");
      const staged = await stageCommitted(make(cap.mailer), notice(a));
      const other = fictional("mail.addr.new");
      registerMailRecipient(other);
      await fixtureShift("update auth_user set email = $1 where id = $2", [other, a.userId]);
      expect(await make(cap.mailer).dispatch(staged)).toBe("abandoned_changed");
      expect(cap.sent).toEqual([]);
      expect((await row(staged.id))!).toMatchObject({ status: "abandoned_changed", last_outcome: "payload_changed", attempts: 1 });
    });

    it("the template version changed: abandoned_changed, no send", async () => {
      const cap = capture("resend");
      const staged = await stageCommitted(make(cap.mailer), notice(await adult("mail.tpl")));
      await fixtureShift("update mail_outbox set template_version = 'teka-mail-v999' where id = $1", [staged.id]);
      expect(await make(cap.mailer).dispatch(staged)).toBe("abandoned_changed");
      expect(cap.sent).toEqual([]);
    });

    it("Phase 4 A2 (Root M2): a mfa_recovery_requested job staged by teka-mail-v1 code is abandoned by teka-mail-v2 code (never re-rendered, re-bound or sent); a new job is bound to v2 and says no access was granted", async () => {
      expect(MAIL_TEMPLATE_VERSION).toBe("teka-mail-v2");
      const a = await adult("mail.tpl.v1");
      const cap = capture("resend");
      const outbox = make(cap.mailer);
      // Exactly the row the v1 code's stage() wrote (same columns, restricted runtime role, no
      // privileged fixture): the v1 label in the row and inside the payload digest. Its payload is
      // even byte-identical to today's rendering apart from that label: it must still not be sent.
      const current = freezeMail({ kind: "security_notice", to: a.email, notice: "mfa_recovery_requested" }, { origin: ORIGIN, mode: "local" }, FROM);
      const v1Digest = payloadDigest(secret, { ...current, templateVersion: "teka-mail-v1" });
      const inserted = await app.query<{ id: string }>(
        "insert into mail_outbox (record_kind, message_kind, notice_kind, template_version, user_id, recipient_digest, payload_digest) values ('outbox', 'security_notice', 'mfa_recovery_requested', 'teka-mail-v1', $1, $2, $3) returning id",
        [a.userId, recipientDigest(secret, a.email), v1Digest],
      );
      const id = inserted.rows[0]!.id;
      expect(await outbox.dispatch({ id })).toBe("abandoned_changed");
      expect(cap.sent).toEqual([]);
      const old = (await row(id))!;
      expect(old).toMatchObject({ status: "abandoned_changed", last_outcome: "payload_changed", attempts: 1, template_version: "teka-mail-v1", notice_kind: "mfa_recovery_requested" });
      // No re-binding / re-signing: the bound version and digests are untouched.
      expect([old.payload_digest === v1Digest, old.recipient_digest === recipientDigest(secret, a.email)]).toEqual([true, true]);
      // Final: a later dispatch finds nothing to claim (no replay).
      expect(await outbox.dispatch({ id })).toBe("not_claimed");
      expect(cap.sent).toEqual([]);
      // A notice staged by the current code is bound to v2, sent once, with the truthful wording.
      const fresh = await stageCommitted(outbox, { ...a, kind: "security_notice", notice: "mfa_recovery_requested" });
      expect((await row(fresh.id))!.template_version).toBe("teka-mail-v2");
      expect(await outbox.dispatch(fresh)).toBe("accepted");
      expect(cap.sent.length).toBe(1);
      const sent = cap.sent[0]!;
      expect([sent.text.includes("Aucun accès n’a été accordé par cette demande."), sent.text.includes("vérification d’identité"), sent.html.includes("vérification d’identité")]).toEqual([true, false, false]);
    });

    it("the sender changed between staging and sending: abandoned_changed, no send", async () => {
      const cap = capture("resend");
      const staged = await stageCommitted(make(cap.mailer), notice(await adult("mail.from")));
      const other = createMailerFromRuntime({ transport: cap.transport, from: "Autre expediteur <x@teka-local.test>", render: { origin: ORIGIN, mode: "local" } });
      expect(await make(other).dispatch(staged)).toBe("abandoned_changed");
      expect(cap.sent).toEqual([]);
    });

    it("the adult no longer exists: abandoned_changed (recipient_missing), no send", async () => {
      const cap = capture("mailpit");
      const outbox = make(cap.mailer);
      const ghost = { userId: randomUUID(), email: fictional("mail.ghost") };
      registerMailRecipient(ghost.email);
      const staged = await stageCommitted(outbox, notice(ghost));
      expect(await outbox.dispatch(staged)).toBe("abandoned_changed");
      expect((await row(staged.id))!.last_outcome).toBe("recipient_missing");
      expect(cap.sent).toEqual([]);
    });
  });

  describe("database guards as the runtime role", () => {
    it("refuses resurrection, non-sticky uncertainty, early acceptance, tampering, DELETE and TRUNCATE", async () => {
      const a = await adult("mail.guards");
      const cap = capture("resend", () => Promise.resolve(UNCERTAIN));
      const done = await stageCommitted(make(cap.mailer), notice(a));
      await make(cap.mailer).dispatch(done);
      const fresh = await stageCommitted(make(cap.mailer), notice(a));
      const id = done.id;
      for (const [stmt, code] of [
        ["update mail_outbox set status = 'pending' where id = $1", "23514"],
        ["update mail_outbox set uncertain = false where id = $1", "23514"],
        ["delete from mail_outbox where id = $1", "42501"],
        ["update mail_outbox set payload_digest = repeat('0', 64) where id = $1", "42501"],
        ["update mail_outbox set created_at = now() where id = $1", "42501"],
        ["update mail_outbox set completed_at = now() where id = $1", "42501"],
      ] as const) {
        expect([stmt, await failsWith(app, null, stmt, [id])]).toEqual([stmt, code]);
      }
      for (const [stmt, code] of [
        ["update mail_outbox set status = 'accepted' where id = $1", "23514"],
        ["update mail_outbox set status = 'rejected' where id = $1", "23514"],
        ["update mail_outbox set attempts = 2 where id = $1", "23514"],
        ["update mail_outbox set status = 'claimed', attempts = 1, claim_token = gen_random_uuid(), lease_until = now() + interval '10 minutes', provider = 'resend' where id = $1", "23514"],
        ["update mail_outbox set not_before = now() + interval '1 day' where id = $1", "23514"],
      ] as const) {
        expect([stmt, await failsWith(app, null, stmt, [fresh.id])]).toEqual([stmt, code]);
      }
      expect(await failsWith(app, null, "truncate mail_outbox")).toBe("42501");
      expect(
        await failsWith(
          app,
          null,
          "insert into mail_outbox (record_kind, message_kind, notice_kind, template_version, user_id, recipient_digest, payload_digest, status, attempts) values ('outbox', 'security_notice', 'sessions_revoked', 'teka-mail-v1', $1, repeat('a', 64), repeat('b', 64), 'accepted', 1)",
          [a.userId],
        ),
      ).toBe("23514");
      expect(await failsWith(app, null, "insert into mail_outbox (id, record_kind, message_kind, template_version, status, attempts, provider) values (gen_random_uuid(), 'ledger', 'verification', 'teka-mail-v1', 'accepted', 1, 'mailpit')")).toBe("42501");
      // An outbox job never carries a token-bearing kind; a ledger trace never an adult or a digest.
      expect(
        await failsWith(app, null, "insert into mail_outbox (record_kind, message_kind, template_version, user_id, recipient_digest, payload_digest) values ('outbox', 'password_reset', 'teka-mail-v1', $1, repeat('a', 64), repeat('b', 64))", [a.userId]),
      ).toBe("23514");
      expect(await failsWith(app, null, "insert into mail_outbox (record_kind, message_kind, template_version, status, attempts, provider, user_id) values ('ledger', 'verification', 'teka-mail-v1', 'accepted', 1, 'mailpit', $1)", [a.userId])).toBe("23514");
    });

    it("a release after the lease expired must stay uncertain (only an acceptance may settle it)", async () => {
      const a = await adult("mail.lease.guard");
      const cap = capture("mailpit");
      const staged = await stageCommitted(make(cap.mailer), notice(a));
      await app.query("update mail_outbox set status = 'claimed', attempts = 1, claim_token = gen_random_uuid(), lease_until = now() + interval '1 minute', provider = 'mailpit' where id = $1", [staged.id]);
      await fixtureShift("update mail_outbox set lease_until = statement_timestamp() - interval '1 second' where id = $1", [staged.id]);
      expect(await failsWith(app, null, "update mail_outbox set status = 'rejected', claim_token = null, lease_until = null where id = $1", [staged.id])).toBe("23514");
      await app.query("update mail_outbox set status = 'abandoned_unknown', uncertain = true, claim_token = null, lease_until = null where id = $1", [staged.id]);
      expect((await row(staged.id))!.status).toBe("abandoned_unknown");
    });
  });

  describe("Root D1 correction regressions (restricted role; privileged clock shifts only in this disposable database)", () => {
    const D = "repeat('a', 64)";
    const insertJob = (cols: string, vals: string) =>
      `insert into mail_outbox (record_kind, message_kind, notice_kind, template_version, user_id${cols}) values ('outbox', 'security_notice', 'sessions_revoked', 'teka-mail-v1', $1${vals}) returning id`;
    /** Ends a synthetic job so that no later sweep picks it up (a pending job may be abandoned without a claim). */
    const retire = (id: string) => app.query("update mail_outbox set status = 'abandoned_changed', last_outcome = 'payload_changed' where id = $1", [id]);

    it("D1-OUTBOX-BINDING-NULL: each NULL or missing digest is refused by mail_outbox_outbox_shape; a fully bound job is accepted", async () => {
      const a = await adult("mail.binding");
      for (const [label, cols, vals] of [
        ["recipient NULL", ", recipient_digest, payload_digest", `, null, ${D}`],
        ["recipient missing", ", payload_digest", `, ${D}`],
        ["payload NULL", ", recipient_digest, payload_digest", `, ${D}, null`],
        ["payload missing", ", recipient_digest", `, ${D}`],
        ["both missing", "", ""],
      ] as const) {
        expect([label, await violation(app, insertJob(cols, vals), [a.userId])]).toEqual([label, "23514:mail_outbox_outbox_shape"]);
      }
      const ok = await app.query<{ id: string }>(insertJob(", recipient_digest, payload_digest", `, ${D}, ${D}`), [a.userId]);
      expect((await row(ok.rows[0]!.id))!).toMatchObject({ status: "pending", attempts: 0, claim_token: null, lease_until: null });
      await retire(ok.rows[0]!.id);
    });

    it("D1-OUTBOX-PARTIAL-LEASE: a one-sided lease is refused on pending, claimed and terminal rows; a real claim holds both fields, its release neither", async () => {
      const a = await adult("mail.leasepair");
      const cap = capture("mailpit");
      const pending = await stageCommitted(make(cap.mailer), notice(a));
      // Restricted role, pending row: the guard lets these through, the CHECK refuses them.
      for (const set of ["claim_token = gen_random_uuid()", "lease_until = clock_timestamp() + interval '30 seconds'"]) {
        expect([set, await violation(app, `update mail_outbox set ${set} where id = $1`, [pending.id])]).toEqual([set, "23514:mail_outbox_lease_pairing"]);
      }
      // A positive claim / release through the engine: both fields while claimed, neither after.
      let during: Row | undefined;
      const outbox = createNoticeOutbox({ db: t.handle.db, mailer: cap.mailer, secret, appOrigin: ORIGIN, autoSweep: false, testHooks: { beforePreSendCheck: async (id) => void (during = await row(id)) } });
      expect(await outbox.dispatch(pending)).toBe("accepted");
      expect(during).toMatchObject({ status: "claimed", attempts: 1 });
      expect([during!.claim_token !== null, during!.lease_until !== null]).toEqual([true, true]);
      expect((await row(pending.id))!).toMatchObject({ status: "accepted", claim_token: null, lease_until: null });
      // Terminal row, restricted role: the finality guard refuses first...
      expect(await violation(app, "update mail_outbox set claim_token = gen_random_uuid() where id = $1", [pending.id])).toBe("23514:mail_outbox_final");
      // ...and with EVERY trigger off (privileged fixture) the CHECK alone still refuses each one-sided form.
      const other = await stageCommitted(make(cap.mailer), notice(a));
      for (const [id, set] of [
        [pending.id, "claim_token = gen_random_uuid()"],
        [pending.id, "lease_until = clock_timestamp()"],
        [other.id, "claim_token = gen_random_uuid()"],
        [other.id, "lease_until = clock_timestamp()"],
        [other.id, "status = 'claimed', attempts = 1, first_attempt_at = clock_timestamp(), provider = 'mailpit', claim_token = gen_random_uuid()"],
        [other.id, "status = 'claimed', attempts = 1, first_attempt_at = clock_timestamp(), provider = 'mailpit', lease_until = clock_timestamp() + interval '30 seconds'"],
      ] as const) {
        expect([set, await fixtureViolation(`update mail_outbox set ${set} where id = $1`, [id])]).toEqual([set, "23514:mail_outbox_lease_pairing"]);
      }
      await retire(other.id);
    });

    it("D1-OUTBOX-FRESH-CLOCK: a definite release that waits on a row lock while the lease expires is refused on the FRESH clock (never 'definitely not accepted'); the reaper marks it uncertain", async () => {
      const a = await adult("mail.barrier.lease");
      const cap = capture("mailpit");
      const staged = await stageCommitted(make(cap.mailer), notice(a));
      const claimed = await app.query<{ tok: string }>(
        "update mail_outbox set status = 'claimed', attempts = attempts + 1, provider = 'mailpit', claim_token = gen_random_uuid(), lease_until = clock_timestamp() + interval '1 minute' where id = $1 returning claim_token::text as tok",
        [staged.id],
      );
      const token = claimed.rows[0]!.tok;
      await fixtureShift("update mail_outbox set lease_until = clock_timestamp() + interval '1500 milliseconds' where id = $1", [staged.id]);
      const holder = new pg.Client({ connectionString: t.appUrl });
      await holder.connect();
      try {
        await holder.query("begin");
        await holder.query("select id from mail_outbox where id = $1 for update", [staged.id]);
        // The worker's release STARTS while its lease is still running, then waits for the lock.
        const release = violation(
          app,
          "update mail_outbox set status = 'rejected', uncertain = false, claim_token = null, lease_until = null, last_outcome = 'smtp_rejected' where id = $1 and claim_token = $2::uuid and status = 'claimed'",
          [staged.id, token],
        );
        await vi.waitFor(async () => expect(await lockWaiters()).toBe(1));
        await sleep(2000);
        await holder.query("commit");
        // statement_timestamp() (before the wait) would have accepted it; clock_timestamp() refuses it.
        expect(await release).toBe("23514:mail_outbox_lease_expired");
      } finally {
        await holder.end();
      }
      expect((await row(staged.id))!).toMatchObject({ status: "claimed", uncertain: false });
      resetOutboxProcessStateForTests();
      expect((await make(cap.mailer).sweep()).reaped).toBeGreaterThanOrEqual(1);
      expect((await row(staged.id))!).toMatchObject({ status: "abandoned_unknown", uncertain: true, last_outcome: "lease_expired" });
      expect(cap.sent).toEqual([]);
    });

    it("D1-OUTBOX-FRESH-CLOCK: a claim that waits on a row lock across the end of the 23-hour window is refused (no late send); the engine's SKIP LOCKED claim then finds nothing", async () => {
      const a = await adult("mail.barrier.window");
      const cap = capture("resend");
      const staged = await stageCommitted(make(cap.mailer), notice(a));
      await fixtureShift(
        "update mail_outbox set created_at = clock_timestamp() - interval '23 hours' + interval '1500 milliseconds', not_before = clock_timestamp() - interval '23 hours' + interval '1500 milliseconds' where id = $1",
        [staged.id],
      );
      const holder = new pg.Client({ connectionString: t.appUrl });
      await holder.connect();
      try {
        await holder.query("begin");
        await holder.query("select id from mail_outbox where id = $1 for update", [staged.id]);
        const late = violation(app, "update mail_outbox set status = 'claimed', attempts = attempts + 1, provider = 'resend', claim_token = gen_random_uuid(), lease_until = clock_timestamp() + interval '1 minute' where id = $1", [staged.id]);
        await vi.waitFor(async () => expect(await lockWaiters()).toBe(1));
        await sleep(2000);
        await holder.query("commit");
        expect(await late).toBe("23514:mail_outbox_claim");
      } finally {
        await holder.end();
      }
      expect(await make(cap.mailer).dispatch(staged)).toBe("not_claimed");
      expect(cap.sent).toEqual([]);
      expect((await row(staged.id))!).toMatchObject({ status: "pending", attempts: 0 });
      await retire(staged.id);
    });

    describe("D1-OUTBOX-PRESEND-VALIDITY: re-validated after every await, immediately before the provider call", () => {
      const withHook = (mailer: ReturnType<typeof capture>["mailer"], hook: (id: string) => Promise<void>, extra: { budgetMs?: number } = {}) =>
        createNoticeOutbox({ db: t.handle.db, mailer, secret, appOrigin: ORIGIN, autoSweep: false, clock: { ...realClock, random: () => 0 }, testHooks: { beforePreSendCheck: hook }, ...extra });

      it("lease reaped and the job re-claimed and sent by another process during a slow lookup: the first worker sends NOTHING (lease_lost)", async () => {
        const cap = capture("resend");
        const staged = await stageCommitted(make(cap.mailer), notice(await adult("mail.pre.reclaimed")));
        const other = make(cap.mailer);
        const worker = withHook(cap.mailer, async (id) => {
          await fixtureShift("update mail_outbox set lease_until = clock_timestamp() - interval '1 second' where id = $1", [id]);
          expect((await other.sweep()).reaped).toBeGreaterThanOrEqual(1);
          expect(await other.dispatch({ id })).toBe("accepted");
        });
        expect(await worker.dispatch(staged)).toBe("lease_lost");
        expect(cap.sent.filter((m) => m.dispatchId === staged.id).length).toBe(1);
        expect((await row(staged.id))!).toMatchObject({ status: "accepted", attempts: 2, uncertain: true });
      });

      it("lease nearly over after a slow lookup (< 500 ms usable after the release margin): no attempt, back to pending 'lease_expired'", async () => {
        const cap = capture("resend");
        const staged = await stageCommitted(make(cap.mailer), notice(await adult("mail.pre.lease")));
        const worker = withHook(cap.mailer, (id) => fixtureShift("update mail_outbox set lease_until = clock_timestamp() + interval '2300 milliseconds' where id = $1", [id]));
        expect(await worker.dispatch(staged)).toBe("pending");
        expect(cap.sent).toEqual([]);
        expect((await row(staged.id))!).toMatchObject({ status: "pending", attempts: 1, uncertain: false, last_outcome: "lease_expired", claim_token: null, lease_until: null });
        await retire(staged.id);
      });

      it("window closing after a slow lookup: no attempt, abandoned_not_accepted 'window_expired' (truthful: nothing was ever sent)", async () => {
        const cap = capture("resend");
        const staged = await stageCommitted(make(cap.mailer), notice(await adult("mail.pre.window")));
        const worker = withHook(cap.mailer, (id) =>
          fixtureShift("update mail_outbox set created_at = clock_timestamp() - interval '23 hours' + interval '2200 milliseconds' where id = $1", [id]),
        );
        expect(await worker.dispatch(staged)).toBe("abandoned_not_accepted");
        expect(cap.sent).toEqual([]);
        expect((await row(staged.id))!).toMatchObject({ status: "abandoned_not_accepted", uncertain: false, last_outcome: "window_expired" });
      });

      it("a slow address lookup consumes the budget (1.6 s of 2 s): no attempt, pending 'budget_exhausted'", async () => {
        const cap = capture("resend");
        const staged = await stageCommitted(make(cap.mailer), notice(await adult("mail.pre.lookup")));
        const worker = withHook(cap.mailer, () => sleep(1600), { budgetMs: 2000 });
        expect(await worker.dispatch(staged)).toBe("pending");
        expect(cap.sent).toEqual([]);
        expect((await row(staged.id))!).toMatchObject({ status: "pending", last_outcome: "budget_exhausted" });
        await retire(staged.id);
      });

      it("pool acquisition counts: with the ONE pool connection held elsewhere for 1.7 s of a 2 s budget, nothing is sent", async () => {
        const one = createDbHandle(t.appUrl, 1);
        try {
          const cap = capture("resend");
          const staged = await stageCommitted(make(cap.mailer), notice(await adult("mail.pre.pool")));
          const held = await one.pool.connect();
          const outbox = createNoticeOutbox({ db: one.db, mailer: cap.mailer, secret, appOrigin: ORIGIN, autoSweep: false, budgetMs: 2000 });
          const p = outbox.dispatch(staged);
          await sleep(1700);
          held.release();
          expect(await p).toBe("pending");
          expect(cap.sent).toEqual([]);
          expect((await row(staged.id))!).toMatchObject({ status: "pending", last_outcome: "budget_exhausted" });
          await retire(staged.id);
        } finally {
          await one.pool.end();
        }
      });
    });

    describe("D1-OUTBOX-RECOVERY-TRIGGER: RECENT jobs keep their wakeup (never aged artificially unless labelled)", () => {
      it("a committed auth request WITHOUT a notice runs the sweep: a recent crash-pending job is not lost (one wakeup armed, at most one throttle interval away)", async () => {
        const email = uniqueEmail("mail.recover.auth");
        registerMailRecipient(email);
        const h = createHarness(t);
        const { actor } = await verifiedAdult(h, email);
        const cap = capture("mailpit");
        const crashed = await stageCommitted(make(cap.mailer), notice(await adult("mail.recover.auth.job")));
        // A fresh process: nothing swept yet, nothing armed.
        resetOutboxProcessStateForTests();
        expect(pendingWakeupMsForTests(performance.now())).toBeNull();
        const before = (await t.fixtureHandle().pool.query<{ n: number }>("select count(*)::int as n from mail_outbox where record_kind = 'outbox' and user_id = $1", [actor.userId])).rows[0]!.n;
        await signIn(h, email);
        expect((await t.fixtureHandle().pool.query<{ n: number }>("select count(*)::int as n from mail_outbox where record_kind = 'outbox' and user_id = $1", [actor.userId])).rows[0]!.n).toBe(before);
        expect((await row(crashed.id))!).toMatchObject({ status: "pending", attempts: 0 });
        const wake = pendingWakeupMsForTests(performance.now());
        expect(wake).not.toBeNull();
        expect(wake!).toBeGreaterThan(0);
        expect(wake!).toBeLessThanOrEqual(SWEEP_INTERVAL_MS);
        resetOutboxProcessStateForTests();
        await retire(crashed.id);
      });

      it(
        "SLOW, real clocks (~66 s): a RECENT crash-pending job and a RECENT capacity-refused job are each sent exactly once by startup recovery and its wakeup, no earlier than 30 s after COMMIT; then nothing stays armed",
        { timeout: 120_000 },
        async () => {
          const cap = capture("resend");
          const gates: (() => void)[] = [];
          const busyCap = capture("mailpit", () => new Promise<AttemptResult>((r) => gates.push(() => r(ACCEPTED))));
          const busyOutbox = make(busyCap.mailer);
          const busy: { id: string }[] = [];
          for (let i = 0; i < MAX_IN_FLIGHT; i++) busy.push(await stageCommitted(busyOutbox, notice(await adult(`mail.recover.busy${i}`))));
          const appSide = appOutbox(cap.mailer);
          const crashed = await stageCommitted(appSide, notice(await adult("mail.recover.crash")));
          const running = busy.map((b) => busyOutbox.dispatch(b));
          await vi.waitFor(() => expect(gates.length).toBe(MAX_IN_FLIGHT));
          const deferredJob = await stageCommitted(appSide, notice(await adult("mail.recover.capacity")));
          expect(await appSide.dispatch(deferredJob)).toBe("capacity");
          // "Restart": the startup sweep is refused for capacity too; it keeps a (short) wakeup.
          scheduleStartupMailRecovery({ delayMs: 0, makeOutbox: () => appSide });
          await sleep(200);
          expect(pendingWakeupMsForTests(performance.now())).not.toBeNull();
          gates.forEach((g) => g());
          expect(await Promise.all(running)).toEqual(Array.from({ length: MAX_IN_FLIGHT }, () => "accepted"));
          await vi.waitFor(
            async () => {
              expect([(await row(crashed.id))!.status, (await row(deferredJob.id))!.status]).toEqual(["accepted", "accepted"]);
            },
            { timeout: 100_000, interval: 1000 },
          );
          for (const j of [crashed, deferredJob]) {
            expect(cap.sent.filter((m) => m.dispatchId === j.id).length).toBe(1);
            const r = (await row(j.id))!;
            expect(r.first_attempt_at!.getTime() - r.created_at.getTime()).toBeGreaterThanOrEqual(30_000);
          }
          // A wakeup stays armed only while the database still holds an active job (none of ours).
          const active = (await t.fixtureHandle().pool.query<{ n: number }>("select count(*)::int as n from mail_outbox where record_kind = 'outbox' and status in ('pending', 'claimed')")).rows[0]!.n;
          expect([active, pendingWakeupMsForTests(performance.now()) === null]).toEqual([active, active === 0]);
        },
      );

      it("burst beyond the sweep limit (jobs aged 2 min by the PRIVILEGED fixture, labelled): 3 per sweep, the rest keep one wakeup at the throttle opening", async () => {
        const cap = capture("mailpit");
        const ids: string[] = [];
        for (let i = 0; i < 5; i++) ids.push((await stageCommitted(make(cap.mailer), notice(await adult(`mail.recover.burst${i}`)))).id);
        await fixtureShift("update mail_outbox set created_at = created_at - interval '2 minutes', not_before = not_before - interval '2 minutes' where id = any($1::uuid[])", [ids]);
        resetOutboxProcessStateForTests();
        expect((await appOutbox(cap.mailer).sweep()).dispatched).toBe(3);
        const wake = pendingWakeupMsForTests(performance.now());
        expect(wake).not.toBeNull();
        expect(wake!).toBeGreaterThan(SWEEP_INTERVAL_MS - 5000);
        expect(wake!).toBeLessThanOrEqual(SWEEP_INTERVAL_MS);
        // The next sweep (a new throttle interval) takes the rest.
        resetOutboxProcessStateForTests();
        await make(cap.mailer).sweep();
        const statuses = await Promise.all(ids.map(async (id) => (await row(id))!.status));
        expect(statuses).toEqual(ids.map(() => "accepted"));
      });
    });
  });

  describe("ledger of token-bearing mails and logs", () => {
    it("records kind and outcome only: no adult, digest, address, link or token anywhere in the table; logs hold no registered value", async () => {
      const lines: string[] = [];
      vi.spyOn(console, "error").mockImplementation((...x: unknown[]) => void lines.push(x.map(String).join(" ")));
      const ledger = createMailLedger(t.handle.db);
      const ok = capture("mailpit");
      const bad = capture("resend", () => Promise.resolve({ class: "rejected", code: "validation" } as AttemptResult));
      const mOk = createMailerFromRuntime({ transport: ok.transport, from: FROM, render: { origin: ORIGIN, mode: "local" }, ledger });
      const mBad = createMailerFromRuntime({ transport: bad.transport, from: FROM, render: { origin: ORIGIN, mode: "local" }, ledger });
      const to = fictional("mail.ledger");
      registerMailRecipient(to);
      const links = [fictionalLink(ORIGIN, "verification"), fictionalLink(ORIGIN, "password_reset"), fictionalLink(ORIGIN, "invitation")];
      links.forEach(registerLink);
      const ledgerRows = async () => (await t.fixtureHandle().pool.query<Row>("select * from mail_outbox where record_kind = 'ledger'")).rows;
      const before = new Set((await ledgerRows()).map((r) => r.id));
      await mOk.sendVerification(to, links[0]!);
      await mOk.sendPasswordReset(to, links[1]!);
      await expect(mBad.sendInvitation(to, links[2]!)).rejects.toThrow("mail_delivery_failed");
      await ledger.settle();
      // Traces are unawaited best-effort inserts: their commit order (and created_at) is not the
      // send order. Compare exactly the rows this test wrote, normalised by message kind.
      const traces = (await ledgerRows()).filter((r) => !before.has(r.id));
      const tuples = traces.map((r) => [r.message_kind, r.status, r.user_id, r.recipient_digest, r.payload_digest]);
      expect(new Set(traces.map((r) => r.message_kind)).size).toBe(3);
      expect(tuples.sort((x, y) => String(x[0]).localeCompare(String(y[0])))).toEqual([
        ["invitation", "rejected", null, null, null],
        ["password_reset", "accepted", null, null, null],
        ["verification", "accepted", null, null, null],
      ]);
      const all = JSON.stringify((await t.fixtureHandle().pool.query("select * from mail_outbox")).rows);
      expect(noRegisteredSecret(all)).toBe(true);
      expect(all.includes(to)).toBe(false);
      expect(lines.length).toBe(1);
      expect(lines.every((l) => noRegisteredSecret(l) && !l.includes(to))).toBe(true);
    });
  });
});

describe("auth, account, MFA and operator flows stage their notices in their own transaction", () => {
  let t: TestDb;
  let h: Harness;

  beforeAll(async () => {
    t = await createTestDb("mailflows");
    h = createHarness(t);
  });
  afterAll(async () => {
    await t?.drop();
  });
  // Every committed request runs the recovery sweep; no wakeup may outlive its test.
  afterEach(() => resetOutboxProcessStateForTests());

  const jobs = async (userId: string) =>
    (await t.fixtureHandle().pool.query<Row>("select * from mail_outbox where record_kind = 'outbox' and user_id = $1 order by created_at", [userId])).rows;

  it("password change: one password_changed job, accepted after COMMIT; a refused change stages nothing", async () => {
    const email = uniqueEmail("mailflow.cp");
    registerMailRecipient(email);
    const { cookie, actor } = await verifiedAdult(h, email);
    const refused = await h.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: "pas le bon mot de passe du tout", newPassword: "Une phrase nouvelle pour le compte parent" } });
    expect(refused.status).toBe(422);
    expect(await jobs(actor.userId)).toEqual([]);
    const r = await h.call("POST", "/api/v1/auth/change-password", { cookie, body: { currentPassword: GOOD_PASSWORD, newPassword: "Une phrase nouvelle pour le compte parent" } });
    expect(r.status).toBe(200);
    const rows = await jobs(actor.userId);
    expect(rows.map((x) => [x.message_kind, x.status, x.attempts])).toEqual([["password_changed", "accepted", 1]]);
    expect(h.mailer.sent.filter((m) => m.kind === "changed" && m.to === email).length).toBe(1);
    expect(JSON.stringify(rows).includes(email)).toBe(false);
  });

  it("session revocation: one sessions_revoked job (and the recording mailer got exactly one notice)", async () => {
    const email = uniqueEmail("mailflow.revoke");
    registerMailRecipient(email);
    const { cookie, actor } = await verifiedAdult(h, email);
    await signIn(h, email);
    const up = await h.call("POST", "/api/v1/account/step-up", { cookie, body: { password: GOOD_PASSWORD } });
    expect(up.status).toBe(200);
    const r = await h.call("POST", "/api/v1/account/sessions/revoke-others", { cookie, body: {} });
    expect(r.status).toBe(200);
    expect((await jobs(actor.userId)).map((x) => [x.message_kind, x.notice_kind, x.status])).toEqual([["security_notice", "sessions_revoked", "accepted"]]);
    expect(h.mailer.sent.filter((m) => m.kind === "notice" && m.to === email).length).toBe(1);
  });

  it("MFA enrolment: one mfa_enrolled job", async () => {
    const a = await staffAdult(h, t, "mailflow.mfa");
    registerMailRecipient(a.email);
    await enrol(h, a);
    expect((await jobs(a.userId)).map((x) => [x.notice_kind, x.status])).toEqual([["mfa_enrolled", "accepted"]]);
  });

  it("operator authorisation with an outbox: the notice is staged in the authorisation transaction and dispatched after COMMIT", async () => {
    const a = await staffAdult(h, t, "mailflow.operator");
    registerMailRecipient(a.email);
    await enrol(h, a);
    const migrator = createDbHandle(t.migratorUrl, 1);
    try {
      const sent: string[] = [];
      const mailer = createMailerFromRuntime({
        transport: { provider: "mailpit", idempotent: false, send: (m) => (registerMailRecipient(m.to), sent.push(m.to), Promise.resolve(ACCEPTED)) },
        from: FROM,
        render: { origin: ORIGIN, mode: "local" },
      });
      const outbox = createNoticeOutbox({ db: migrator.db, mailer, secret: requireEnv("BETTER_AUTH_SECRET"), appOrigin: ORIGIN, autoSweep: false });
      const out = await authorizeMfaReplacement({ migratorUrl: t.migratorUrl, email: a.email, reason: "Identity verified by the project owner (test)", operator: "local-test-operator", execute: true, confirm: a.email, outbox });
      expect(out).toMatchObject({ status: "authorized", notified: true });
      expect(sent.length).toBe(1);
      expect((await jobs(a.userId)).map((x) => x.notice_kind)).toContain("mfa_replacement_authorized");
    } finally {
      await migrator.pool.end();
    }
  });
});

describe("real local Mailpit inbox (SMTP, no idempotency)", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb("mailpit");
  });
  afterAll(async () => {
    await t?.drop();
  });
  afterEach(() => resetOutboxProcessStateForTests());

  it("an outbox notice reaches Mailpit exactly once, with the local footer and no link", async () => {
    const api = requireEnv("MAILPIT_API");
    const app = new pg.Client({ connectionString: t.appUrl });
    await app.connect();
    try {
      const email = fictional("mail.mailpit");
      registerMailRecipient(email);
      const ids = await rawAdult(app, email);
      const mailer = createMailer({ host: requireEnv("SMTP_HOST"), port: Number(requireEnv("SMTP_PORT")), from: FROM, appOrigin: ORIGIN });
      const outbox = createNoticeOutbox({ db: t.handle.db, mailer, secret: requireEnv("BETTER_AUTH_SECRET"), appOrigin: ORIGIN, autoSweep: false });
      const staged = await t.handle.db.transaction((tx) => outbox.stage(tx, { userId: ids.userId, email, kind: "security_notice", notice: "mfa_enrolled" }));
      expect(await outbox.dispatch(staged)).toBe("accepted");
      const found = (await (await fetch(`${api}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}&limit=10`)).json()) as { messages: { ID: string; Subject: string }[] };
      expect(found.messages.length).toBe(1);
      const full = (await (await fetch(`${api}/api/v1/message/${found.messages[0]!.ID}`)).json()) as { Text: string; HTML: string };
      expect(full.Text).toContain("Message envoyé par l’environnement local de développement de Teka Edu");
      expect(/https?:\/\//.test(full.Text)).toBe(false);
      const r = (await t.fixtureHandle().pool.query<Row>("select * from mail_outbox where id = $1", [staged.id])).rows[0]!;
      expect(r).toMatchObject({ status: "accepted", provider: "mailpit", provider_message_id: null });
      expect(await outbox.dispatch(staged)).toBe("not_claimed");
    } finally {
      await app.end();
    }
  });
});
