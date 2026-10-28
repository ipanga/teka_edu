/**
 * Next.js server start hook. Phase 3D.1: schedules the single, bounded outbox recovery sweep of
 * this server process (src/server/mail/recovery.ts). Node.js runtime only; never during
 * `next build`; it never throws and never delays the start.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.NEXT_PHASE === "phase-production-build") return;
    const { scheduleStartupMailRecovery } = await import("./server/mail/recovery");
    scheduleStartupMailRecovery();
  }
}
