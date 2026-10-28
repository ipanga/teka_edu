/**
 * Phase 3D.1 durable outbox for TOKEN-FREE notices (Root Q1 option C; migration 0016).
 *
 * stage()    INSIDE the business transaction (same connection, same COMMIT): one 'outbox' row
 *            with the adult id, the template version and two keyed one-way digests (HMAC-SHA256
 *            under a key derived from BETTER_AUTH_SECRET): the recipient address, and the WHOLE
 *            rendered payload. A rollback leaves no row; nothing is sent before COMMIT.
 * dispatch() AFTER COMMIT, on the pool, never inside a transaction. The total budget (15 s) is
 *            a MONOTONIC deadline taken before the first pool acquisition, so pool waits count.
 *            Per attempt: claim (one statement, FOR UPDATE SKIP LOCKED, attempts + 1, 60 s
 *            lease) -> the PRE-SEND CHECK, one statement and the LAST await before the provider
 *            call: this worker still owns the claim, fresh remaining lease and 23-hour window
 *            (database clock_timestamp(), anchored to a local monotonic time taken BEFORE the
 *            statement, so a slow answer only shortens them), and the current address -> then,
 *            synchronously: re-render with the code's template and compare both digests (any
 *            payload byte or recipient difference abandons the job: never a different body under
 *            the same key, never the wrong recipient) -> ONE attempt whose real cancellation
 *            fires at min(5 s, budget left, lease left - margin, window left - margin); with
 *            less than 500 ms of that left, nothing is sent at all (no forced minimum) -> release
 *            by claim token. A retry waits in the row (not_before) and, while the budget allows,
 *            is claimed again by the same process; otherwise a later sweep may claim it.
 * sweep()    bounded recovery (at most once a minute per process; the throttle is consumed only
 *            once a concurrency slot was actually acquired): an expired lease becomes uncertain
 *            (Resend: retried with the same key inside the window; SMTP: abandoned_unknown, never
 *            re-sent), a job past created_at + 23 h is abandoned (never a blind resend), and at
 *            most 3 stale due jobs (older than 30 s: left by a crash after COMMIT, or pending
 *            because the concurrency cap was reached) are dispatched. It runs after a dispatch,
 *            after EVERY committed auth transaction (even one without a notice of its own:
 *            auth/transaction.ts) and once at server start (mail/recovery.ts).
 * wakeup     a sweep that runs too early for a job (younger than 30 s, a retry not yet due, a
 *            lease still running, more than 3 stale jobs) must not lose the only trigger it had.
 *            So ONE process-wide, unref'd timer slot (never a queue: a later request only moves
 *            it earlier) is armed from evidence only: by an executed sweep when the database
 *            still holds active work (at the moment that work is due, never before the throttle
 *            opens), by a dispatch whose job did not end, by a sweep refused for capacity (short
 *            retry), and after a failed sweep (at most 3 consecutive times). With no active job
 *            nothing is armed: no polling loop, no broker. Tests with autoSweep: false arm nothing.
 * Every statement touches at most one row, or a bounded id-ordered SKIP LOCKED set; none runs
 * while a provider call is in flight and no connection is held across one (safe with a pool of
 * one connection). In-process concurrency is capped: over the cap a job simply stays pending in
 * the database (no unbounded memory queue). Every time comparison of the database is
 * clock_timestamp() (fresh after any wait); the guard trigger re-checks them for every role.
 *
 * Conservative by construction: a lost claim, an expired lease or window, an unreadable clock
 * value or an exhausted budget means NO send; a holder that may have sent never reports "not
 * sent" (the trigger refuses it after the lease expired, the reaper then marks it uncertain).
 * Durability records the intent, not a receipt: "accepted" is a provider acceptance; a crash
 * before the first claim or after an uncertain attempt can still leave a notice unsent or
 * (SMTP) unknown. Logs carry the kind, an outcome code and counts only.
 */
