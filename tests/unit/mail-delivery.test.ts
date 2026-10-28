/**
 * Phase 3D.1 delivery policy and transports (no provider, no external network: the guard in
 * tests/support/network-guard.ts refuses it; the SMTP servers here are tiny fakes on
 * 127.0.0.1):
 * - the decision: sticky uncertainty, at most 3 attempts, SMTP never retried after an
 *   uncertain attempt, Retry-After honoured only inside the budget (malformed/huge ignored or
 *   stopping), 8 s awaited / 15 s background budgets;
 * - real cancellation: the transport's signal fires at the deadline and its I/O stops;
 * - the Mailer composition: same five methods, frozen payload and key reused, failures thrown
 *   as mail_delivery_failed, logs without address, link, subject or vendor text.
 */
import net from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMailer, createMailerFromRuntime, frozenAttemptOf } from "@/server/auth/mailer";
import { attemptOnce, AWAITED_BUDGET_MS, BACKGROUND_BUDGET_MS, deliver, freezeMail, type Clock, type FrozenMail, type MailTransport } from "@/server/mail/delivery";
import type { MailLedger } from "@/server/mail/ledger";
import { backoffMs, decide, MAX_ATTEMPTS, parseRetryAfter, type AttemptResult } from "@/server/mail/outcome";
import { createMailpitTransport } from "@/server/mail/transports/mailpit";
import { externalAttempts } from "../support/network-guard";
import { fictionalAddress, fictionalLink, LOCAL_FROM, LOCAL_ORIGIN } from "../support/mail-fixtures";

/** A fake clock: time moves only when the policy sleeps (or a fake transport says so). */
function fakeClock(): Clock & { slept: number[]; t: number } {
  const c = {
    t: 1_000_000,
    slept: [] as number[],
    now: () => c.t,
    sleep: (ms: number) => {
      c.slept.push(ms);
      c.t += ms;
      return Promise.resolve();
    },
    random: () => 0.5,
  };
  return c;
}

/** A transport scripted attempt by attempt; records the exact frozen objects it received. */
function scripted(results: AttemptResult[], opts: { idempotent: boolean; provider?: "resend" | "mailpit"; costMs?: number; clock?: { t: number } }): MailTransport & { seen: FrozenMail[] } {
  const seen: FrozenMail[] = [];
  return {
    provider: opts.provider ?? (opts.idempotent ? "resend" : "mailpit"),
    idempotent: opts.idempotent,
    seen,
    send(mail) {
      seen.push(mail);
      if (opts.clock && opts.costMs) opts.clock.t += opts.costMs;
      return Promise.resolve(results[Math.min(seen.length - 1, results.length - 1)]!);
    },
  };
}

