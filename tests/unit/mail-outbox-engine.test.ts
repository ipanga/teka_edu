/**
 * Phase 3D.1 outbox ENGINE against a scripted fake database (no PostgreSQL; the real-PG
 * behaviour, triggers and barrier tests are in tests/integration/mail-outbox.test.ts).
 * Root D1-OUTBOX-PRESEND-VALIDITY / D1-OUTBOX-RECOVERY-TRIGGER regressions:
 * - the pre-send check is the LAST await before the provider call: a lost claim, a lease or
 *   window too short, an unreadable clock value or an exhausted budget means NO attempt at all
 *   (the former Math.max(500 ms, budget) forced attempt is gone);
 * - the budget is a monotonic deadline taken before the first database call (a slow claim or
 *   pool wait consumes it);
 * - the real AbortSignal fires at min(5 s, budget, lease - margin, window - margin);
 * - capacity: over the cap a dispatch returns "capacity" and a sweep refused for capacity does
 *   NOT consume the once-a-minute throttle;
 * - startup recovery runs exactly one bounded sweep from one unref'd timer; the server hook is
 *   Node-only and never runs during `next build`; every committed auth transaction starts it;
 * - a sweep that runs too early for a RECENT job (startup at 5 s vs the 30 s minimum age; the
 *   60 s throttle) keeps one wakeup for it: startup, a committed auth request without a notice,
 *   a not-yet-due retry, capacity and a burst over the sweep limit are driven on fake timers
 *   against a modelled table, never by ageing a job artificially; the wakeup is a single slot,
 *   nothing is armed without an active job, and a failing database is retried a bounded number
 *   of times.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMailerFromRuntime } from "@/server/auth/mailer";
import type { Db } from "@/server/db/client";
import { MAIL_TEMPLATE_VERSION } from "@/server/mail/catalog";
import { freezeMail, MIN_ATTEMPT_MS, PER_ATTEMPT_TIMEOUT_MS, realClock, type Clock, type MailTransport } from "@/server/mail/delivery";
import type { AttemptResult } from "@/server/mail/outcome";
import { runAuthTransaction } from "@/server/auth/transaction";
import {
  attemptTimeoutMs,
  createNoticeOutbox,
  LEASE_MARGIN_MS,
  LEASE_SECONDS,
  MAX_IN_FLIGHT,
  payloadDigest,
  pendingWakeupMsForTests,
  recipientDigest,
  resetOutboxProcessStateForTests,
  SWEEP_INTERVAL_MS,
  SWEEP_LIMIT,
  SWEEP_MIN_AGE_SECONDS,
  WAKE_CAPACITY_RETRY_MS,
  WAKE_MAX_FAILURES,
  type NoticeOutbox,
} from "@/server/mail/outbox";
import { scheduleStartupMailRecovery, startupMailRecovery, STARTUP_RECOVERY_DELAY_MS } from "@/server/mail/recovery";
import { externalAttempts } from "../support/network-guard";
import { fictionalAddress, LOCAL_FROM, LOCAL_ORIGIN } from "../support/mail-fixtures";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SECRET = "s".repeat(48);
const dialect = new PgDialect();
const ACCEPTED: AttemptResult = { class: "accepted", code: "accepted" };

type Kind = "claim" | "check" | "release" | "reap" | "expire" | "due" | "other";
function kindOf(text: string): Kind {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.startsWith("update mail_outbox set status = 'claimed'")) return "claim";
  if (t.includes("from mail_outbox o left join auth_user u")) return "check";
  if (t.includes("last_outcome = 'lease_expired'")) return "reap";
  if (t.includes("last_outcome = 'window_expired'")) return "expire";
  if (t.startsWith("update mail_outbox set status = $")) return "release";
  if (t.includes("as due_ms")) return "due";
  return "other";
}

type Call = { kind: Kind; params: unknown[] };
type Handler = (kind: Kind, params: unknown[], text: string) => Promise<{ rows: unknown[] }> | { rows: unknown[] };

/**
 * A scripted stand-in for the Drizzle handle: only `execute` is used by the engine (and
 * `transaction`, which runs its callback on the same scripted handle, for the auth wrapper).
 */
