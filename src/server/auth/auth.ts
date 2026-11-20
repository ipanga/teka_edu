/**
 * Better Auth 1.7.13 configuration (e-mail + password; Phase 3B.3: the pinned two-factor
 * plugin is registered for its schema and storage format ONLY, none of its endpoints is
 * served or called).
 *
 * The library AUTHENTICATES (password hashing, sessions, verification and reset tokens,
 * rate limiting, origin/CSRF checks). Teka AUTHORISES (src/server/actor, src/server/authz).
 * Browser traffic never reaches the library directly: /api/v1/auth/[...all] goes through
 * src/server/auth/http.ts (explicit allowlist, strict bodies, minimal responses).
 *
 * Phase 3B.3 (note docs/phase3b/BETTER_AUTH_2FA_REVIEW.md §5.4):
 * - ONE auth request = ONE PostgreSQL transaction. The wrapper builds this configuration
 *   ON that transaction (deps.db is the transaction, deps.scope its per-request scope), so
 *   the adapter, the hooks, the verify delegate and every Teka statement share it; library
 *   transactions become savepoints. The process-wide instance (scope null) only reads
 *   sessions: its session hook refuses every creation and its mail callbacks refuse to send.
 * - Verified-hash binding: emailAndPassword.password.verify delegates to the library's own
 *   better-auth/crypto verifyPassword and records the EXACT stored hash it accepted. The
 *   session hook compares it with the current hash under the per-adult lock (sign-in), or
 *   with the hash read under the lock taken before the library ran (change-password).
 * - databaseHooks.session.create.before is the single classifier of EVERY library session
 *   creation (allowlist; anything else throws) and sets the assurance columns in the same
 *   INSERT; the session trigger (migration 0008) then checks the proof epoch.
 */
import { createHash } from "node:crypto";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { verifyPassword } from "better-auth/crypto";
import { twoFactor } from "better-auth/plugins/two-factor";
import { eq, sql } from "drizzle-orm";
import * as z from "zod";
import { COOKIE_PREFIX } from "../config/cookies";
import type { Db, Tx } from "../db/client";
import { authEmailVerificationUse, betterAuthSchema } from "../db/schema";
import { createChallenge } from "../mfa/challenge";
import { recordAudit } from "../services/audit";
import { LIBRARY_MAX_PASSWORD_LENGTH, LIBRARY_MIN_PASSWORD_LENGTH } from "@/shared/password-policy";
import { accountUsable, lockAdult, mfaRequired, rereadLockedAdult, type AdultState } from "./adult-lock";
import type { Mailer } from "./mailer";
import { nativeRateStorage } from "./rate-storage";
import { stageNotice, type AuthScope, type AuthTestHooks } from "./scope";

export const AUTH_BASE_PATH = "/api/v1/auth";
/** Header set by the HTTP wrapper; caller-supplied forwarding headers are discarded. */
export const CLIENT_IP_HEADER = "x-teka-client-ip";
/** The only address ever stored on a session row (equal to http.ts LOCAL_CLIENT_BUCKET; no real client address). */
export const SESSION_STORED_IP = "127.0.0.1";

export const SESSION_EXPIRES_IN_SECONDS = 14 * 24 * 60 * 60; // parent sessions: 14 days, sliding
export const SESSION_UPDATE_AGE_SECONDS = 24 * 60 * 60; // extended at most once a day
export const VERIFICATION_EXPIRES_IN_SECONDS = 24 * 60 * 60; // e-mail verification: 24 h
export const RESET_EXPIRES_IN_SECONDS = 30 * 60; // password reset: 30 min, single use
/** Staff sessions: 8 h absolute from the original authentication (note §5.6). */
export const STAFF_SESSION_ABSOLUTE_MS = 8 * 60 * 60 * 1000;

/**
 * Native endpoints that must never be served (defence in depth behind the HTTP allowlist).
 * Phase 3B.3: every two-factor plugin endpoint is added; /change-password is REMOVED
 * because the wrapper forwards it through the router (origin check, rate limit), and
 * disabledPaths would block that forward. The wrapper allowlist + strict body is its gate.
 */