const frozen = () => freezeMail({ kind: "verification", to: fictionalAddress(), url: fictionalLink(LOCAL_ORIGIN, "verification") }, { origin: LOCAL_ORIGIN, mode: "local" }, LOCAL_FROM);
const R = {
  accepted: { class: "accepted", code: "accepted" } as AttemptResult,
  rejected: { class: "rejected", code: "validation" } as AttemptResult,
  rate: (retryAfterMs?: number) => ({ class: "refused_retryable", code: "rate_limited", ...(retryAfterMs !== undefined ? { retryAfterMs } : {}) }) as AttemptResult,
  timeout: { class: "uncertain", code: "timeout" } as AttemptResult,
  server: { class: "uncertain", code: "server_error" } as AttemptResult,
  conflict: { class: "conflict", code: "idempotency_conflict" } as AttemptResult,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("decision", () => {
  const base = { attempts: 1, backoffMs: 500, canRetry: () => true };
  it("acceptance is final; uncertainty is sticky; rejection after an uncertain attempt is unknown, never 'rejected'", () => {
    expect(decide({ ...base, uncertain: false, idempotent: true, result: R.accepted })).toEqual({ kind: "final", status: "accepted", uncertain: false });
    expect(decide({ ...base, uncertain: true, idempotent: true, result: R.accepted })).toEqual({ kind: "final", status: "accepted", uncertain: true });
    expect(decide({ ...base, uncertain: false, idempotent: true, result: R.rejected })).toEqual({ kind: "final", status: "rejected", uncertain: false });
    expect(decide({ ...base, uncertain: true, idempotent: true, result: R.rejected })).toEqual({ kind: "final", status: "abandoned_unknown", uncertain: true });
    expect(decide({ ...base, uncertain: false, idempotent: true, result: R.conflict })).toEqual({ kind: "final", status: "abandoned_unknown", uncertain: true });
  });

  it("an uncertain attempt is retried only by an idempotent transport, below the cap and inside the budget", () => {
    expect(decide({ ...base, uncertain: false, idempotent: true, result: R.timeout })).toEqual({ kind: "retry", uncertain: true, delayMs: 500 });
    expect(decide({ ...base, uncertain: false, idempotent: false, result: R.timeout })).toEqual({ kind: "final", status: "abandoned_unknown", uncertain: true });
    expect(decide({ ...base, attempts: MAX_ATTEMPTS, uncertain: false, idempotent: true, result: R.timeout })).toEqual({ kind: "final", status: "abandoned_unknown", uncertain: true });
    expect(decide({ ...base, canRetry: () => false, uncertain: false, idempotent: true, result: R.timeout })).toEqual({ kind: "final", status: "abandoned_unknown", uncertain: true });
  });

  it("a definite temporary refusal may be retried (SMTP included); exhausting it is 'not accepted' unless uncertain before", () => {
    expect(decide({ ...base, uncertain: false, idempotent: false, result: R.rate(2000) })).toEqual({ kind: "retry", uncertain: false, delayMs: 2000 });
    expect(decide({ ...base, attempts: 3, uncertain: false, idempotent: false, result: R.rate() })).toEqual({ kind: "final", status: "abandoned_not_accepted", uncertain: false });
    expect(decide({ ...base, attempts: 3, uncertain: true, idempotent: true, result: R.rate() })).toEqual({ kind: "final", status: "abandoned_unknown", uncertain: true });
  });

  it("backoff is bounded and jittered (0.5 s then 2 s scale); Retry-After parsing never trusts malformed or huge values", () => {
    for (const r of [0, 0.25, 0.999, 1]) {
      expect(backoffMs(1, () => r)).toBeGreaterThanOrEqual(250);
      expect(backoffMs(1, () => r)).toBeLessThanOrEqual(500);
      expect(backoffMs(2, () => r)).toBeGreaterThanOrEqual(1000);
      expect(backoffMs(2, () => r)).toBeLessThanOrEqual(2000);
    }
    expect(backoffMs(1, () => Number.NaN)).toBe(375);
    const now = Date.parse("2026-10-28T10:00:00Z");
    expect(parseRetryAfter("2", now)).toBe(2000);
    expect(parseRetryAfter(" 0 ", now)).toBe(0);
    expect(parseRetryAfter("999999999", now)).toBe(86_400_000);
    expect(parseRetryAfter("Wed, 28 Oct 2026 10:00:05 GMT", now)).toBe(5000);
    expect(parseRetryAfter("Wed, 28 Oct 2026 09:00:00 GMT", now)).toBe(0);
    const bad: unknown[] = ["-1", "1.5", "1e3", "abc", "", "   ", "2, 3", "Infinity", "Wed, 99 Foo 2026 10:00:05 GMT", "x".repeat(100), 5, null, undefined, {}, ["2"]];
    bad.forEach((v, i) => expect([i, parseRetryAfter(v, now)]).toEqual([i, undefined]));
  });

  it("a HUGE valid delta-seconds is capped at one day, never dropped: it stops / defers, it never falls back to an earlier backoff (Root review)", () => {
    const now = Date.parse("2026-10-28T10:00:00Z");
    const DAY = 86_400_000;
    // Formerly ten or more digits were "ignored" -> the caller's 0.5 s backoff: a retry far EARLIER than asked.
    for (const v of ["86401", "999999999", "1000000000", "9999999999", "18446744073709551616", "1".repeat(64), "9".repeat(5000)]) expect([v.length, parseRetryAfter(v, now)]).toEqual([v.length, DAY]);
    expect(parseRetryAfter("0005", now)).toBe(5000);
    expect(parseRetryAfter(`${"0".repeat(80)}7`, now)).toBe(7000);
    expect(parseRetryAfter("86400", now)).toBe(DAY);
    expect(parseRetryAfter("Fri, 31 Dec 9999 23:59:59 GMT", now)).toBe(DAY);
    // Through the decision: a huge Retry-After never becomes a retry, in memory or durable.
    const huge = { class: "refused_retryable", code: "rate_limited", retryAfterMs: parseRetryAfter("9999999999", now) } as AttemptResult;
    expect(decide({ uncertain: false, attempts: 1, idempotent: true, result: huge, backoffMs: 500, canRetry: (d) => d <= 10 * 60_000 })).toEqual({ kind: "final", status: "abandoned_not_accepted", uncertain: false });
  });

  it("deliver with a huge Retry-After stops at once (no sleep, no second attempt)", async () => {
    const c = fakeClock();
    const t = scripted([R.rate(86_400_000), R.accepted], { idempotent: true });
    expect(await deliver(t, frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock: c })).toMatchObject({ status: "abandoned_not_accepted", attempts: 1 });
    expect(c.slept).toEqual([]);
    expect(t.seen.length).toBe(1);
  });
});