function fakeDb(handler: Handler): { db: Db; calls: Call[] } {
  const calls: Call[] = [];
  const db = {
    execute: async (q: SQL) => {
      const { sql, params } = dialect.sqlToQuery(q);
      const kind = kindOf(sql);
      calls.push({ kind, params });
      return handler(kind, params, sql);
    },
    transaction: async <T,>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };
  return { db: db as unknown as Db, calls };
}

/** A fake monotonic clock (time moves only when a test says so); sleep is real-time free. */
function fakeClock(): Clock & { t: number } {
  const c = { t: 50_000, now: () => c.t, sleep: (ms: number) => ((c.t += ms), Promise.resolve()), random: () => 0.5 };
  return c;
}

/** A labelled capture transport (resend-like); `send` may wait for the attempt's abort. */
function capture(opts: { waitForAbort?: boolean } = {}) {
  const sent: { at: number; signal: AbortSignal }[] = [];
  const aborted: number[] = [];
  const transport: MailTransport = {
    provider: "resend",
    idempotent: true,
    send: (_m, { signal }) => {
      const at = Date.now();
      sent.push({ at, signal });
      if (!opts.waitForAbort) return Promise.resolve({ ...ACCEPTED, providerMessageId: randomUUID() });
      return new Promise((resolve) =>
        signal.addEventListener(
          "abort",
          () => {
            aborted.push(Date.now() - at);
            resolve({ class: "uncertain", code: "timeout" });
          },
          { once: true },
        ),
      );
    },
  };
  return { sent, aborted, mailer: createMailerFromRuntime({ transport, from: LOCAL_FROM, render: { origin: LOCAL_ORIGIN, mode: "local" } }) };
}

function job() {
  const id = randomUUID();
  const to = fictionalAddress();
  const frozen = freezeMail({ kind: "security_notice", to, notice: "sessions_revoked" }, { origin: LOCAL_ORIGIN, mode: "local" }, LOCAL_FROM, id);
  const row = {
    id,
    message_kind: "security_notice",
    notice_kind: "sessions_revoked",
    user_id: randomUUID(),
    template_version: MAIL_TEMPLATE_VERSION,
    recipient_digest: recipientDigest(SECRET, to),
    payload_digest: payloadDigest(SECRET, frozen),
    attempts: 1,
    uncertain: false,
    claim_token: randomUUID(),
  };
  return { id, to, row };
}

/** Claim answers the row once; the check answers `check(to)`; a release succeeds. */
function scripted(j: ReturnType<typeof job>, check: (to: string) => Record<string, unknown>, onCheck?: () => void) {
  let claimed = false;
  return fakeDb((kind) => {
    if (kind === "claim") {
      if (claimed) return { rows: [] };
      claimed = true;
      return { rows: [j.row] };
    }
    if (kind === "check") {
      onCheck?.();
      return { rows: [check(j.to)] };
    }
    if (kind === "release") return { rows: [{ id: j.id }] };
    return { rows: [] };
  });
}

const make = (db: Db, mailer: ReturnType<typeof capture>["mailer"], clock: Clock, budgetMs?: number): NoticeOutbox =>
  createNoticeOutbox({ db, mailer, secret: SECRET, appOrigin: LOCAL_ORIGIN, clock, autoSweep: false, ...(budgetMs ? { budgetMs } : {}) });

/** The release statement's parameters: status, uncertain, code (in that order in the SQL). */
const releaseOf = (calls: Call[]) => calls.filter((c) => c.kind === "release").map((c) => c.params.slice(0, 3));

