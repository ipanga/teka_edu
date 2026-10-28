/**
 * Phase 3D.1: ONE small table for transactional mail (Root Q1 option C). Reviewed SQL
 * invariants, guard triggers and grants: migration 0016 (hand-written part).
 *
 * - record_kind 'outbox': a TOKEN-FREE notice (password_changed, security_notice) staged in the
 *   SAME transaction as the security change that caused it, sent after COMMIT and retried from
 *   here by any process (claim + lease). It stores the pseudonymous adult id, the template
 *   version and two keyed one-way digests (recipient; whole rendered payload): never an
 *   address, subject, body, link, token or provider message.
 * - record_kind 'ledger': a metadata-only trace of a TOKEN-BEARING message (verification,
 *   reset, invitation) written best-effort after its in-memory dispatch ended: kind, outcome,
 *   attempts. No user id, digest, address, link or token, and never claimable or re-sent.
 * - The idempotency key is derived from the opaque id (generated column), so one logical
 *   message keeps one key for every attempt; Resend de-duplicates it for 24 hours only. Every
 *   attempt starts before created_at + 23 hours (guard trigger), i.e. strictly within 24 hours
 *   of the first attempt.
 */
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { MESSAGE_KINDS, OUTBOX_MESSAGE_KINDS, SECURITY_NOTICE_KINDS, TOKEN_MESSAGE_KINDS } from "../../mail/catalog";
import { DISPATCH_STATUSES, OUTBOX_RECORD_KINDS, OUTCOME_CODES } from "../../mail/codes";
import { MAIL_PROVIDERS } from "../../mail/config";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const inList = (col: string, values: readonly string[]) => sql.raw(`"${col}" in (${values.map((v) => `'${v}'`).join(", ")})`);

export const MAIL_MAX_ATTEMPTS = 3;