describe("bounded delivery (in memory)", () => {
  it("reuses the very same frozen payload and key on every attempt (timeout -> 500 -> accepted)", async () => {
    const clock = fakeClock();
    const t = scripted([R.timeout, R.server, R.accepted], { idempotent: true });
    const mail = frozen();
    const r = await deliver(t, mail, { budgetMs: BACKGROUND_BUDGET_MS, clock });
    expect(r).toMatchObject({ status: "accepted", uncertain: true, attempts: 3 });
    expect(t.seen.length).toBe(3);
    expect(t.seen.every((m) => m === mail)).toBe(true);
    expect(mail.idempotencyKey).toBe(`teka-mail/v1/${mail.dispatchId}`);
    expect(mail.idempotencyKey.length).toBeLessThanOrEqual(256);
    expect(Object.isFrozen(mail)).toBe(true);
  });

  it("stops at 3 attempts; an uncertain message stays unknown even when later attempts are definite refusals", async () => {
    const clock = fakeClock();
    const t = scripted([R.timeout, R.rate(), R.rate()], { idempotent: true });
    expect(await deliver(t, frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock })).toMatchObject({ status: "abandoned_unknown", uncertain: true, attempts: 3 });
  });

  it("never retries a non-idempotent (SMTP) transport after an uncertain attempt", async () => {
    const t = scripted([R.timeout, R.accepted], { idempotent: false });
    expect(await deliver(t, frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock() })).toMatchObject({ status: "abandoned_unknown", attempts: 1 });
    expect(t.seen.length).toBe(1);
  });

  it("a permanent refusal or an idempotency conflict is never retried", async () => {
    for (const res of [R.rejected, R.conflict]) {
      const t = scripted([res, R.accepted], { idempotent: true });
      await deliver(t, frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock() });
      expect(t.seen.length).toBe(1);
    }
  });

  it("honours a Retry-After that fits the budget, stops on one that does not (no long wait), and on a 8 s awaited budget", async () => {
    const c1 = fakeClock();
    const t1 = scripted([R.rate(2000), R.accepted], { idempotent: true });
    expect(await deliver(t1, frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock: c1 })).toMatchObject({ status: "accepted", attempts: 2 });
    expect(c1.slept).toEqual([2000]);
    const c2 = fakeClock();
    const t2 = scripted([R.rate(60_000), R.accepted], { idempotent: true });
    expect(await deliver(t2, frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock: c2 })).toMatchObject({ status: "abandoned_not_accepted", attempts: 1 });
    expect(c2.slept).toEqual([]);
    // Each attempt "costs" 3 s: an 8 s budget allows only two attempts, never more time.
    const c3 = fakeClock();
    const start = c3.t;
    const t3 = scripted([R.server, R.server, R.server], { idempotent: true, costMs: 3000, clock: c3 });
    const r3 = await deliver(t3, frozen(), { budgetMs: AWAITED_BUDGET_MS, clock: c3 });
    expect(r3.status).toBe("abandoned_unknown");
    expect(t3.seen.length).toBe(2);
    expect(c3.t - start).toBeLessThanOrEqual(AWAITED_BUDGET_MS);
  });

  it("aborts the REAL in-flight request at the per-attempt deadline (the transport sees its signal fire)", async () => {
    const signals: AbortSignal[] = [];
    const t: MailTransport = {
      provider: "resend",
      idempotent: true,
      send: (_m, { signal }) =>
        new Promise((resolve) => {
          signals.push(signal);
          signal.addEventListener("abort", () => resolve({ class: "uncertain", code: "timeout" }), { once: true });
        }),
    };
    const clock = fakeClock();
    const startedAt = Date.now();
    const r = await deliver(t, frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock, perAttemptMs: 40 });
    expect(r).toMatchObject({ status: "abandoned_unknown", attempts: 3 });
    expect(signals.length).toBe(3);
    expect(signals.every((s) => s.aborted)).toBe(true);
    expect(Date.now() - startedAt).toBeLessThan(5000);
  });

  it("an attempt with no time left never starts the transport (no stretched deadline)", async () => {
    const t = scripted([R.accepted], { idempotent: true });
    for (const ms of [0, 0.5, -1, Number.NaN, Number.NEGATIVE_INFINITY]) expect([ms, await attemptOnce(t, frozen(), ms)]).toEqual([ms, { class: "refused_retryable", code: "budget_exhausted" }]);
    expect(t.seen.length).toBe(0);
  });
});