import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Mailer } from "../auth/mailer";
import { frozenAttemptOf } from "../auth/mailer";
import type { Db, Tx } from "../db/client";
import { isSecurityNoticeKind, MAIL_TEMPLATE_VERSION, type MailMessage, type OutboxMessageKind, type SecurityNoticeKind } from "./catalog";
import { FINAL_STATUSES as FINAL_STATUS_LIST, type FinalStatus, type OutcomeCode } from "./codes";
import type { MailProvider } from "./config";
import { freezeMail, MIN_ATTEMPT_MS, PER_ATTEMPT_TIMEOUT_MS, realClock, BACKGROUND_BUDGET_MS, type Clock, type FrozenMail } from "./delivery";
import { backoffMs, decide, MAX_OUTBOX_DELAY_MS, type AttemptResult } from "./outcome";
import type { RenderContext } from "./templates";

export type NoticeIntent = { userId: string; email: string } & ({ kind: "password_changed" } | { kind: "security_notice"; notice: SecurityNoticeKind });
export type StagedNotice = { readonly id: string };
export type DispatchResult = FinalStatus | "pending" | "not_claimed" | "lease_lost" | "capacity";
export type SweepResult = { reaped: number; expired: number; dispatched: number };

export type NoticeOutbox = {
  stage(tx: Pick<Tx, "execute"> | Pick<Db, "execute">, intent: NoticeIntent): Promise<StagedNotice>;
  dispatch(staged: StagedNotice): Promise<DispatchResult>;
  sweep(limit?: number): Promise<SweepResult>;
};

/** Labelled TEST-ONLY synchronisation point (deterministic real-PG tests); the application never passes it. */
export type OutboxTestHooks = {
  /** After the claim, before the pre-send check (e.g. a delayed address lookup, a reaper, a clock shift). */
  beforePreSendCheck?: (jobId: string) => Promise<void>;
};

export const LEASE_SECONDS = 60;
/** Lease / window time an attempt leaves unused, so that its holder can still release it in time. */
export const LEASE_MARGIN_MS = 2000;
export const MAX_IN_FLIGHT = 8;
export const SWEEP_INTERVAL_MS = 60_000;
export const SWEEP_MIN_AGE_SECONDS = 30;
export const SWEEP_LIMIT = 3;
const RETRY_MARGIN_MS = 100;
const FINAL_STATUSES: ReadonlySet<DispatchResult> = new Set<DispatchResult>(FINAL_STATUS_LIST);
/** Wakeup bounds: never sooner than 1 s, never later than 24 h (the 23-hour window ends first). */
export const WAKE_MIN_MS = 1000;
export const WAKE_MAX_MS = 24 * 3_600_000;
/** Retry delay of a sweep refused because every concurrency slot was busy. */
export const WAKE_CAPACITY_RETRY_MS = 5000;
/** Consecutive failed sweeps after which no further wakeup is armed (the next request retries). */
export const WAKE_MAX_FAILURES = 3;

/**
 * Process-wide: concurrent in-process dispatches, the last sweep and the ONE wakeup slot
 * (bounded, never queued).
 */
const proc = {
  inFlight: 0,
  lastSweepAt: Number.NEGATIVE_INFINITY,
  wake: null as { timer: ReturnType<typeof setTimeout>; at: number } | null,
  failures: 0,
};
export function resetOutboxProcessStateForTests(): void {
  proc.inFlight = 0;
  proc.lastSweepAt = Number.NEGATIVE_INFINITY;
  if (proc.wake) clearTimeout(proc.wake.timer);
  proc.wake = null;
  proc.failures = 0;
}

/** TEST-ONLY: the armed wakeup, as a delay from `now` (ms), or null. */
export function pendingWakeupMsForTests(now: number): number | null {
  return proc.wake ? proc.wake.at - now : null;
}

/**
 * Arms the single wakeup slot `delayMs` from now (clamped to [WAKE_MIN_MS, WAKE_MAX_MS]); an
 * already armed EARLIER wakeup is kept (it will re-evaluate), a later one is moved earlier.
 */