export const DISABLED_NATIVE_PATHS = [
  "/sign-in/social",
  "/get-session",
  "/verify-password",
  "/change-email",
  "/set-password",
  "/update-session",
  "/update-user",
  "/delete-user",
  "/delete-user/callback",
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/link-social",
  "/list-accounts",
  "/unlink-account",
  "/refresh-token",
  "/get-access-token",
  "/account-info",
  "/ok",
  "/error",
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/get-totp-uri",
  "/two-factor/verify-totp",
  "/two-factor/send-otp",
  "/two-factor/verify-otp",
  "/two-factor/verify-backup-code",
  "/two-factor/generate-backup-codes",
];

export type AuthDeps = {
  /** The request transaction (wrapper) or the pool (process-wide, session reads only). */
  db: Db | Tx;
  mailer: Mailer;
  appOrigin: string;
  secret: string;
  secureCookies: boolean;
  /** Per-request scope; null for the process-wide instance. */
  scope: AuthScope | null;
  testHooks?: AuthTestHooks;
};

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Reads the payload of a JWT WITHOUT verifying it. Used only to refuse unexpected token
 * kinds before the library runs, and to read the address of a token the library has
 * just accepted (signature and expiry are always checked by the library itself).
 */
function jwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const payload = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as unknown;
    return payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function jwtPayloadHasEmailChange(token: string): boolean {
  const payload = jwtPayload(token);
  return payload !== null && ("updateTo" in payload || "requestType" in payload);
}

/**
 * Atomically records that a verification link was used successfully. Called by the HTTP
 * wrapper only AFTER the library accepted the token (valid signature, not expired) and
 * redirected to the success page, which covers both a real verification and the
 * library's early "already verified" answer (where `afterEmailVerification` is skipped).
 * Returns true for exactly one caller per token: the primary key makes concurrent or
 * later uses of the same token lose (INSERT ... ON CONFLICT DO NOTHING RETURNING).
 */
export async function claimEmailVerificationToken(db: Db | Tx, token: string): Promise<boolean> {
  const email = jwtPayload(token)?.email;
  if (typeof email !== "string" || email.length === 0) return false;
  const rows = await db.execute<{ token_hash: string }>(sql`
    insert into auth_email_verification_use (token_hash, user_id)
    select ${sha256Hex(token)}, u.id from auth_user u where u.email = ${email.toLowerCase()}
    on conflict (token_hash) do nothing
    returning token_hash`);
  return rows.rows.length === 1;
}

/** Thrown from the session hook: the account may not open a session (no row, no cookie). */
export const SESSION_REFUSAL_CODES = {
  suspended: "TEKA_ACCOUNT_SUSPENDED",
  deletion_requested: "TEKA_ACCOUNT_DELETION_REQUESTED",
  unverified: "TEKA_ACCOUNT_UNVERIFIED",
  staff: "TEKA_STAFF_ACCESS_DISABLED",
} as const;

/**
 * Phase 3B.3 session-hook outcomes. MFA_REQUIRED / STAFF_ENROLLMENT_REQUIRED are reachable
 * only after a correct, still-current password: the hook has inserted a limited challenge
 * (no session). CREDENTIAL_CHANGED: the verified hash is no longer the stored one (a reset
 * or change committed in between: stale proof refused). NO_PASSWORD_PROOF: a session
 * creation without the wrapper's scope or outside the allowlist (fail closed).
 */
export const MFA_HOOK_CODES = {
  mfaRequired: "TEKA_MFA_REQUIRED",
  enrollmentRequired: "TEKA_STAFF_ENROLLMENT_REQUIRED",
  credentialChanged: "TEKA_CREDENTIAL_CHANGED",
  noProof: "TEKA_NO_PASSWORD_PROOF",
  issueRefused: "TEKA_SESSION_ISSUE_REFUSED",
} as const;