describe("Mailer composition", () => {
  const ledger = (): MailLedger & { traces: unknown[] } => {
    const traces: unknown[] = [];
    return { traces, trace: (kind, report) => void traces.push([kind, report.status]), settle: () => Promise.resolve() };
  };

  it("keeps exactly the five public methods; the frozen-attempt capability is hidden", () => {
    const m = createMailerFromRuntime({ transport: scripted([R.accepted], { idempotent: true }), from: LOCAL_FROM, render: { origin: LOCAL_ORIGIN, mode: "local" } });
    expect(Object.keys(m).sort()).toEqual(["sendInvitation", "sendPasswordChanged", "sendPasswordReset", "sendSecurityNotice", "sendVerification"]);
    expect(JSON.stringify(m)).toBe("{}");
    expect(frozenAttemptOf(m)?.transport).toEqual({ provider: "resend", idempotent: true });
    expect(frozenAttemptOf({ ...m })).toBeUndefined();
  });

  it("resolves on acceptance, throws mail_delivery_failed otherwise, traces token mails only, logs no address/link/vendor text", async () => {
    const errors: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void errors.push(a.map(String).join(" ")));
    const l = ledger();
    const to = fictionalAddress();
    const url = fictionalLink(LOCAL_ORIGIN, "invitation");
    const ok = createMailerFromRuntime({ transport: scripted([R.accepted], { idempotent: true }), from: LOCAL_FROM, render: { origin: LOCAL_ORIGIN, mode: "local" }, ledger: l, clock: fakeClock() });
    await ok.sendInvitation(to, url);
    await ok.sendSecurityNotice(to, "sessions_revoked");
    const bad = createMailerFromRuntime({ transport: scripted([R.rejected], { idempotent: true }), from: LOCAL_FROM, render: { origin: LOCAL_ORIGIN, mode: "local" }, ledger: l, clock: fakeClock() });
    await expect(bad.sendVerification(to, fictionalLink(LOCAL_ORIGIN, "verification"))).rejects.toThrow("mail_delivery_failed");
    await expect(bad.sendPasswordChanged(to)).rejects.toThrow("mail_delivery_failed");
    expect(l.traces).toEqual([
      ["invitation", "accepted"],
      ["verification", "rejected"],
    ]);
    expect(errors.length).toBe(2);
    expect(errors.some((e) => e.includes(to) || e.includes(url) || e.includes("Confirmez") || e.includes("http"))).toBe(false);
  });

  it("refuses a link outside the origin before any attempt", async () => {
    const t = scripted([R.accepted], { idempotent: true });
    const m = createMailerFromRuntime({ transport: t, from: LOCAL_FROM, render: { origin: LOCAL_ORIGIN, mode: "local" } });
    await expect(m.sendPasswordReset(fictionalAddress(), "https://evil.example/reset")).rejects.toThrow();
    expect(t.seen.length).toBe(0);
  });

  it("the awaited invitation never exceeds 8 s; background mails have 15 s", async () => {
    const c = fakeClock();
    const t = scripted([R.server], { idempotent: true, costMs: 3000, clock: c });
    const m = createMailerFromRuntime({ transport: t, from: LOCAL_FROM, render: { origin: LOCAL_ORIGIN, mode: "local" }, clock: c });
    const s = c.t;
    await expect(m.sendInvitation(fictionalAddress(), fictionalLink(LOCAL_ORIGIN, "invitation"))).rejects.toThrow();
    expect(c.t - s).toBeLessThanOrEqual(AWAITED_BUDGET_MS);
    expect(t.seen.length).toBe(2);
    const s2 = c.t;
    t.seen.length = 0;
    await expect(m.sendSecurityNotice(fictionalAddress(), "mfa_enrolled")).rejects.toThrow();
    expect(t.seen.length).toBe(3);
    expect(c.t - s2).toBeLessThanOrEqual(BACKGROUND_BUDGET_MS);
  });

  it("createMailer still refuses a non-local SMTP host (no external relay)", () => {
    expect(() => createMailer({ host: "smtp.example.org", port: 25, from: LOCAL_FROM, appOrigin: LOCAL_ORIGIN })).toThrow();
  });
});

