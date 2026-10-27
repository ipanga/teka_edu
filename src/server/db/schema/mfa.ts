/**
 * Phase 3B.3 account security and staff MFA tables (note BETTER_AUTH_2FA_REVIEW.md §§3-7).
 * Teka-owned: the library never reads or writes them. Row invariants, database-set
 * timestamps, single consumption and the security-epoch triggers are in the reviewed
 * migration 0008; privileges are least-privilege column grants there.
 *
 * Every pending proof (challenge, session permit, step-up, operator authorisation) carries
 * the adult's monotonic security_epoch at creation and is valid only while it is equal
 * (note §5.4.4): a flip-back (reactivation, regrant) never revives an old proof.
 */
import { sql } from "drizzle-orm";
import { bigint, check, index, integer, pgTable, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { authUser, authSession } from "./auth";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** One row per adult: credential_version (password writes) and security_epoch (every security event). */
export const authSecurityState = pgTable(
  "auth_security_state",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => authUser.id, { onDelete: "cascade" }),
    credentialVersion: bigint("credential_version", { mode: "number" }).notNull().default(1),
    securityEpoch: bigint("security_epoch", { mode: "number" }).notNull().default(1),
    changedAt: ts("changed_at").notNull().defaultNow(),
  },
  (t) => [
    check("auth_security_state_credential_version_check", sql`${t.credentialVersion} >= 1`),
    check("auth_security_state_security_epoch_check", sql`${t.securityEpoch} >= 1`),
  ],
);

/** Account-global TOTP replay counter and failure budget (all MFA paths). */
export const authMfaState = pgTable(
  "auth_mfa_state",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => authUser.id, { onDelete: "cascade" }),
    lastTotpCounter: bigint("last_totp_counter", { mode: "number" }),
    failedCount: integer("failed_count").notNull().default(0),
    lockedUntil: ts("locked_until"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [check("auth_mfa_state_failed_count_check", sql`${t.failedCount} >= 0`)],
);

export const MFA_CHALLENGE_PURPOSES = ["sign_in", "enrollment", "recovery", "replacement"] as const;
export type MfaChallengePurpose = (typeof MFA_CHALLENGE_PURPOSES)[number];

/** Project-owner-verified operator authorisation to replace a lost staff factor (§6.1). */
export const authMfaOperatorAuthorization = pgTable(
  "auth_mfa_operator_authorization",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    securityEpoch: bigint("security_epoch", { mode: "number" }).notNull(),
    operatorLabel: text("operator_label").notNull(),
    reason: text("reason").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    consumedAt: ts("consumed_at"),
  },
  (t) => [
    check("auth_mfa_operator_authorization_kind_check", sql`${t.kind} = 'factor_replacement'`),
    check("auth_mfa_operator_authorization_ttl_check", sql`${t.expiresAt} > ${t.createdAt} and ${t.expiresAt} <= ${t.createdAt} + interval '24 hours'`),
    check("auth_mfa_operator_authorization_label_check", sql`char_length(btrim(${t.operatorLabel})) between 1 and 120`),
    check("auth_mfa_operator_authorization_reason_check", sql`char_length(btrim(${t.reason})) between 1 and 300`),
    index("auth_mfa_operator_authorization_user_idx").on(t.userId),
  ],
);

/**
 * Limited, purpose-bound MFA challenge (§3). The token is a 32-byte random value held only
 * in the teka3b.mfa cookie; the database stores its SHA-256. It is NOT a session.
 */