afterEach(() => {
  resetOutboxProcessStateForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("attempt deadline (pure)", () => {
  const base = { now: 0, deadline: 15_000, leaseEnd: 60_000, windowEnd: 3_600_000 };
  it("is the smallest of per-attempt, budget, lease - margin, window - margin", () => {
    expect(attemptTimeoutMs(base)).toBe(PER_ATTEMPT_TIMEOUT_MS);
    expect(attemptTimeoutMs({ ...base, deadline: 1200 })).toBe(1200);
    expect(attemptTimeoutMs({ ...base, leaseEnd: LEASE_MARGIN_MS + 1300 })).toBe(1300);
    expect(attemptTimeoutMs({ ...base, windowEnd: LEASE_MARGIN_MS + 900 })).toBe(900);
  });
  it("never forces a minimum: under 500 ms left, negative or non-finite -> no attempt", () => {
    for (const t of [{ deadline: MIN_ATTEMPT_MS - 1 }, { deadline: -5000 }, { leaseEnd: LEASE_MARGIN_MS + 499 }, { leaseEnd: -1 }, { windowEnd: 0 }, { leaseEnd: Number.NaN }, { windowEnd: Number.NaN }, { deadline: Number.POSITIVE_INFINITY, leaseEnd: Number.POSITIVE_INFINITY, windowEnd: Number.POSITIVE_INFINITY, now: Number.NaN }]) {
      expect([t, attemptTimeoutMs({ ...base, ...t })]).toEqual([t, null]);
    }
  });
});

describe("pre-send check: the last await before the provider call", () => {
  const healthy = (to: string) => ({ owned: true, email: to, lease_ms: "59000", window_ms: "80000000" });

  it("a healthy claim sends once, then releases accepted; the statements run claim -> check -> release", async () => {
    const j = job();
    const cap = capture();
    const f = scripted(j, healthy);
    expect(await make(f.db, cap.mailer, fakeClock()).dispatch({ id: j.id })).toBe("accepted");
    expect(cap.sent.length).toBe(1);
    expect(f.calls.map((c) => c.kind)).toEqual(["claim", "check", "release"]);
  });

  it("a claim no longer owned (reaped / reclaimed): no attempt, no release", async () => {
    const j = job();
    const cap = capture();
    const f = scripted(j, (to) => ({ ...healthy(to), owned: false }));
    expect(await make(f.db, cap.mailer, fakeClock()).dispatch({ id: j.id })).toBe("lease_lost");
    expect(cap.sent).toEqual([]);
    expect(f.calls.map((c) => c.kind)).toEqual(["claim", "check"]);
  });

  it("a lease too short (or already expired, or unreadable): no attempt, back to pending with uncertainty unchanged", async () => {
    for (const lease of [String(LEASE_MARGIN_MS + MIN_ATTEMPT_MS - 1), "0", "-30000", null, "abc", "1e9", "99999999999999999999"]) {
      resetOutboxProcessStateForTests();
      const j = job();
      const cap = capture();
      const f = scripted(j, (to) => ({ ...healthy(to), lease_ms: lease }));
      expect([lease, await make(f.db, cap.mailer, fakeClock()).dispatch({ id: j.id })]).toEqual([lease, "pending"]);
      expect(cap.sent).toEqual([]);
      expect(releaseOf(f.calls)).toEqual([["pending", false, "lease_expired"]]);
    }
  });

  it("a window about to close: no attempt, final abandoned_not_accepted (window_expired) — truthful, nothing was ever possibly accepted", async () => {
    const j = job();
    const cap = capture();
    const f = scripted(j, (to) => ({ ...healthy(to), window_ms: String(LEASE_MARGIN_MS + 100) }));
    expect(await make(f.db, cap.mailer, fakeClock()).dispatch({ id: j.id })).toBe("abandoned_not_accepted");
    expect(cap.sent).toEqual([]);
    expect(releaseOf(f.calls)).toEqual([["abandoned_not_accepted", false, "window_expired"]]);
    // An already uncertain job ends abandoned_unknown, never "not accepted".
    resetOutboxProcessStateForTests();
    const u = job();
    u.row.uncertain = true;
    const fu = scripted(u, (to) => ({ ...healthy(to), window_ms: "0" }));
    expect(await make(fu.db, cap.mailer, fakeClock()).dispatch({ id: u.id })).toBe("abandoned_unknown");
    expect(releaseOf(fu.calls)).toEqual([["abandoned_unknown", true, "window_expired"]]);
  });

  it("a slow claim / pool wait and a slow address lookup consume the budget: with < 500 ms left NOTHING is sent (no forced 500 ms)", async () => {
    const j = job();
    const cap = capture();
    const clock = fakeClock();
    // The check answers 14.6 s after the dispatch started (15 s budget): 400 ms left.
    const f = scripted(j, healthy, () => (clock.t += 14_600));
    expect(await make(f.db, cap.mailer, clock).dispatch({ id: j.id })).toBe("pending");
    expect(cap.sent).toEqual([]);
    expect(releaseOf(f.calls)).toEqual([["pending", false, "budget_exhausted"]]);
  });

  it("Phase 4 A2 (Root M2): a job staged under the historical teka-mail-v1 is abandoned by teka-mail-v2 code — never re-rendered, re-bound, re-signed or sent", async () => {
    expect(MAIL_TEMPLATE_VERSION).toBe("teka-mail-v2");
    for (const notice of ["mfa_recovery_requested", "sessions_revoked"] as const) {
      resetOutboxProcessStateForTests();
      const j = job();
      // As the v1 code bound it: the v1 label in the row AND inside its payload digest. Even a payload
      // whose bytes match today's rendering except for the label must not be sent.
      const current = freezeMail({ kind: "security_notice", to: j.to, notice }, { origin: LOCAL_ORIGIN, mode: "local" }, LOCAL_FROM, j.id);
      Object.assign(j.row, { notice_kind: notice, template_version: "teka-mail-v1", payload_digest: payloadDigest(SECRET, { ...current, templateVersion: "teka-mail-v1" }) });
      const cap = capture();
      const f = scripted(j, healthy);
      expect([notice, await make(f.db, cap.mailer, fakeClock()).dispatch({ id: j.id })]).toEqual([notice, "abandoned_changed"]);
      expect(cap.sent).toEqual([]);
      expect(f.calls.map((c) => c.kind)).toEqual(["claim", "check", "release"]);
      expect(releaseOf(f.calls)).toEqual([["abandoned_changed", false, "payload_changed"]]);
      // The release never rewrites the bound version or digests (no re-binding / re-signing).
      expect(f.calls.some((c) => c.params.includes("teka-mail-v2") || c.params.includes(payloadDigest(SECRET, current)))).toBe(false);
    }
  });

  it("a different current address: abandoned_changed, no attempt", async () => {
    const j = job();
    const cap = capture();
    const f = scripted(j, () => ({ owned: true, email: fictionalAddress(), lease_ms: "59000", window_ms: "80000000" }));
    expect(await make(f.db, cap.mailer, fakeClock()).dispatch({ id: j.id })).toBe("abandoned_changed");
    expect(cap.sent).toEqual([]);
  });
});

describe("real AbortSignal bounds (real timers, local fake transport)", () => {
  it("the attempt is aborted at the remaining BUDGET (here ~1.2 s), far before the 5 s per-attempt timeout", async () => {
    const j = job();
    const cap = capture({ waitForAbort: true });
    const clock = fakeClock();
    const f = scripted(j, (to) => ({ owned: true, email: to, lease_ms: "59000", window_ms: "80000000" }), () => (clock.t += 13_800));
    await make(f.db, cap.mailer, clock).dispatch({ id: j.id });
    expect(cap.sent.length).toBe(1);
    expect(cap.sent[0]!.signal.aborted).toBe(true);
    expect(cap.aborted[0]!).toBeGreaterThanOrEqual(1000);
    expect(cap.aborted[0]!).toBeLessThan(3000);
  });

  it("the attempt is aborted at the remaining LEASE minus the release margin (here ~1.3 s)", async () => {
    const j = job();
    const cap = capture({ waitForAbort: true });
    const f = scripted(j, (to) => ({ owned: true, email: to, lease_ms: String(LEASE_MARGIN_MS + 1300), window_ms: "80000000" }));
    await make(f.db, cap.mailer, fakeClock()).dispatch({ id: j.id });
    expect(cap.aborted.length).toBe(1);
    expect(cap.aborted[0]!).toBeGreaterThanOrEqual(1100);
    expect(cap.aborted[0]!).toBeLessThan(3000);
  });
});

describe("capacity and the recovery throttle", () => {
  it(`over ${MAX_IN_FLIGHT} in flight a dispatch returns "capacity" at once; a sweep refused for capacity does not consume the throttle`, async () => {
    const gates: (() => void)[] = [];
    // The first MAX_IN_FLIGHT claims hang until released; later ones (the sweep's) find nothing.
    let gated = 0;
    const f = fakeDb((kind) => (kind === "claim" && gated++ < MAX_IN_FLIGHT ? new Promise((r) => gates.push(() => r({ rows: [] }))) : { rows: [] }));
    const cap = capture();
    const outbox = make(f.db, cap.mailer, fakeClock());
    const running = Array.from({ length: MAX_IN_FLIGHT }, () => outbox.dispatch({ id: randomUUID() }));
    await vi.waitFor(() => expect(gates.length).toBe(MAX_IN_FLIGHT));
    expect(await outbox.dispatch({ id: randomUUID() })).toBe("capacity");
    const before = f.calls.length;
    expect(await outbox.sweep()).toEqual({ reaped: 0, expired: 0, dispatched: 0 });
    expect(f.calls.length).toBe(before);
    gates.forEach((g) => g());
    expect(await Promise.all(running)).toEqual(Array.from({ length: MAX_IN_FLIGHT }, () => "not_claimed"));
    // Not throttled: the refused sweep did not count as a run.
    await outbox.sweep();
    expect(f.calls.slice(before).map((c) => c.kind)).toEqual(["reap", "expire", "claim"]);
    // ...and now it is throttled (once a minute per process).
    const after = f.calls.length;
    await outbox.sweep();
    expect(f.calls.length).toBe(after);
  });
});

describe("startup recovery (one bounded sweep, no polling)", () => {
  it("the timer is unref'd (never keeps a process alive)", () => {
    const timer = scheduleStartupMailRecovery({ delayMs: 60_000, makeOutbox: () => ({ sweep: () => Promise.resolve({ reaped: 0, expired: 0, dispatched: 0 }) }) as unknown as NoticeOutbox });
    try {
      expect(timer.hasRef()).toBe(false);
    } finally {
      clearTimeout(timer);
    }
  });

  it("one timer runs exactly one sweep; nothing repeats (no polling)", async () => {
    vi.useFakeTimers();
    const sweep = vi.fn(() => Promise.resolve({ reaped: 0, expired: 0, dispatched: 1 }));
    scheduleStartupMailRecovery({ makeOutbox: () => ({ sweep }) as unknown as NoticeOutbox });
    await vi.advanceTimersByTimeAsync(STARTUP_RECOVERY_DELAY_MS - 1);
    expect(sweep).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(sweep).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(sweep).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never throws; logs one generic line only", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(" ")));
    expect(await startupMailRecovery(() => Promise.reject(new Error(`boom ${fictionalAddress()}`)))).toBeNull();
    expect(lines).toEqual(["[mail] startup recovery failed"]);
  });

  it("wiring: the Next server hook is Node-only and skips `next build`; every committed auth transaction starts the sweep (never on rollback)", () => {
    const hook = readFileSync(path.join(ROOT, "src/instrumentation.ts"), "utf8");
    expect(hook).toContain('process.env.NEXT_RUNTIME === "nodejs"');
    expect(hook).toContain('process.env.NEXT_PHASE === "phase-production-build"');
    expect(hook).toContain('await import("./server/mail/recovery")');
    const tx = readFileSync(path.join(ROOT, "src/server/auth/transaction.ts"), "utf8");
    const committed = tx.slice(tx.indexOf("// COMMITTED."));
    expect(committed).toContain("notices.sweep()");
    expect(tx.slice(0, tx.indexOf("// COMMITTED.")).includes("notices.sweep(")).toBe(false);
  });
});

const WINDOW_MS = 23 * 3_600_000;
type MJob = { j: ReturnType<typeof job>; createdAt: number; notBefore: number; status: string; leaseUntil: number | null; attempts: number; token: string | null };

/**
 * A MODELLED outbox table on the database clock Date.now() (fake timers): the claim, pre-send
 * check, release and due statements answer as their SQL does (a stale claim takes only a due
 * pending job OLDER than 30 s, oldest not_before first; the due time of a claimed job is its
 * lease end, of a claimable one max(not_before, created + 30 s)). Reap / expire find nothing.
 * `gate` may hold a claim by id (a busy slot) and then report the job as handled elsewhere.
 */
function modelDb(opts: { gate?: (id: string) => Promise<void> | null; fail?: boolean } = {}) {
  const jobs: MJob[] = [];
  const byParam = (params: unknown[]) => jobs.find((m) => params.includes(m.j.id));
  const f = fakeDb(async (kind, params, text) => {
    if (opts.fail) throw new Error("connection refused");
    const now = Date.now();
    if (kind === "claim") {
      let m: MJob | undefined;
      if (text.includes("created_at < clock_timestamp()")) {
        m = jobs
          .filter((x) => x.status === "pending" && x.notBefore <= now && x.createdAt < now - SWEEP_MIN_AGE_SECONDS * 1000 && x.attempts < 3)
          .sort((a, b) => a.notBefore - b.notBefore)[0];
      } else {
        m = byParam(params);
        const g = m ? opts.gate?.(m.j.id) : null;
        if (g && m) {
          await g;
          m.status = "accepted";
          return { rows: [] };
        }
        if (m && !(m.status === "pending" && m.notBefore <= now && m.attempts < 3)) m = undefined;
      }
      if (!m) return { rows: [] };
      Object.assign(m, { status: "claimed", attempts: m.attempts + 1, leaseUntil: now + LEASE_SECONDS * 1000, token: randomUUID() });
      return { rows: [{ ...m.j.row, attempts: m.attempts, claim_token: m.token }] };
    }
    if (kind === "check") {
      const m = byParam(params)!;
      return { rows: [{ owned: m.status === "claimed" && params.includes(m.token), email: m.j.to, lease_ms: String(m.leaseUntil! - now), window_ms: String(m.createdAt + WINDOW_MS - now) }] };
    }
    if (kind === "release") {
      const m = byParam(params);
      if (!m || m.status !== "claimed" || !params.includes(m.token)) return { rows: [] };
      Object.assign(m, { status: String(params[0]), leaseUntil: null, token: null });
      return { rows: [{ id: m.j.id }] };
    }
    if (kind === "due") {
      const active = jobs.filter((m) => m.status === "pending" || m.status === "claimed");
      if (active.length === 0) return { rows: [{ due_ms: null }] };
      const at = (m: MJob) =>
        m.status === "claimed" ? m.leaseUntil! : m.attempts < 3 ? Math.min(Math.max(m.notBefore, m.createdAt + SWEEP_MIN_AGE_SECONDS * 1000), m.createdAt + WINDOW_MS) : m.createdAt + WINDOW_MS;
      return { rows: [{ due_ms: String(Math.min(...active.map(at)) - now) }] };
    }
    return { rows: [] };
  });
  /** A committed pending job created `ageMs` ago (by the model clock: nothing is aged artificially). */
  const add = (ageMs: number, o: { notBeforeInMs?: number } = {}): MJob => {
    const now = Date.now();
    const m: MJob = { j: job(), createdAt: now - ageMs, notBefore: o.notBeforeInMs === undefined ? now - ageMs : now + o.notBeforeInMs, status: "pending", leaseUntil: null, attempts: 0, token: null };
    jobs.push(m);
    return m;
  };
  const sweeps = () => f.calls.filter((c) => c.kind === "reap").length;
  return { ...f, jobs, add, sweeps };
}

/** Fake setTimeout, Date (the modelled database clock) and performance (the engine's monotonic clock). */
const useFakeClocks = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"], now: 1_700_000_000_000 });
/** The application's outbox (realClock, autoSweep and wakeups on: exactly as in production). */
const appOutbox = (db: Db, mailer: ReturnType<typeof capture>["mailer"]) => createNoticeOutbox({ db, mailer, secret: SECRET, appOrigin: LOCAL_ORIGIN, clock: realClock });

describe("recovery keeps the wakeup of a RECENT job (Root D1-OUTBOX-RECOVERY-TRIGGER; deterministic fake clocks)", () => {
  it("startup: a job committed 1 s before the crash is too young for the 5 s startup sweep, which keeps ONE wakeup and sends it once it is due", async () => {
    useFakeClocks();
    const m = modelDb();
    const recent = m.add(1000);
    const cap = capture();
    const outbox = appOutbox(m.db, cap.mailer);
    scheduleStartupMailRecovery({ makeOutbox: () => outbox });
    await vi.advanceTimersByTimeAsync(STARTUP_RECOVERY_DELAY_MS);
    // The startup sweep ran (job 6 s old: not claimable), sent nothing, consumed the throttle...
    expect(m.calls.map((c) => c.kind)).toEqual(["reap", "expire", "claim", "due"]);
    expect(cap.sent).toEqual([]);
    expect(recent.status).toBe("pending");
    // ...and kept exactly one wakeup: due at 30 s of age, but not before the throttle opens (60 s).
    expect(pendingWakeupMsForTests(performance.now())).toBe(SWEEP_INTERVAL_MS);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(SWEEP_INTERVAL_MS - 1);
    expect(cap.sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(cap.sent.length).toBe(1);
    expect(recent.status).toBe("accepted");
    expect(m.sweeps()).toBe(2);
    // Nothing active any more: nothing is armed and nothing polls.
    expect(pendingWakeupMsForTests(performance.now())).toBeNull();
    const n = m.calls.length;
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(m.calls.length).toBe(n);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a committed auth transaction WITHOUT a notice: the response does not wait for the sweep; a recent job is sent once due; a throttled commit adds nothing; a rollback starts nothing", async () => {
    useFakeClocks();
    let openReap: (() => void) | null = null;
    const m = modelDb();
    const recent = m.add(1000);
    const cap = capture();
    const effects: Promise<void>[] = [];
    const hold = new Promise<void>((r) => (openReap = r));
    // The first sweep statement is held: the request must complete without it.
    let first = true;
    const db = {
      execute: async (q: SQL) => {
        if (first) {
          first = false;
          await hold;
        }
        return (m.db as unknown as { execute: (q: SQL) => Promise<unknown> }).execute(q);
      },
      transaction: async <T,>(fn: (tx: unknown) => Promise<T>) => fn(db),
    } as unknown as Db;
    const base = { db, mailer: cap.mailer, appOrigin: LOCAL_ORIGIN, secret: SECRET, secureCookies: false, testHooks: { afterCommitEffect: (p: Promise<void>) => void effects.push(p) } };
    expect(await runAuthTransaction(base, () => Promise.resolve("read-only request"))).toBe("read-only request");
    expect(effects.length).toBe(1);
    expect(m.calls).toEqual([]);
    openReap!();
    await Promise.all(effects);
    expect(m.calls.map((c) => c.kind)).toEqual(["reap", "expire", "claim", "due"]);
    expect(cap.sent).toEqual([]);
    expect(pendingWakeupMsForTests(performance.now())).toBe(SWEEP_INTERVAL_MS);
    // A second committed request 10 s later is throttled: no statement, still one timer.
    await vi.advanceTimersByTimeAsync(10_000);
    const n = m.calls.length;
    await runAuthTransaction(base, () => Promise.resolve(1));
    await Promise.all(effects);
    expect(m.calls.length).toBe(n);
    expect(vi.getTimerCount()).toBe(1);
    // A rolled-back request starts nothing at all.
    await expect(runAuthTransaction(base, () => Promise.reject(new Error("rollback")))).rejects.toThrow("rollback");
    expect(effects.length).toBe(2);
    await vi.advanceTimersByTimeAsync(SWEEP_INTERVAL_MS - 10_000);
    expect(cap.sent.length).toBe(1);
    expect(recent.status).toBe("accepted");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a durable retry not due for 5 minutes: the wakeup is armed for its not_before (not earlier, not dropped)", async () => {
    useFakeClocks();
    const m = modelDb();
    const later = m.add(2 * 60_000, { notBeforeInMs: 5 * 60_000 });
    const cap = capture();
    await appOutbox(m.db, cap.mailer).sweep();
    expect(pendingWakeupMsForTests(performance.now())).toBe(5 * 60_000);
    await vi.advanceTimersByTimeAsync(5 * 60_000 - 1);
    expect(cap.sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(later.status).toBe("accepted");
    expect(vi.getTimerCount()).toBe(0);
  });

  it(`capacity: a RECENT job refused for capacity is sent once a slot frees and it is due; while all ${MAX_IN_FLIGHT} slots are busy only ONE timer exists`, async () => {
    useFakeClocks();
    const gated = new Set<string>();
    const gates: (() => void)[] = [];
    const m = modelDb({ gate: (id) => (gated.has(id) ? new Promise<void>((r) => gates.push(r)) : null) });
    const busy = Array.from({ length: MAX_IN_FLIGHT }, () => m.add(0));
    busy.forEach((b) => gated.add(b.j.id));
    const cap = capture();
    const outbox = appOutbox(m.db, cap.mailer);
    const running = busy.map((b) => outbox.dispatch({ id: b.j.id }));
    await vi.advanceTimersByTimeAsync(0);
    expect(gates.length).toBe(MAX_IN_FLIGHT);
    const recent = m.add(0);
    expect(await outbox.dispatch({ id: recent.j.id })).toBe("capacity");
    expect(vi.getTimerCount()).toBe(1);
    // Saturated for 20 s: refused wakeups re-arm the same slot; no sweep statement can even start.
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(WAKE_CAPACITY_RETRY_MS);
      expect(vi.getTimerCount()).toBe(1);
    }
    expect(m.sweeps()).toBe(0);
    expect(cap.sent).toEqual([]);
    gates.forEach((g) => g());
    expect(await Promise.all(running)).toEqual(Array.from({ length: MAX_IN_FLIGHT }, () => "not_claimed"));
    expect(recent.status).toBe("pending");
    await vi.advanceTimersByTimeAsync(2 * SWEEP_INTERVAL_MS);
    expect(recent.status).toBe("accepted");
    expect(cap.sent.length).toBe(1);
    expect(m.sweeps()).toBeLessThanOrEqual(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it(`burst beyond the sweep limit (${SWEEP_LIMIT}): 7 stale jobs are all sent, ${SWEEP_LIMIT} per throttle interval, then nothing is armed`, async () => {
    useFakeClocks();
    const m = modelDb();
    const jobs = Array.from({ length: 7 }, () => m.add(5 * 60_000));
    const cap = capture();
    await appOutbox(m.db, cap.mailer).sweep();
    expect(cap.sent.length).toBe(3);
    expect(pendingWakeupMsForTests(performance.now())).toBe(SWEEP_INTERVAL_MS);
    await vi.advanceTimersByTimeAsync(SWEEP_INTERVAL_MS);
    expect(cap.sent.length).toBe(6);
    await vi.advanceTimersByTimeAsync(SWEEP_INTERVAL_MS);
    expect(cap.sent.length).toBe(7);
    expect(jobs.every((x) => x.status === "accepted")).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    const n = m.calls.length;
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(m.calls.length).toBe(n);
  });

  it(`a failing database: at most ${WAKE_MAX_FAILURES} retries after the failed sweep, then nothing is armed (no unbounded polling)`, async () => {
    useFakeClocks();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const m = modelDb({ fail: true });
    await appOutbox(m.db, capture().mailer).sweep();
    await vi.advanceTimersByTimeAsync(10 * SWEEP_INTERVAL_MS);
    expect(m.sweeps()).toBe(1 + WAKE_MAX_FAILURES);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("no pending or claimed job: an executed sweep arms nothing; autoSweep: false (explicit test driving) never arms", async () => {
    useFakeClocks();
    const m = modelDb();
    await appOutbox(m.db, capture().mailer).sweep();
    expect(m.calls.map((c) => c.kind)).toEqual(["reap", "expire", "claim", "due"]);
    expect(vi.getTimerCount()).toBe(0);
    resetOutboxProcessStateForTests();
    const r = modelDb();
    r.add(1000);
    await make(r.db, capture().mailer, realClock).sweep();
    expect(r.calls.map((c) => c.kind)).toEqual(["reap", "expire", "claim"]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("source inventory", () => {
  it("the mail engine reads only fresh database clocks (no statement_timestamp / now() in src/server/mail)", () => {
    for (const f of ["outbox.ts", "ledger.ts", "recovery.ts"]) {
      const text = readFileSync(path.join(ROOT, "src/server/mail", f), "utf8");
      const code = [...text.matchAll(/sql`([^`]*)`/g)].map((m) => m[1]).join("\n");
      expect([f, /statement_timestamp\(\)|\bnow\(\)/.test(code)]).toEqual([f, false]);
    }
  });

  it("no attempt reached a non-local host in this suite", () => {
    expect(externalAttempts()).toBe(0);
  });
});