/** A minimal fake SMTP server on 127.0.0.1 with a scripted reaction. */
async function fakeSmtp(mode: "accept" | "silent" | "drop_after_data" | "rcpt_450" | "rcpt_550"): Promise<{ port: number; dataCount: () => number; closedSockets: () => number; close: () => Promise<void> }> {
  let data = 0;
  let closed = 0;
  const sockets = new Set<net.Socket>();
  const server = net.createServer((s) => {
    sockets.add(s);
    s.on("close", () => {
      closed += 1;
      sockets.delete(s);
    });
    s.on("error", () => undefined);
    if (mode === "silent") return; // never greets: the client must give up at its deadline
    s.write("220 fake ESMTP\r\n");
    let inData = false;
    let buf = "";
    s.on("data", (chunk: Buffer) => {
      buf += chunk.toString("utf8");
      for (;;) {
        if (inData) {
          const end = buf.indexOf("\r\n.\r\n");
          if (end < 0) return;
          buf = buf.slice(end + 5);
          inData = false;
          data += 1;
          if (mode === "drop_after_data") {
            s.destroy();
            return;
          }
          s.write("250 OK queued\r\n");
          continue;
        }
        const nl = buf.indexOf("\r\n");
        if (nl < 0) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO" || cmd === "HELO") s.write("250 fake\r\n");
        else if (cmd === "MAIL") s.write("250 OK\r\n");
        else if (cmd === "RCPT") s.write(mode === "rcpt_450" ? "450 try later\r\n" : mode === "rcpt_550" ? "550 no such user\r\n" : "250 OK\r\n");
        else if (cmd === "DATA") {
          s.write("354 go\r\n");
          inData = true;
        } else if (cmd === "QUIT") {
          s.write("221 bye\r\n");
          s.end();
        } else s.write("250 OK\r\n");
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as net.AddressInfo).port;
  return {
    port,
    dataCount: () => data,
    closedSockets: () => closed,
    close: () =>
      new Promise((r) => {
        for (const s of sockets) s.destroy();
        server.close(() => r());
      }),
  };
}

describe("Mailpit (SMTP) transport against local fake servers", () => {
  it("250 -> accepted, exactly one message", async () => {
    const srv = await fakeSmtp("accept");
    try {
      const t = createMailpitTransport({ host: "127.0.0.1", port: srv.port });
      expect(await deliver(t, frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock() })).toMatchObject({ status: "accepted", attempts: 1, provider: "mailpit" });
      expect(srv.dataCount()).toBe(1);
    } finally {
      await srv.close();
    }
  });

  it("a server that never greets: the attempt deadline destroys the socket (real cancellation) -> uncertain, NOT retried", async () => {
    const srv = await fakeSmtp("silent");
    try {
      const t = createMailpitTransport({ host: "127.0.0.1", port: srv.port });
      const started = Date.now();
      const r = await deliver(t, frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock(), perAttemptMs: 300 });
      expect(r).toMatchObject({ status: "abandoned_unknown", attempts: 1, code: "timeout" });
      expect(Date.now() - started).toBeLessThan(4000);
      await vi.waitFor(() => expect(srv.closedSockets()).toBe(1), { timeout: 3000 });
    } finally {
      await srv.close();
    }
  });

  it("the connection drops after the DATA was sent: uncertain, never re-sent (SMTP has no idempotency)", async () => {
    const srv = await fakeSmtp("drop_after_data");
    try {
      const t = createMailpitTransport({ host: "127.0.0.1", port: srv.port });
      expect(await deliver(t, frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock() })).toMatchObject({ status: "abandoned_unknown", attempts: 1 });
      expect(srv.dataCount()).toBe(1);
    } finally {
      await srv.close();
    }
  });

  it("a 4xx reply is a definite temporary refusal (retried, nothing accepted); a 5xx reply is a rejection (not retried)", async () => {
    const s450 = await fakeSmtp("rcpt_450");
    const s550 = await fakeSmtp("rcpt_550");
    try {
      const r450 = await deliver(createMailpitTransport({ host: "127.0.0.1", port: s450.port }), frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock() });
      expect(r450).toMatchObject({ status: "abandoned_not_accepted", uncertain: false, attempts: 3, code: "smtp_refused" });
      expect(s450.dataCount()).toBe(0);
      const r550 = await deliver(createMailpitTransport({ host: "127.0.0.1", port: s550.port }), frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock() });
      expect(r550).toMatchObject({ status: "rejected", attempts: 1, code: "smtp_rejected" });
    } finally {
      await s450.close();
      await s550.close();
    }
  });

  it("nothing listening: connect_failed (definitely unsent), retried within the cap", async () => {
    const srv = await fakeSmtp("accept");
    const port = srv.port;
    await srv.close();
    const r = await deliver(createMailpitTransport({ host: "127.0.0.1", port }), frozen(), { budgetMs: BACKGROUND_BUDGET_MS, clock: fakeClock() });
    expect(r).toMatchObject({ status: "abandoned_not_accepted", uncertain: false, attempts: 3, code: "connect_failed" });
  });

  it("no attempt reached a non-local host in this suite", () => {
    expect(externalAttempts()).toBe(0);
  });
});
