/**
 * Better Auth 1.7.13 configuration (e-mail + password only; no plugins).
 *
 * The library AUTHENTICATES (password hashing, sessions, verification and reset
 * tokens, rate limiting, origin/CSRF checks). Teka AUTHORISES (src/server/actor,
 * src/server/authz). Browser traffic never reaches the library directly: the route
 * handler /api/v1/auth/[...all] goes through src/server/auth/http.ts, which exposes an
 * explicit allowlist of native endpoints, validates bodies strictly and minimises
 * responses.
 */
import { createHash } from "node:crypto";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { and, eq, isNull, sql } from "drizzle-orm";
import { COOKIE_PREFIX } from "../config/cookies";
import type { Db } from "../db/client";
import { authEmailVerificationUse, authUser, betterAuthSchema, staffRoleGrant } from "../db/schema";
import { recordAudit } from "../services/audit";
import { LIBRARY_MAX_PASSWORD_LENGTH, LIBRARY_MIN_PASSWORD_LENGTH } from "@/shared/password-policy";
import type { Mailer } from "./mailer";

export const AUTH_BASE_PATH = "/api/v1/auth";
/** Header set by the HTTP wrapper; caller-supplied forwarding headers are discarded. */
export const CLIENT_IP_HEADER = "x-teka-client-ip";

export const SESSION_EXPIRES_IN_SECONDS = 14 * 24 * 60 * 60; // parent sessions: 14 days, sliding
export const SESSION_UPDATE_AGE_SECONDS = 24 * 60 * 60; // extended at most once a day
export const VERIFICATION_EXPIRES_IN_SECONDS = 24 * 60 * 60; // e-mail verification: 24 h
export const RESET_EXPIRES_IN_SECONDS = 30 * 60; // password reset: 30 min, single use

/** Native endpoints that must never be served (defence in depth behind the HTTP allowlist). */
export const DISABLED_NATIVE_PATHS = [
  "/sign-in/social",
  "/get-session",
  "/verify-password",
  "/change-email",
  "/change-password",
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
];

export type AuthDeps = {
  db: Db;
  mailer: Mailer;
  appOrigin: string;
  secret: string;
  secureCookies: boolean;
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
export async function claimEmailVerificationToken(db: Db, token: string): Promise<boolean> {
  const email = jwtPayload(token)?.email;
  if (typeof email !== "string" || email.length === 0) return false;
  const rows = await db.execute<{ token_hash: string }>(sql`
    insert into auth_email_verification_use (token_hash, user_id)
    select ${sha256Hex(token)}, u.id from auth_user u where u.email = ${email.toLowerCase()}
    on conflict (token_hash) do nothing
    returning token_hash`);
  return rows.rows.length === 1;
}

/** Thrown from the session hook: a correct password, but the account may not open a session. */
export const SESSION_REFUSAL_CODES = {
  suspended: "TEKA_ACCOUNT_SUSPENDED",
  deletion_requested: "TEKA_ACCOUNT_DELETION_REQUESTED",
  unverified: "TEKA_ACCOUNT_UNVERIFIED",
  staff: "TEKA_STAFF_ACCESS_DISABLED",
} as const;

export function createAuth(deps: AuthDeps) {
  const { db, mailer, appOrigin } = deps;
  const verificationPage = `${appOrigin}/verification`;

  return betterAuth({
    appName: "Teka Edu",
    baseURL: appOrigin,
    basePath: AUTH_BASE_PATH,
    secret: deps.secret,
    trustedOrigins: [appOrigin],
    database: drizzleAdapter(db, { provider: "pg", schema: betterAuthSchema, transaction: true }),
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
    // the route and a request id. Otherwise the router prints the raw error to stderr,
    // and driver errors carry SQL parameters (session tokens, e-mail addresses).
    onAPIError: { throw: true },
    disabledPaths: DISABLED_NATIVE_PATHS,
    emailAndPassword: {
      enabled: true,
      disableSignUp: false,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: LIBRARY_MIN_PASSWORD_LENGTH,
      maxPasswordLength: LIBRARY_MAX_PASSWORD_LENGTH,
      resetPasswordTokenExpiresIn: RESET_EXPIRES_IN_SECONDS,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, url }) => {
        // Not awaited: keeps the response time independent of the account's existence.
        void mailer.sendPasswordReset(user.email, url).catch(() => undefined);
        return Promise.resolve();
      },
      onPasswordReset: async ({ user }) => {
        await recordAudit(db, { actorType: "adult", actorUserId: user.id, action: "auth.password.reset", outcome: "success", targetType: "adult", targetId: user.id });
        void mailer.sendPasswordChanged(user.email).catch(() => undefined);
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: false,
      autoSignInAfterVerification: false,
      expiresIn: VERIFICATION_EXPIRES_IN_SECONDS,
      sendVerificationEmail: ({ user, url }) => {
        void mailer.sendVerification(user.email, url).catch(() => undefined);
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
      storage: "database",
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
        if (ctx.path !== "/verify-email") return;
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
      }),
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await recordAudit(db, { actorType: "adult", actorUserId: user.id, action: "auth.account.created", outcome: "success", targetType: "adult", targetId: user.id });
          },
        },
      },
      session: {
        create: {
          // Every new session (only password sign-in creates one in Phase 3A) is gated
          // on the CURRENT account state, read after the library validated the password.
          // Refusals are thrown with Teka-specific codes so the HTTP wrapper can tell
          // them apart from a genuine failure to create a session.
          // Staff functions are disabled in Phase 3A (no MFA yet): an adult holding any
          // staff grant cannot open a password-only session at all.
          before: async (session) => {
            const users = await db
              .select({ status: authUser.status, emailVerified: authUser.emailVerified })
              .from(authUser)
              .where(eq(authUser.id, session.userId))
              .limit(1);
            const user = users[0];
            // Same decision order as resolveActor: status, then verification, then staff.
            const refusal =
              user?.status === "deletion_requested"
                ? SESSION_REFUSAL_CODES.deletion_requested
                : user?.status !== "active"
                  ? SESSION_REFUSAL_CODES.suspended
                  : !user.emailVerified
                    ? SESSION_REFUSAL_CODES.unverified
                    : null;
            if (refusal) throw new APIError("FORBIDDEN", { code: refusal, message: "Session refused by account state" });
            const grants = await db
              .select({ id: staffRoleGrant.id })
              .from(staffRoleGrant)
              .where(and(eq(staffRoleGrant.userId, session.userId), isNull(staffRoleGrant.revokedAt)))
              .limit(1);
            if (grants.length > 0) {
              throw new APIError("FORBIDDEN", { code: SESSION_REFUSAL_CODES.staff, message: "Staff access disabled" });
            }
            return undefined;
          },
        },
      },
    },
  });
}

export type TekaAuth = ReturnType<typeof createAuth>;
