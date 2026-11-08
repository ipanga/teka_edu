/**
 * Identity tables owned by Better Auth 1.7.13 (Drizzle adapter, provider "pg",
 * advanced.database.generateId = "uuid"), plus Teka columns on the user row.
 *
 * The JS property names MUST equal the library field names (camelCase) because the
 * adapter addresses columns by them; the SQL column names are snake_case. With
 * generateId "uuid" the adapter lets PostgreSQL generate ids (gen_random_uuid()).
 * tests/integration/auth-schema.test.ts compares these tables field by field with
 * getAuthTables() of the pinned library. Constraints that the library does not need
 * (CHECKs, immutability triggers, column grants) are added in the reviewed SQL
 * migrations.
 */
import { sql } from "drizzle-orm";
import { bigint, boolean, check, index, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const ADULT_STATUSES = ["active", "suspended", "deletion_requested"] as const;
export const REGISTRATION_ORIGINS = ["public_signup", "invitation_signup", "staff_provisioning"] as const;

export const authUser = pgTable(
  "auth_user",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    name: text("name").notNull(),
    email: text("email").notNull().unique("auth_user_email_key"),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    // Teka columns (declared to the library as additionalFields with input:false, returned:false).
    status: text("status", { enum: ADULT_STATUSES }).notNull().default("active"),
    statusChangedAt: ts("status_changed_at"),
    registrationOrigin: text("registration_origin", { enum: REGISTRATION_ORIGINS }).notNull().default("public_signup"),
    version: integer("version").notNull().default(1),
    // Phase 3B.3. twoFactorEnabled is the pinned two-factor plugin's user field; Teka keeps
    // it equal to "has a verified factor row" (deferred constraint trigger, 0008) and never
    // reads it as assurance. displayName: optional account profile name (1-40 code points),
    // versioned by profileVersion (+1 per change; the 3A `version` column stays protected).
    twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
    displayName: text("display_name"),
    profileVersion: integer("profile_version").notNull().default(1),
  },
  (t) => [
    check("auth_user_email_lowercase", sql`${t.email} = lower(${t.email})`),
    check("auth_user_email_length", sql`char_length(${t.email}) between 3 and 254`),
    check("auth_user_status_check", sql`${t.status} in ('active', 'suspended', 'deletion_requested')`),
    check(
      "auth_user_registration_origin_check",
      sql`${t.registrationOrigin} in ('public_signup', 'invitation_signup', 'staff_provisioning')`,
    ),
    check("auth_user_version_positive", sql`${t.version} >= 1`),
    check("auth_user_profile_version_positive", sql`${t.profileVersion} >= 1`),
    index("auth_user_created_at_idx").on(t.createdAt),
  ],
);

export const authSession = pgTable(
  "auth_session",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique("auth_session_token_key"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    // Phase 3B.3 session assurance (note §5.1): declared to the library as additionalFields
    // without defaultValue (input/returned false); set ONLY by the session hook in the same
    // INSERT; NOT NULL without database default, so no session row can exist without them.
    tekaAssurance: text("teka_assurance", { enum: ["password", "password_totp"] }).notNull(),
    tekaLifetime: text("teka_lifetime", { enum: ["parent_sliding", "staff_absolute"] }).notNull(),
    tekaAuthenticatedAt: ts("teka_authenticated_at").notNull(),
    tekaLastActivityAt: ts("teka_last_activity_at").notNull(),
    // Stamped by the BEFORE INSERT trigger from auth_security_state (0008).
    tekaCredentialVersion: bigint("teka_credential_version", { mode: "number" }).notNull(),
    tekaProofSecurityEpoch: bigint("teka_proof_security_epoch", { mode: "number" }).notNull(),
  },
  (t) => [
    index("auth_session_user_id_idx").on(t.userId),
    index("auth_session_expires_at_idx").on(t.expiresAt),
    check("auth_session_teka_assurance_check", sql`${t.tekaAssurance} in ('password', 'password_totp')`),
    check("auth_session_teka_lifetime_check", sql`${t.tekaLifetime} in ('parent_sliding', 'staff_absolute')`),
  ],
);

export const authAccount = pgTable(
  "auth_account",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("auth_account_user_id_idx").on(t.userId),
    // Only e-mail + password is enabled in Phase 3A: one credential account per adult.
    check("auth_account_provider_check", sql`${t.providerId} = 'credential'`),
    unique("auth_account_user_provider_key").on(t.userId, t.providerId),
  ],
);

export const authVerification = pgTable(
  "auth_verification",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("auth_verification_identifier_idx").on(t.identifier), index("auth_verification_expires_at_idx").on(t.expiresAt)],
);

export const authRateLimit = pgTable("auth_rate_limit", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  key: text("key").notNull().unique("auth_rate_limit_key_key"),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

/**
 * Teka consumption gate for e-mail verification links. Better Auth 1.7.13 verification
 * tokens are stateless signed JWTs that stay valid until expiry; this table records the
 * SHA-256 of each token the library accepted (including its early "already verified"
 * answer), inserted atomically through the primary key, so that any later or concurrent
 * use of the same link is answered as "already used". It never authenticates anyone
 * (autoSignInAfterVerification is off).
 */
export const authEmailVerificationUse = pgTable(
  "auth_email_verification_use",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    usedAt: ts("used_at").notNull().defaultNow(),
  },
  (t) => [check("auth_email_verification_use_hash_check", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`)],
);

/**
 * The pinned two-factor plugin's table (Phase 3B.3, note §1.2), field for field as
 * getAuthTables() reports it with the plugin registered. Teka rules on top:
 * - UNIQUE (user_id): the plugin reads with findOne({ userId });
 * - verified NOT NULL WITHOUT default and CHECK (verified): the table holds only VERIFIED
 *   factors (pending enrolment material lives in auth_mfa_pending_factor);
 * - secret is a ciphertext in the library's own format (symmetricEncrypt with the auth
 *   secret config); never readable by teka_authz. backup_codes (same TEXT column, no SQL
 *   reader): Phase 4 Stage 4.0 writes only hash-only A2 banks ("teka-rc2$" + digests,
 *   src/server/mfa/recovery-codes.ts); a legacy encrypted bank stays readable for
 *   verification only. Comment only: no column, constraint or migration change.
 * The plugin's index on the secret ciphertext is not created (useless on ciphertext; Q6).
 */
export const authTwoFactor = pgTable(
  "auth_two_factor",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" })
      .unique("auth_two_factor_user_id_key"),
    verified: boolean("verified").notNull(),
    failedVerificationCount: integer("failed_verification_count").notNull().default(0),
    lockedUntil: ts("locked_until"),
  },
  (t) => [check("auth_two_factor_verified_check", sql`${t.verified}`)],
);

/** Map passed to the Better Auth Drizzle adapter (keys = library model names). */
export const betterAuthSchema = {
  user: authUser,
  session: authSession,
  account: authAccount,
  verification: authVerification,
  rateLimit: authRateLimit,
  twoFactor: authTwoFactor,
};
