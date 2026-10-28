/**
 * Phase 3D.1 outbox recovery at SERVER START (Root D1-OUTBOX-RECOVERY-TRIGGER). A notice whose
 * job committed just before a crash, or that stayed pending because the concurrency cap was
 * reached, must not wait for some later notice-producing action. Recovery therefore runs:
 * - once, shortly after the server process starts (this module, from src/instrumentation.ts);
 * - after EVERY committed auth transaction, with or without a notice (auth/transaction.ts);
 * - after every dispatch (mail/outbox.ts).
 * Each run is the outbox's bounded, throttled sweep (at most once a minute per process, at most
 * 3 jobs, one concurrency slot). A job too young for this first sweep (it only takes jobs older
 * than 30 s, and the sweep starts 5 s after the start) is not lost: the sweep reads when the
 * earliest active job becomes due and arms the outbox's single wakeup slot for it (outbox.ts).
 * There is no polling loop, queue or broker: one unref'd start timer, plus that one slot, armed
 * only while the database holds pending or claimed jobs.
 */
import type { NoticeOutbox, SweepResult } from "./outbox";

/** Delay between the server start and its single recovery sweep. */
export const STARTUP_RECOVERY_DELAY_MS = 5000;

/** Runs ONE bounded recovery sweep (the outbox throttle and cap apply); never throws. */
export async function startupMailRecovery(makeOutbox: () => NoticeOutbox | Promise<NoticeOutbox>): Promise<SweepResult | null> {
  try {
    return await (await makeOutbox()).sweep();
  } catch {
    console.error("[mail] startup recovery failed");
    return null;
  }
}

/** The web server's outbox (local runtime configuration only: getEnv refuses anything else). */
async function webOutbox(): Promise<NoticeOutbox> {
  const [{ getAuthBase }, { createNoticeOutbox }] = await Promise.all([import("../auth/instance"), import("./outbox")]);
  const base = getAuthBase();
  return createNoticeOutbox({ db: base.db, mailer: base.mailer, secret: base.secret, appOrigin: base.appOrigin });
}

/**
 * Schedules exactly one recovery sweep after `delayMs` (unref'd: never keeps a process alive).
 * Returns the timer so a caller (or a test) can cancel it.
 */
export function scheduleStartupMailRecovery(opts: { delayMs?: number; makeOutbox?: () => NoticeOutbox | Promise<NoticeOutbox> } = {}): ReturnType<typeof setTimeout> {
  const timer = setTimeout(() => {
    void startupMailRecovery(opts.makeOutbox ?? webOutbox);
  }, opts.delayMs ?? STARTUP_RECOVERY_DELAY_MS);
  timer.unref();
  return timer;
}