function armWakeup(now: number, delayMs: number, run: () => void): void {
  const ms = Math.min(WAKE_MAX_MS, Math.max(WAKE_MIN_MS, Math.ceil(Number.isFinite(delayMs) ? delayMs : WAKE_MIN_MS)));
  const at = now + ms;
  if (proc.wake && proc.wake.at <= at) return;
  if (proc.wake) clearTimeout(proc.wake.timer);
  const timer = setTimeout(() => {
    proc.wake = null;
    run();
  }, ms);
  timer.unref?.();
  proc.wake = { timer, at };
}

/** Takes one concurrency slot, or none (never waits, never queues). */
function acquireSlot(): boolean {
  if (proc.inFlight >= MAX_IN_FLIGHT) return false;
  proc.inFlight += 1;
  return true;
}

const keyCache = new Map<string, Buffer>();
/** The binding key: HKDF-SHA256 of the server secret with a domain label (never stored). */
function bindingKey(secret: string): Buffer {
  let k = keyCache.get(secret);
  if (!k) {
    k = Buffer.from(hkdfSync("sha256", Buffer.from(secret, "utf8"), Buffer.from("teka-mail-binding", "utf8"), Buffer.from("v1", "utf8"), 32));
    keyCache.clear();
    keyCache.set(secret, k);
  }
  return k;
}

export function recipientDigest(secret: string, address: string): string {
  return createHmac("sha256", bindingKey(secret)).update("recipient\u0000").update(address, "utf8").digest("hex");
}

export function payloadDigest(secret: string, mail: Pick<FrozenMail, "templateVersion" | "from" | "to" | "subject" | "text" | "html">): string {
  return createHmac("sha256", bindingKey(secret)).update(JSON.stringify(["payload", mail.templateVersion, mail.from, mail.to, mail.subject, mail.text, mail.html]), "utf8").digest("hex");
}

const sameHex = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));

/**
 * The cancellation deadline of one attempt (ms), from local MONOTONIC times: the smallest of the
 * per-attempt timeout, the budget left and the lease / window left minus the release margin.
 * Below MIN_ATTEMPT_MS (or for any non-finite input) it is null: the attempt must not start.
 */
export function attemptTimeoutMs(t: { now: number; deadline: number; leaseEnd: number; windowEnd: number }): number | null {
  const ms = Math.min(PER_ATTEMPT_TIMEOUT_MS, t.deadline - t.now, t.leaseEnd - LEASE_MARGIN_MS - t.now, t.windowEnd - LEASE_MARGIN_MS - t.now);
  return Number.isFinite(ms) && ms >= MIN_ATTEMPT_MS ? Math.floor(ms) : null;
}