export const authMfaChallenge = pgTable(
  "auth_mfa_challenge",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    purpose: text("purpose", { enum: MFA_CHALLENGE_PURPOSES }).notNull(),
    tokenHash: text("token_hash").notNull().unique("auth_mfa_challenge_token_hash_key"),
    securityEpoch: bigint("security_epoch", { mode: "number" }).notNull(),
    operatorAuthorizationId: uuid("operator_authorization_id").references(() => authMfaOperatorAuthorization.id, { onDelete: "cascade" }),
    attempts: smallint("attempts").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    consumedAt: ts("consumed_at"),
  },
  (t) => [
    check("auth_mfa_challenge_purpose_check", sql`${t.purpose} in ('sign_in', 'enrollment', 'recovery', 'replacement')`),
    check("auth_mfa_challenge_token_hash_check", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check("auth_mfa_challenge_attempts_check", sql`${t.attempts} between 0 and 5`),
    check("auth_mfa_challenge_ttl_check", sql`${t.expiresAt} > ${t.createdAt} and ${t.expiresAt} <= ${t.createdAt} + interval '15 minutes'`),
    check(
      "auth_mfa_challenge_authorization_check",
      sql`(${t.purpose} = 'replacement') or ${t.operatorAuthorizationId} is null`,
    ),
    index("auth_mfa_challenge_user_idx").on(t.userId),
  ],
);

/** Pending (unverified) TOTP material of an enrolment or replacement challenge. */
export const authMfaPendingFactor = pgTable(
  "auth_mfa_pending_factor",
  {
    challengeId: uuid("challenge_id")
      .primaryKey()
      .references(() => authMfaChallenge.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    secretCiphertext: text("secret_ciphertext").notNull(),
    lastTotpCounter: bigint("last_totp_counter", { mode: "number" }),
    starts: smallint("starts").notNull().default(1),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [check("auth_mfa_pending_factor_starts_check", sql`${t.starts} between 1 and 3`)],
);

/**
 * Single-use session permit, created and consumed in ONE request transaction (§4, §5.4.4).
 * source_session_id has NO foreign key on purpose (R2): the native change-password deletes
 * every session of the adult (including the one being rotated) BEFORE the session hook
 * consumes the rotation permit; a cascading key would delete the permit with it.
 */
export const authSessionPermit = pgTable(
  "auth_session_permit",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    purpose: text("purpose", { enum: ["mfa_sign_in", "password_change_rotation"] }).notNull(),
    sourceChallengeId: uuid("source_challenge_id")
      .references(() => authMfaChallenge.id, { onDelete: "cascade" })
      .unique("auth_session_permit_source_challenge_key"),
    sourceSessionId: uuid("source_session_id").unique("auth_session_permit_source_session_key"),
    assurance: text("assurance", { enum: ["password", "password_totp"] }).notNull(),
    lifetime: text("lifetime", { enum: ["parent_sliding", "staff_absolute"] }).notNull(),
    authenticatedAt: ts("authenticated_at").notNull(),
    securityEpoch: bigint("security_epoch", { mode: "number" }).notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
  },
  (t) => [
    check("auth_session_permit_purpose_check", sql`${t.purpose} in ('mfa_sign_in', 'password_change_rotation')`),
    check("auth_session_permit_assurance_check", sql`${t.assurance} in ('password', 'password_totp')`),
    check("auth_session_permit_lifetime_check", sql`${t.lifetime} in ('parent_sliding', 'staff_absolute')`),
    check(
      "auth_session_permit_source_check",
      sql`(${t.purpose} = 'mfa_sign_in' and ${t.sourceChallengeId} is not null and ${t.sourceSessionId} is null) or (${t.purpose} = 'password_change_rotation' and ${t.sourceSessionId} is not null and ${t.sourceChallengeId} is null)`,
    ),
    check("auth_session_permit_ttl_check", sql`${t.expiresAt} > ${t.createdAt} and ${t.expiresAt} <= ${t.createdAt} + interval '60 seconds'`),
    index("auth_session_permit_user_idx").on(t.userId),
  ],
);

/** Recent-authentication proof of one session (§5.6): valid 0..10 min, epoch-bound. */
export const authStepUp = pgTable(
  "auth_step_up",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => authSession.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    method: text("method", { enum: ["password", "password_totp"] }).notNull(),
    securityEpoch: bigint("security_epoch", { mode: "number" }).notNull(),
    verifiedAt: ts("verified_at").notNull().defaultNow(),
    consumedAt: ts("consumed_at"),
  },
  (t) => [
    check("auth_step_up_method_check", sql`${t.method} in ('password', 'password_totp')`),
    index("auth_step_up_session_idx").on(t.sessionId),
    index("auth_step_up_user_idx").on(t.userId),
  ],
);
