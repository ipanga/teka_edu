/**
 * Append-only audit events: pseudonymous ids, action, outcome and short reasons only.
 * Never e-mail addresses, names, passwords, tokens, cookies or request bodies.
 */
import type { Db, Tx } from "../db/client";
import { auditEvent } from "../db/schema";

export type AuditInput = {
  actorType: "adult" | "operator" | "system";
  actorUserId?: string | null;
  actorLabel?: string | null;
  action: string;
  outcome: "success" | "denied" | "failure";
  targetType?: string | null;
  targetId?: string | null;
  reason?: string | null;
  requestId?: string | null;
  metadata?: Record<string, string | number | boolean | null> | null;
};

export async function recordAudit(db: Db | Tx, e: AuditInput): Promise<void> {
  await db.insert(auditEvent).values({
    actorType: e.actorType,
    actorUserId: e.actorUserId ?? null,
    actorLabel: e.actorLabel ?? null,
    action: e.action,
    outcome: e.outcome,
    targetType: e.targetType ?? null,
    targetId: e.targetId ?? null,
    reason: e.reason ?? null,
    requestId: e.requestId ?? null,
    metadata: e.metadata ?? null,
  });
}