export const mailOutbox = pgTable(
  "mail_outbox",
  {
    /** Opaque logical dispatch id, always database-generated. */
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    idempotencyKey: text("idempotency_key")
      .notNull()
      .generatedAlwaysAs(sql`'teka-mail/v1/' || "id"::text`),
    recordKind: text("record_kind", { enum: OUTBOX_RECORD_KINDS }).notNull(),
    messageKind: text("message_kind", { enum: MESSAGE_KINDS }).notNull(),
    noticeKind: text("notice_kind", { enum: SECURITY_NOTICE_KINDS }),
    templateVersion: text("template_version").notNull(),
    /** Outbox only: pseudonymous adult id (no foreign key: a stale id is abandoned at send time). */
    userId: uuid("user_id"),
    /** Outbox only: HMAC-SHA256 (server key) of the recipient address, hex. */
    recipientDigest: text("recipient_digest"),
    /** Outbox only: HMAC-SHA256 (server key) of the whole rendered payload, hex. */
    payloadDigest: text("payload_digest"),
    status: text("status", { enum: DISPATCH_STATUSES }).notNull().default("pending"),
    /** Sticky: once an attempt may have been accepted, only a validated acceptance follows. */
    uncertain: boolean("uncertain").notNull().default(false),
    attempts: integer("attempts").notNull().default(0),
    provider: text("provider", { enum: MAIL_PROVIDERS }),
    notBefore: ts("not_before").notNull().defaultNow(),
    claimToken: uuid("claim_token"),
    leaseUntil: ts("lease_until"),
    createdAt: ts("created_at").notNull().defaultNow(),
    firstAttemptAt: ts("first_attempt_at"),
    lastAttemptAt: ts("last_attempt_at"),
    completedAt: ts("completed_at"),
    lastOutcome: text("last_outcome", { enum: OUTCOME_CODES }),
    /** Resend email id (UUID shape) of an accepted request; never an SMTP id. */
    providerMessageId: text("provider_message_id"),
  },
  (t) => [
    check("mail_outbox_record_kind_check", inList("record_kind", OUTBOX_RECORD_KINDS)),
    check("mail_outbox_message_kind_check", inList("message_kind", MESSAGE_KINDS)),
    check("mail_outbox_notice_kind_check", sql`${t.noticeKind} is null or ${inList("notice_kind", SECURITY_NOTICE_KINDS)}`),
    check("mail_outbox_notice_pairing", sql`(${t.messageKind} = 'security_notice') = (${t.noticeKind} is not null)`),
    check("mail_outbox_status_check", inList("status", DISPATCH_STATUSES)),
    check("mail_outbox_provider_check", sql`${t.provider} is null or ${inList("provider", MAIL_PROVIDERS)}`),
    check("mail_outbox_last_outcome_check", sql`${t.lastOutcome} is null or ${inList("last_outcome", OUTCOME_CODES)}`),
    check("mail_outbox_template_version_check", sql`${t.templateVersion} ~ '^teka-mail-v[1-9][0-9]{0,3}$'`),
    check("mail_outbox_attempts_check", sql`${t.attempts} between 0 and ${sql.raw(String(MAIL_MAX_ATTEMPTS))}`),
    // Outbox jobs: token-free kinds only, bound to an adult and both digests. Every nullable
    // column is tested with IS NOT NULL first: a NULL digest would make the regex UNKNOWN, which
    // a CHECK accepts (Root D1-OUTBOX-BINDING-NULL).
    check(
      "mail_outbox_outbox_shape",
      sql`${t.recordKind} <> 'outbox' or (${inList("message_kind", OUTBOX_MESSAGE_KINDS)} and ${t.userId} is not null
        and ${t.recipientDigest} is not null and ${t.recipientDigest} ~ '^[0-9a-f]{64}$'
        and ${t.payloadDigest} is not null and ${t.payloadDigest} ~ '^[0-9a-f]{64}$')`,
    ),
    // Ledger traces: token-bearing kinds only, terminal, with no adult, digest or lease.
    check(
      "mail_outbox_ledger_shape",
      sql`${t.recordKind} <> 'ledger' or (${inList("message_kind", TOKEN_MESSAGE_KINDS)} and ${t.userId} is null and ${t.recipientDigest} is null
        and ${t.payloadDigest} is null and ${t.status} not in ('pending', 'claimed', 'abandoned_changed') and ${t.provider} is not null)`,
    ),
    // A claimed job has BOTH lease fields; any other row has NEITHER (Root D1-OUTBOX-PARTIAL-LEASE).
    check(
      "mail_outbox_lease_pairing",
      sql`case when ${t.status} = 'claimed' then ${t.claimToken} is not null and ${t.leaseUntil} is not null else ${t.claimToken} is null and ${t.leaseUntil} is null end`,
    ),
    check("mail_outbox_completion_pairing", sql`(${t.status} in ('pending', 'claimed')) = (${t.completedAt} is null)`),
    check("mail_outbox_first_attempt_pairing", sql`(${t.attempts} > 0) = (${t.firstAttemptAt} is not null)`),
    check("mail_outbox_certainty", sql`${t.status} not in ('rejected', 'abandoned_not_accepted') or not ${t.uncertain}`),
    check("mail_outbox_unknown_is_uncertain", sql`${t.status} <> 'abandoned_unknown' or ${t.uncertain}`),
    check("mail_outbox_accepted_attempted", sql`${t.status} not in ('accepted', 'rejected') or ${t.attempts} > 0`),
    check(
      "mail_outbox_provider_message_id_check",
      sql`${t.providerMessageId} is null or (${t.status} = 'accepted' and ${t.provider} is not null and ${t.provider} = 'resend' and ${t.providerMessageId} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')`,
    ),
    index("mail_outbox_due_idx").on(t.notBefore).where(sql`${t.recordKind} = 'outbox' and ${t.status} = 'pending'`),
    index("mail_outbox_lease_idx").on(t.leaseUntil).where(sql`${t.status} = 'claimed'`),
    index("mail_outbox_created_idx").on(t.createdAt),
  ],
);