/** A database duration (text of a bigint) or null when absent / unreadable: never trusted as time left. */
function durationMs(v: string | null): number | null {
  if (v === null || !/^-?\d{1,15}$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : null;
}

/** Fixed sender and context of a TEST DOUBLE mailer (no frozen-attempt capability). */
const DOUBLE_FROM = "Teka Edu (test double)";

type Claimed = {
  id: string;
  message_kind: OutboxMessageKind;
  notice_kind: string | null;
  user_id: string;
  template_version: string;
  recipient_digest: string;
  payload_digest: string;
  attempts: number;
  uncertain: boolean;
  claim_token: string;
};

type PreSend = { owned: boolean; email: string | null; lease_ms: string | null; window_ms: string | null };

function messageOf(row: Pick<Claimed, "message_kind" | "notice_kind">, to: string): MailMessage | null {
  if (row.message_kind === "password_changed") return { kind: "password_changed", to };
  if (row.message_kind === "security_notice" && isSecurityNoticeKind(row.notice_kind)) return { kind: "security_notice", to, notice: row.notice_kind };
  return null;
}

/**
 * `autoSweep` (default true): run the throttled recovery after each dispatch and arm wakeups
 * (tests turn it off to drive sweeps explicitly). `budgetMs` (default 15 s) and `testHooks`
 * exist for tests only.
 */
export function createNoticeOutbox(deps: { db: Db; mailer: Mailer; secret: string; appOrigin: string; clock?: Clock; autoSweep?: boolean; budgetMs?: number; testHooks?: OutboxTestHooks }): NoticeOutbox {
  const clock = deps.clock ?? realClock;
  const budgetMs = deps.budgetMs ?? BACKGROUND_BUDGET_MS;
  const cap = frozenAttemptOf(deps.mailer);
  const render: RenderContext = cap?.render ?? { origin: deps.appOrigin, mode: "local" };
  const from = cap?.from ?? DOUBLE_FROM;
  const provider: MailProvider = cap?.transport.provider ?? "mailpit";
  const idempotent = cap?.transport.idempotent ?? false;

  /** One attempt: the real frozen send, or (test double) the mailer method itself. */
  const attempt = async (frozen: FrozenMail, message: MailMessage, timeoutMs: number): Promise<AttemptResult> => {
    if (cap) return cap.attempt(frozen, timeoutMs);
    try {
      if (message.kind === "password_changed") await deps.mailer.sendPasswordChanged(message.to);
      else if (message.kind === "security_notice") await deps.mailer.sendSecurityNotice(message.to, message.notice);
      return { class: "accepted", code: "accepted" };
    } catch {
      return { class: "uncertain", code: "network" };
    }
  };

  const claim = async (where: { id: string } | { stale: true }): Promise<Claimed | null> => {
    const target =
      "id" in where
        ? sql`id = ${where.id} and`
        : sql`created_at < clock_timestamp() - make_interval(secs => ${SWEEP_MIN_AGE_SECONDS}) and`;
    const r = await deps.db.execute<Claimed>(sql`
      update mail_outbox
         set status = 'claimed', claim_token = gen_random_uuid(), lease_until = clock_timestamp() + make_interval(secs => ${LEASE_SECONDS}),
             attempts = attempts + 1, provider = coalesce(provider, ${provider})
       where id = (
         select id from mail_outbox
          where ${target} record_kind = 'outbox' and status = 'pending' and not_before <= clock_timestamp() and attempts < 3
            and clock_timestamp() < created_at + interval '23 hours' and (provider is null or provider = ${provider})
          order by not_before, id
          limit 1
          for update skip locked)
      returning id, message_kind, notice_kind, user_id, template_version, recipient_digest, payload_digest, attempts, uncertain, claim_token::text as claim_token`);
    return r.rows[0] ?? null;
  };

  /** Ownership, fresh lease / window left (database clock) and the current address, in ONE statement. */
  const preSendCheck = async (job: Claimed): Promise<PreSend | null> => {
    const r = await deps.db.execute<PreSend>(sql`
      select coalesce(o.status = 'claimed' and o.claim_token = ${job.claim_token}::uuid, false) as owned, u.email,
             (extract(epoch from (o.lease_until - clock_timestamp())) * 1000)::bigint::text as lease_ms,
             (extract(epoch from (o.created_at + interval '23 hours' - clock_timestamp())) * 1000)::bigint::text as window_ms
        from mail_outbox o left join auth_user u on u.id = o.user_id
       where o.id = ${job.id}`);
    return r.rows[0] ?? null;
  };

  const release = async (job: Claimed, next: { status: FinalStatus | "pending"; uncertain: boolean; code: OutcomeCode; delayMs?: number; providerMessageId?: string }): Promise<boolean> => {
    const delay = Math.max(0, Math.min(MAX_OUTBOX_DELAY_MS, Math.round(next.delayMs ?? 0)));
    // A refused release (e.g. a definite refusal after this worker's lease expired: the guard,
    // on a fresh clock, keeps it uncertain) leaves the row to the reaper, which marks it uncertain.
    const r = await deps.db.execute(sql`
      update mail_outbox
         set status = ${next.status}, uncertain = uncertain or ${next.uncertain}, claim_token = null, lease_until = null, last_outcome = ${next.code},
             provider_message_id = ${next.status === "accepted" && provider === "resend" ? (next.providerMessageId ?? null) : null},
             not_before = case when ${next.status} = 'pending' then clock_timestamp() + make_interval(secs => ${delay / 1000}) else not_before end
       where id = ${job.id} and claim_token = ${job.claim_token}::uuid and status = 'claimed'
      returning id`).catch(() => null);
    return r !== null && r.rows.length === 1;
  };

  /** One claimed attempt; returns the job's state after it and, for a retry, the window end. */
  const runClaimed = async (job: Claimed, deadline: number): Promise<{ result: DispatchResult; retryInMs?: number }> => {
    await deps.testHooks?.beforePreSendCheck?.(job.id);
    // Anchored BEFORE the statement: the lease / window it measures end no earlier than this.
    const anchor = clock.now();
    const check = await preSendCheck(job);
    // ---- No await between this check and the provider call (only the branches that send ----
    // ---- nothing await their release).                                                  ----
    if (!check || check.owned !== true) return { result: "lease_lost" };
    const leaseLeft = durationMs(check.lease_ms);
    const windowLeft = durationMs(check.window_ms);
    const to = check.email;
    const message = to ? messageOf(job, to) : null;
    if (!to || !message) {
      const ok = await release(job, { status: "abandoned_changed", uncertain: job.uncertain, code: "recipient_missing" });
      return { result: ok ? "abandoned_changed" : "lease_lost" };
    }
    let frozen: FrozenMail | null = null;
    if (job.template_version === MAIL_TEMPLATE_VERSION) {
      try {
        frozen = freezeMail(message, render, from, job.id);
      } catch {
        frozen = null;
      }
    }
    // Exactly the payload bound at staging, to exactly that recipient, or nothing at all.
    if (!frozen || !sameHex(recipientDigest(deps.secret, to), job.recipient_digest) || !sameHex(payloadDigest(deps.secret, frozen), job.payload_digest)) {
      const ok = await release(job, { status: "abandoned_changed", uncertain: job.uncertain, code: "payload_changed" });
      return { result: ok ? "abandoned_changed" : "lease_lost" };
    }
    const now = clock.now();
    const leaseEnd = leaseLeft === null ? Number.NaN : anchor + leaseLeft;
    const windowEnd = windowLeft === null ? Number.NaN : anchor + windowLeft;
    const timeoutMs = attemptTimeoutMs({ now, deadline, leaseEnd, windowEnd });
    if (timeoutMs === null) {
      // Not enough budget, lease or window left, or an unreadable clock value: NOTHING is sent.
      // Only a READ window that is closing ends the job (truthfully: this attempt sent nothing);
      // anything else waits pending (and the guard keeps it uncertain if the lease already expired).
      const windowShort = windowLeft !== null && windowEnd - LEASE_MARGIN_MS - now < MIN_ATTEMPT_MS;
      const leaseShort = !(leaseEnd - LEASE_MARGIN_MS - now >= MIN_ATTEMPT_MS);
      const ok = windowShort
        ? await release(job, { status: job.uncertain ? "abandoned_unknown" : "abandoned_not_accepted", uncertain: job.uncertain, code: "window_expired" })
        : await release(job, { status: "pending", uncertain: job.uncertain, code: leaseShort ? "lease_expired" : "budget_exhausted" });
      return { result: !ok ? "lease_lost" : windowShort ? (job.uncertain ? "abandoned_unknown" : "abandoned_not_accepted") : "pending" };
    }
    const result = await attempt(frozen, message, timeoutMs);
    const d = decide({
      uncertain: job.uncertain,
      attempts: job.attempts,
      idempotent,
      result,
      backoffMs: backoffMs(job.attempts, clock.random),
      // Durable retry: within the outbox delay cap and before the 23 h window closes (local estimate; the guard re-checks).
      canRetry: (delay) => delay <= MAX_OUTBOX_DELAY_MS && delay + MIN_ATTEMPT_MS + LEASE_MARGIN_MS < windowEnd - clock.now(),
    });
    if (d.kind === "final") {
      const ok = await release(job, { status: d.status, uncertain: d.uncertain, code: result.code, providerMessageId: result.providerMessageId });
      if (ok && d.status !== "accepted") console.error(`[mail] ${job.message_kind} not confirmed: ${d.status} (${result.code}, ${job.attempts} attempt${job.attempts === 1 ? "" : "s"})`);
      return { result: ok ? d.status : "lease_lost" };
    }
    const ok = await release(job, { status: "pending", uncertain: d.uncertain, code: result.code, delayMs: d.delayMs });
    return ok ? { result: "pending", retryInMs: d.delayMs } : { result: "lease_lost" };
  };

  /** Attempts one claimed job until it is final, waits durably, or the (monotonic) deadline nears. */
  const drive = async (first: Claimed, deadline: number): Promise<DispatchResult> => {
    let job: Claimed | null = first;
    for (;;) {
      const step = await runClaimed(job, deadline);
      if (step.result !== "pending" || step.retryInMs === undefined) return step.result;
      if (step.retryInMs + RETRY_MARGIN_MS + MIN_ATTEMPT_MS > deadline - clock.now()) return "pending";
      // not_before is the database clock: wait a little past it before claiming again.
      await clock.sleep(step.retryInMs + RETRY_MARGIN_MS);
      if (deadline - clock.now() < MIN_ATTEMPT_MS) return "pending";
      job = await claim({ id: job.id });
      if (!job) return "not_claimed";
    }
  };

  /**
   * When the earliest active job needs a sweep (ms from the database clock, may be <= 0), or null
   * when no job is pending or claimed: a running lease ends (reap), a claimable job becomes due
   * (not_before, and 30 s old), any other pending job reaches the end of its window (expiry).
   */
  const nextDueMs = async (): Promise<number | null> => {
    const r = await deps.db.execute<{ due_ms: string | null }>(sql`
      select (extract(epoch from (min(case
                when status = 'claimed' then lease_until
                when attempts < 3 and (provider is null or provider = ${provider})
                  then least(greatest(not_before, created_at + make_interval(secs => ${SWEEP_MIN_AGE_SECONDS})), created_at + interval '23 hours')
                else created_at + interval '23 hours' end) - clock_timestamp())) * 1000)::bigint::text as due_ms
        from mail_outbox
       where record_kind = 'outbox' and status in ('pending', 'claimed')`);
    return durationMs(r.rows[0]?.due_ms ?? null);
  };

  const wakeEnabled = deps.autoSweep !== false;
  /** Asks for a sweep `dueMs` from now, never before the throttle opens (one slot, see armWakeup). */
  const wakeAfter = (dueMs: number) => {
    if (!wakeEnabled) return;
    const now = clock.now();
    armWakeup(now, Math.max(dueMs, proc.lastSweepAt + SWEEP_INTERVAL_MS - now), () => void runSweep(SWEEP_LIMIT, true));
  };

  const runSweep = async (limit: number, fromWake: boolean): Promise<SweepResult> => {
    const out: SweepResult = { reaped: 0, expired: 0, dispatched: 0 };
    if (clock.now() - proc.lastSweepAt < SWEEP_INTERVAL_MS) {
      // A wakeup that finds the throttle closed is deferred to its opening, never dropped.
      if (fromWake) wakeAfter(0);
      return out;
    }
    // The throttle is consumed only once a slot is held: a sweep refused for capacity stays due.
    if (!acquireSlot()) {
      if (wakeEnabled) armWakeup(clock.now(), WAKE_CAPACITY_RETRY_MS, () => void runSweep(SWEEP_LIMIT, true));
      return out;
    }
    proc.lastSweepAt = clock.now();
    let dueMs: number | null = null;
    let failed = false;
    try {
      // A lost lease may have sent: uncertain. Retried (same key) only by an idempotent provider.
      const reaped = await deps.db.execute(sql`
        update mail_outbox
           set status = case when provider = 'resend' and attempts < 3 and clock_timestamp() < created_at + interval '23 hours' then 'pending' else 'abandoned_unknown' end,
               not_before = case when provider = 'resend' and attempts < 3 and clock_timestamp() < created_at + interval '23 hours' then clock_timestamp() else not_before end,
               uncertain = true, claim_token = null, lease_until = null, last_outcome = 'lease_expired'
         where id in (select id from mail_outbox where record_kind = 'outbox' and status = 'claimed' and lease_until < clock_timestamp() order by id limit 20 for update skip locked)
        returning id`);
      out.reaped = reaped.rows.length;
      // Past the window: never a blind resend.
      const expired = await deps.db.execute(sql`
        update mail_outbox
           set status = case when uncertain then 'abandoned_unknown' else 'abandoned_not_accepted' end, last_outcome = 'window_expired'
         where id in (select id from mail_outbox where record_kind = 'outbox' and status = 'pending' and clock_timestamp() >= created_at + interval '23 hours' order by id limit 20 for update skip locked)
        returning id`);
      out.expired = expired.rows.length;
      for (let i = 0; i < limit; i++) {
        const deadline = clock.now() + budgetMs;
        const job = await claim({ stale: true });
        if (!job) break;
        await drive(job, deadline);
        out.dispatched += 1;
      }
      // Work left (too young, not yet due, leased, beyond the limit) keeps its wakeup.
      if (wakeEnabled) dueMs = await nextDueMs();
    } catch {
      failed = true;
      console.error("[mail] outbox step failed");
    } finally {
      proc.inFlight -= 1;
    }
    if (failed) {
      if (proc.failures < WAKE_MAX_FAILURES) {
        proc.failures += 1;
        wakeAfter(0);
      }
    } else {
      proc.failures = 0;
      if (dueMs !== null) wakeAfter(dueMs);
    }
    return out;
  };

  const outbox: NoticeOutbox = {
    async stage(tx, intent) {
      const message: MailMessage = intent.kind === "password_changed" ? { kind: "password_changed", to: intent.email } : { kind: "security_notice", to: intent.email, notice: intent.notice };
      // Rendered here only to bind its digest; the body itself is never stored.
      const frozen = freezeMail(message, render, from, "00000000-0000-4000-8000-000000000000");
      const r = await tx.execute<{ id: string }>(sql`
        insert into mail_outbox (record_kind, message_kind, notice_kind, template_version, user_id, recipient_digest, payload_digest)
        values ('outbox', ${intent.kind}, ${intent.kind === "security_notice" ? intent.notice : null}, ${frozen.templateVersion}, ${intent.userId},
                ${recipientDigest(deps.secret, intent.email)}, ${payloadDigest(deps.secret, frozen)})
        returning id`);
      const id = r.rows[0]?.id;
      if (!id) throw new Error("mail job not staged");
      return { id };
    },
    async dispatch(staged) {
      // The budget starts now, before the pool is even asked for a connection.
      const deadline = clock.now() + budgetMs;
      let result: DispatchResult = "capacity";
      if (acquireSlot()) {
        try {
          const job = await claim({ id: staged.id });
          result = job ? await drive(job, deadline) : "not_claimed";
        } catch {
          console.error("[mail] outbox step failed");
          result = "pending";
        } finally {
          proc.inFlight -= 1;
        }
      }
      if (deps.autoSweep !== false) await outbox.sweep().catch(() => undefined);
      // A job that did not end here (capacity, a durable retry, a lost claim) keeps a wakeup.
      if (!FINAL_STATUSES.has(result)) wakeAfter(0);
      return result;
    },
    sweep(limit = SWEEP_LIMIT) {
      return runSweep(limit, false);
    },
  };
  return outbox;
}