function refuse(code: string, message: string, status: "FORBIDDEN" | "UNAUTHORIZED" = "FORBIDDEN"): never {
  throw new APIError(status, { code, message });
}

function stateRefusal(s: AdultState): string | null {
  if (s.status === "deletion_requested") return SESSION_REFUSAL_CODES.deletion_requested;
  if (s.status !== "active") return SESSION_REFUSAL_CODES.suspended;
  if (!s.emailVerified) return SESSION_REFUSAL_CODES.unverified;
  return null;
}

type SessionData = {
  tekaAssurance: "password" | "password_totp";
  tekaLifetime: "parent_sliding" | "staff_absolute";
  tekaAuthenticatedAt: Date;
  tekaLastActivityAt: Date;
  tekaCredentialVersion: number;
  tekaProofSecurityEpoch: number;
  expiresAt?: Date;
};

function lifetimeData(lifetime: SessionData["tekaLifetime"], authenticatedAt: Date): Pick<SessionData, "tekaLifetime" | "expiresAt"> {
  return lifetime === "staff_absolute" ? { tekaLifetime: lifetime, expiresAt: new Date(authenticatedAt.getTime() + STAFF_SESSION_ABSOLUTE_MS) } : { tekaLifetime: lifetime };
}

export function createAuth(deps: AuthDeps) {
  const { db, mailer, appOrigin, scope, testHooks } = deps;
  // One BETTER_AUTH_SECRET only: a keyring from BETTER_AUTH_SECRETS would change the
  // ciphertext format of TOTP secrets and recovery codes (note §1.3).
  if (process.env.BETTER_AUTH_SECRETS !== undefined) throw new Error("BETTER_AUTH_SECRETS is not supported");
  const verificationPage = `${appOrigin}/verification`;

  /** Mail is an after-commit effect of a request transaction; never sent otherwise. */
  const afterCommit = (job: () => Promise<void>) => {
    if (!scope) throw new Error("mail outside an auth request transaction");
    scope.afterCommit.push(job);
  };

  /** /sign-in/email: verified-hash binding under the per-adult lock, then classification. */
  async function classifySignIn(userId: string): Promise<{ data: SessionData }> {
    if (!scope || scope.passwordPath !== "/sign-in/email" || scope.verifiedHashes.length !== 1) refuse(MFA_HOOK_CODES.noProof, "No password proof");
    const state = await lockAdult(scope.tx, userId);
    await testHooks?.afterAdultLock?.("/sign-in/email", scope.tx);
    if (!state) refuse(MFA_HOOK_CODES.credentialChanged, "Unknown adult", "UNAUTHORIZED");
    // The proof binds to the exact stored hash the library verified. A reset or change
    // committed since (before this lock) makes them differ: the stale proof is refused.
    if (state.passwordHash === null || state.passwordHash !== scope.verifiedHashes[0]) {
      refuse(MFA_HOOK_CODES.credentialChanged, "Credential changed", "UNAUTHORIZED");
    }
    const refusal = stateRefusal(state);
    if (refusal) refuse(refusal, "Session refused by account state");
    if (mfaRequired(state)) {
      // Staff without a factor -> enrolment; any verified factor (staff or former staff) -> sign-in.
      const purpose = state.hasVerifiedFactor ? "sign_in" : "enrollment";
      const challenge = await createChallenge(scope.tx, { userId, purpose, securityEpoch: state.securityEpoch });
      scope.issuedChallenge = { token: challenge.token, purpose, expiresAt: challenge.expiresAt };
      await recordAudit(scope.tx, { actorType: "adult", actorUserId: userId, action: "auth.mfa.challenge_issued", outcome: "success", metadata: { purpose } });
      refuse(purpose === "sign_in" ? MFA_HOOK_CODES.mfaRequired : MFA_HOOK_CODES.enrollmentRequired, "Second factor required");
    }
    return {
      data: {
        tekaAssurance: "password",
        tekaAuthenticatedAt: state.now,
        tekaLastActivityAt: state.now,
        tekaCredentialVersion: state.credentialVersion,
        tekaProofSecurityEpoch: state.securityEpoch,
        ...lifetimeData("parent_sliding", state.now),
      },
    };
  }

  /**
   * /change-password: the wrapper took the per-adult lock and read the hash BEFORE the
   * library verified the current password; this hook runs inside the library savepoint
   * after its session deletion and password write. Exactly ONE own transition is accepted.
   */
  async function classifyChangePassword(userId: string): Promise<{ data: SessionData }> {
    const locked = scope?.locked;
    if (!scope || scope.passwordPath !== "/change-password" || !locked || locked.userId !== userId) refuse(MFA_HOOK_CODES.noProof, "No password proof");
    if (scope.verifiedHashes.length !== 1 || locked.hashAtLock === null || scope.verifiedHashes[0] !== locked.hashAtLock) {
      refuse(MFA_HOOK_CODES.credentialChanged, "Credential changed", "UNAUTHORIZED");
    }
    await testHooks?.afterAdultLock?.("/change-password", scope.tx);
    const state = await rereadLockedAdult(scope.tx, userId);
    if (!state || !accountUsable(state)) refuse(MFA_HOOK_CODES.issueRefused, "Session refused by account state");
    // Own transition only: this transaction's password write, nothing else in between
    // (the lock has been held continuously since the values were recorded).
    if (state.credentialVersion !== locked.credentialVersionAtLock + 1 || state.securityEpoch !== locked.securityEpochAtLock + 1) {
      refuse(MFA_HOOK_CODES.issueRefused, "Unexpected security transition");
    }
    if (mfaRequired(state) !== locked.mfaRequired) refuse(MFA_HOOK_CODES.issueRefused, "Assurance requirement changed");
    if (!locked.mfaRequired) {
      return {
        data: {
          tekaAssurance: "password",
          tekaAuthenticatedAt: state.now,
          tekaLastActivityAt: state.now,
          tekaCredentialVersion: state.credentialVersion,
          tekaProofSecurityEpoch: state.securityEpoch,
          ...lifetimeData("parent_sliding", state.now),
        },
      };
    }
    // MFA-required adult: the rotation permit created by THIS request's wrapper (id known
    // only in memory), bound to the rotated session and to the epoch read under the lock.
    const rotation = scope.rotation;
    if (!rotation) refuse(MFA_HOOK_CODES.issueRefused, "No rotation permit");
    // The permit was inserted by THIS still-uncommitted transaction: no other transaction
    // can see or lock it, so this DELETE never waits and its statement_timestamp() is the
    // current clock (R2).
    const r = await scope.tx.execute<{ assurance: SessionData["tekaAssurance"]; lifetime: SessionData["tekaLifetime"]; authenticated_at: Date }>(sql`
      delete from auth_session_permit
      where id = ${rotation.permitId} and user_id = ${userId} and purpose = 'password_change_rotation'
        and source_session_id = ${rotation.sessionId} and security_epoch = ${locked.securityEpochAtLock}
        and expires_at > statement_timestamp()
      returning assurance, lifetime, authenticated_at`);
    const permit = r.rows[0];
    if (!permit) refuse(MFA_HOOK_CODES.issueRefused, "Rotation permit invalid");
    const lifetime = state.staffRoles.length > 0 ? "staff_absolute" : "parent_sliding";
    if (permit.lifetime !== lifetime || permit.assurance !== "password_totp") refuse(MFA_HOOK_CODES.issueRefused, "Rotation permit mismatch");
    const authenticatedAt = new Date(permit.authenticated_at);
    return {
      data: {
        tekaAssurance: "password_totp",
        tekaAuthenticatedAt: authenticatedAt,
        tekaLastActivityAt: state.now,
        tekaCredentialVersion: state.credentialVersion,
        tekaProofSecurityEpoch: state.securityEpoch,
        ...lifetimeData(lifetime, authenticatedAt),
      },
    };
  }

  /** Server-only tekaIssueSession: consumes the one permit this request created. */
  async function classifyIssue(userId: string, body: unknown): Promise<{ data: SessionData }> {
    const permitId = (body as { permitId?: unknown } | null)?.permitId;
    if (!scope || !scope.issuePermitId || permitId !== scope.issuePermitId) refuse(MFA_HOOK_CODES.noProof, "No session permit");
    await testHooks?.afterAdultLock?.("virtual:", scope.tx);
    const state = await rereadLockedAdult(scope.tx, userId);
    if (!state || !accountUsable(state) || !state.hasVerifiedFactor) refuse(MFA_HOOK_CODES.issueRefused, "Session refused by account state");
    // Inserted by this uncommitted transaction (invisible to all others): never waits (R2).
    const r = await scope.tx.execute<{ lifetime: SessionData["tekaLifetime"]; authenticated_at: Date; security_epoch: string }>(sql`
      delete from auth_session_permit
      where id = ${scope.issuePermitId} and user_id = ${userId} and purpose = 'mfa_sign_in' and assurance = 'password_totp'
        and expires_at > statement_timestamp()
      returning lifetime, authenticated_at, security_epoch::text`);
    const permit = r.rows[0];
    scope.issuePermitId = null;
    if (!permit || Number(permit.security_epoch) !== state.securityEpoch) refuse(MFA_HOOK_CODES.issueRefused, "Session permit invalid");
    // Lifetime from the CURRENT grants (a grant gained or lost since the permit refuses).
    const lifetime = state.staffRoles.length > 0 ? "staff_absolute" : "parent_sliding";
    if (permit.lifetime !== lifetime) refuse(MFA_HOOK_CODES.issueRefused, "Session permit lifetime mismatch");
    const authenticatedAt = new Date(permit.authenticated_at);
    return {
      data: {
        tekaAssurance: "password_totp",
        tekaAuthenticatedAt: authenticatedAt,
        tekaLastActivityAt: state.now,
        tekaCredentialVersion: state.credentialVersion,
        tekaProofSecurityEpoch: state.securityEpoch,
        ...lifetimeData(lifetime, authenticatedAt),
      },
    };
  }

  /**
   * The ONLY way a library session is created through Teka: an MFA permit issued in this
   * request transaction (server-only; never reachable over HTTP, never given the request's
   * Cookie header by the caller).
   */
  const tekaSessionPlugin = {
    id: "teka-session",
    endpoints: {
      tekaIssueSession: createAuthEndpoint.serverOnly({ method: "POST", body: z.object({ permitId: z.uuid() }) }, async (ctx) => {
        if (!scope || scope.issuePermitId !== ctx.body.permitId) refuse(MFA_HOOK_CODES.noProof, "No session permit");
        const r = await scope.tx.execute<{ user_id: string }>(sql`select user_id from auth_session_permit where id = ${ctx.body.permitId}`);
        const userId = r.rows[0]?.user_id;
        if (!userId) refuse(MFA_HOOK_CODES.issueRefused, "Session permit invalid");
        const user = await ctx.context.internalAdapter.findUserById(userId);
        if (!user) refuse(MFA_HOOK_CODES.issueRefused, "Unknown adult");
        const session = await ctx.context.internalAdapter.createSession(userId);
        if (!session) refuse(MFA_HOOK_CODES.issueRefused, "Session not created");
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ status: "signed_in" as const });
      }),
    },
  };

  return betterAuth({
    appName: "Teka Edu",
    baseURL: appOrigin,
    basePath: AUTH_BASE_PATH,
    secret: deps.secret,
    trustedOrigins: [appOrigin],
    database: drizzleAdapter(db as Db, { provider: "pg", schema: betterAuthSchema, transaction: true }),
    telemetry: { enabled: false },
    logger: {
      level: "error",
      // Messages only: the library's extra arguments can contain request data, tokens
      // or SQL parameters, so they are never logged.
      log: (level, message) => {
        console.error(`[auth] ${level}: ${String(message).slice(0, 200)}`);
      },
    },
    // Unexpected (non-API) errors are rethrown to the Teka HTTP wrapper, which logs only
    // the route and a request id, and ROLLS BACK the request transaction.
    onAPIError: { throw: true },
    disabledPaths: DISABLED_NATIVE_PATHS,
    plugins: [
      // Registered for the schema (user.twoFactorEnabled, the twoFactor model) and the
      // storage format only. Its endpoints are disabled over HTTP (disabledPaths + the
      // wrapper allowlist) and never called; its sign-in after-hook stays as a second net.
      twoFactor({ issuer: "Teka Edu", skipVerificationOnEnable: false, backupCodeOptions: { storeBackupCodes: "encrypted" } }),
      tekaSessionPlugin,
    ],
    emailAndPassword: {
      enabled: true,
      disableSignUp: false,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: LIBRARY_MIN_PASSWORD_LENGTH,
      maxPasswordLength: LIBRARY_MAX_PASSWORD_LENGTH,
      resetPasswordTokenExpiresIn: RESET_EXPIRES_IN_SECONDS,
      revokeSessionsOnPasswordReset: true,
      password: {
        // The library's own primitive, unchanged; Teka only records WHICH stored hash it
        // accepted (memory of this request; never logged, persisted or emitted).
        verify: async ({ hash, password }) => {
          const ok = await verifyPassword({ hash, password });
          if (ok && scope) scope.verifiedHashes.push(hash);
          await testHooks?.afterPasswordVerified?.(ok);
          return ok;
        },
      },
      sendResetPassword: ({ user, url }) => {
        afterCommit(() => mailer.sendPasswordReset(user.email, url));
        return Promise.resolve();
      },
      onPasswordReset: async ({ user }) => {
        await recordAudit(db, { actorType: "adult", actorUserId: user.id, action: "auth.password.reset", outcome: "success", targetType: "adult", targetId: user.id });
        // Phase 3D.1: token-free notice staged in THIS transaction, dispatched after COMMIT.
        if (!scope) throw new Error("mail outside an auth request transaction");
        await stageNotice(scope, { userId: user.id, email: user.email, kind: "password_changed" });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: false,
      autoSignInAfterVerification: false,
      expiresIn: VERIFICATION_EXPIRES_IN_SECONDS,
      sendVerificationEmail: ({ user, url }) => {
        afterCommit(() => mailer.sendVerification(user.email, url));
        return Promise.resolve();
      },
      // Runs only when the address actually changes to verified. The link itself is
      // marked as used by the HTTP wrapper (claimEmailVerificationToken), atomically.
      afterEmailVerification: async (user) => {
        await recordAudit(db, { actorType: "adult", actorUserId: user.id, action: "auth.email.verified", outcome: "success", targetType: "adult", targetId: user.id });
      },
    },
    session: {
      expiresIn: SESSION_EXPIRES_IN_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
      cookieCache: { enabled: false },
      // Set ONLY by the session hook, in the same INSERT (no default: a rotation through
      // createSession can never reset them; a missing value fails the NOT NULL column).
      additionalFields: {
        tekaAssurance: { type: "string", required: true, input: false, returned: false },
        tekaLifetime: { type: "string", required: true, input: false, returned: false },
        tekaAuthenticatedAt: { type: "date", required: true, input: false, returned: false },
        tekaLastActivityAt: { type: "date", required: true, input: false, returned: false },
        tekaCredentialVersion: { type: "number", required: true, input: false, returned: false },
        tekaProofSecurityEpoch: { type: "number", required: true, input: false, returned: false },
      },
    },
    user: {
      changeEmail: { enabled: false },
      deleteUser: { enabled: false },
      additionalFields: {
        status: { type: "string", required: false, input: false, returned: false },
        registrationOrigin: { type: "string", required: false, input: false, returned: false },
      },
    },
    account: { accountLinking: { enabled: false } },
    verification: { storeIdentifier: "hashed" },
    rateLimit: {
      enabled: true,
      // The rateLimit model stays in the schema; customStorage takes precedence over
      // `storage` (opaque keys, target row only, no table-wide pruning: rate-storage.ts).
      storage: "database",
      customStorage: nativeRateStorage(db),
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 5 },
        "/send-verification-email": { window: 300, max: 3 },
        "/request-password-reset": { window: 300, max: 3 },
        "/reset-password": { window: 300, max: 5 },
        "/reset-password/*": { window: 60, max: 10 },
        "/verify-email": { window: 60, max: 10 },
        "/sign-out": { window: 60, max: 20 },
        "/change-password": { window: 300, max: 5 },
      },
    },
    advanced: {
      // "teka3b" (src/server/config/cookies.ts): distinct from the accepted Phase 3A stack.
      cookiePrefix: COOKIE_PREFIX,
      useSecureCookies: deps.secureCookies,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      database: { generateId: "uuid" },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/verify-email") {
          const token = typeof ctx.query?.token === "string" ? ctx.query.token : "";
          // E-mail change is disabled: tokens of that kind would create sessions. Refuse them.
          if (!token || jwtPayloadHasEmailChange(token)) {
            throw ctx.redirect(`${verificationPage}?etat=invalide`);
          }
          const used = await db
            .select({ h: authEmailVerificationUse.tokenHash })
            .from(authEmailVerificationUse)
            .where(eq(authEmailVerificationUse.tokenHash, sha256Hex(token)))
            .limit(1);
          if (used.length > 0) throw ctx.redirect(`${verificationPage}?etat=utilise`);
          return;
        }
        if (ctx.path === "/reset-password") {
          // The library learns the adult only from the token: look it up (read only) and
          // take the per-adult lock BEFORE the library touches verification, session or
          // account rows (note §5.4.3). An unknown token takes no lock (INVALID_TOKEN).
          if (!scope) throw new APIError("FORBIDDEN", { code: MFA_HOOK_CODES.noProof, message: "No request transaction" });
          const token = typeof (ctx.body as { token?: unknown } | undefined)?.token === "string" ? (ctx.body as { token: string }).token : "";
          if (!token) return;
          const v = await ctx.context.internalAdapter.findVerificationValue(`reset-password:${token}`);
          if (v && typeof v.value === "string") await lockAdult(scope.tx, v.value);
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user, context) => {
            await recordAudit(db, { actorType: "adult", actorUserId: user.id, action: "auth.account.created", outcome: "success", targetType: "adult", targetId: user.id });
            // Public sign-up: the consent validated by the wrapper is recorded with the account, in the same transaction
            // (append-only). A library sign-up without it fails closed: the whole request rolls back, no account exists.
            if (context?.path === "/sign-up/email") {
              const consent = scope?.signUpConsent;
              if (!consent) throw new Error("sign-up without a recorded consent");
              await recordAudit(db, {
                actorType: "adult", actorUserId: user.id, action: "account.consent_recorded", outcome: "success", targetType: "adult", targetId: user.id,
                metadata: { notice_version: consent.version, adult: consent.adult, privacy_notice: consent.privacy, transfer_outside_drc: consent.transfer },
              });
            }
          },
        },
      },
      session: {
        create: {
          // The single classifier of EVERY library session creation (note §5.2). An
          // allowlist: anything else throws (no row is created when the hook throws).
          before: async (session, context) => {
            const path = context?.path ?? "";
            // OVH production readiness: the client bucket header may carry a real client address in production (rate
            // limiting only). A session row never stores it: the stored address stays the fixed local bucket, exactly
            // the value every local / test / ci session already had.
            const pinIp = (r: { data: SessionData }) => ({ data: { ...r.data, ipAddress: SESSION_STORED_IP } });
            if (path === "/sign-in/email") return pinIp(await classifySignIn(session.userId));
            if (path === "/change-password") return pinIp(await classifyChangePassword(session.userId));
            if (path === "virtual:" && scope?.issuePermitId) return pinIp(await classifyIssue(session.userId, context?.body));
            return refuse(MFA_HOOK_CODES.noProof, "Session creation not allowed on this path");
          },
        },
      },
    },
  });
}

export type TekaAuth = ReturnType<typeof createAuth>;
