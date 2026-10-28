/**
 * Phase 3D.1 best-effort metadata ledger of TOKEN-BEARING messages (verification, reset,
 * invitation): one 'ledger' row of mail_outbox per logical message, written AFTER its in-memory
 * dispatch ended (migration 0016). Kind, final status, uncertainty, attempts, provider and the
 * outcome code only: no adult id, address, digest, link, token, subject or body.
 *
 * Best effort, never awaited by the caller: a failed or slow write never changes a mail outcome
 * or an HTTP answer and logs nothing but a fixed line. A crash between the send and this write
 * leaves NO trace (the documented crash gap of token-bearing mail, R73): the ledger is an
 * operational trail, not a guarantee. Pending writes are bounded (MAX_PENDING) and can be
 * awaited by tests through settle().
 */
import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import type { TokenMessageKind } from "./catalog";
import { MAIL_TEMPLATE_VERSION } from "./catalog";
import type { DispatchReport } from "./delivery";

export type MailLedger = { trace(kind: TokenMessageKind, report: DispatchReport): void; settle(): Promise<void> };

const MAX_PENDING = 64;

export function createMailLedger(db: Pick<Db, "execute">): MailLedger {
  const pending = new Set<Promise<void>>();
  return {
    trace(kind, report) {
      // Bounded: under a burst the trace is skipped rather than queued without limit.
      if (pending.size >= MAX_PENDING) return;
      const p = db
        .execute(sql`
          insert into mail_outbox (record_kind, message_kind, template_version, status, uncertain, attempts, provider, last_outcome, provider_message_id)
          values ('ledger', ${kind}, ${MAIL_TEMPLATE_VERSION}, ${report.status}, ${report.uncertain}, ${report.attempts}, ${report.provider}, ${report.code}, ${report.providerMessageId ?? null})`)
        .then(
          () => undefined,
          () => console.error("[mail] ledger trace not recorded"),
        )
        .finally(() => pending.delete(p));
      pending.add(p);
    },
    async settle() {
      await Promise.all([...pending]);
    },
  };
}
