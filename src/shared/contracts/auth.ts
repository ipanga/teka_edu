/**
 * Request bodies accepted by the restricted Better Auth HTTP surface
 * (/api/v1/auth/*). All objects are strict: unknown fields are rejected (422
 * unknown_field) so that no public request can set a role, a status, a verification
 * flag, a registration origin, a name, a callback URL or a redirect target.
 */
import { z } from "zod";
import { LEGAL_NOTICE_VERSION } from "@/shared/legal";

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email());

/** Passwords are length-checked by the Teka policy (code points), not here. */
export const passwordField = z.string().min(1).max(1024);

/**
 * Sign-up consent (Code du numérique art. 196: the controller must be able to demonstrate consent). Every field must be
 * true and the version must be the published notice's; the server records it in the append-only audit log, in the
 * same transaction as the account (src/server/auth/auth.ts, user.create.after). Anything else is refused (422).
 */
export const signUpConsent = z.strictObject({
  adult: z.literal(true),
  privacy: z.literal(true),
  transfer: z.literal(true),
  version: z.literal(LEGAL_NOTICE_VERSION),
});
export type SignUpConsent = z.infer<typeof signUpConsent>;
export const signUpBody = z.strictObject({ email: emailField, password: passwordField, consent: signUpConsent });
export const signInBody = z.strictObject({ email: emailField, password: passwordField });
export const emailOnlyBody = z.strictObject({ email: emailField });
export const resetPasswordBody = z.strictObject({
  newPassword: passwordField,
  token: z.string().min(8).max(256).regex(/^[A-Za-z0-9_-]+$/),
});
export const emptyBody = z.strictObject({});
/**
 * Phase 3B.3 wrapped native change-password. revokeOtherSessions is NOT accepted from the
 * client (forced true by the server); any other field is 422 unknown_field.
 */
export const changePasswordBody = z.strictObject({ currentPassword: passwordField, newPassword: passwordField });

export type SignUpBody = z.infer<typeof signUpBody>;
export type SignInBody = z.infer<typeof signInBody>;

/** Minimal JSON responses of the auth surface: never tokens, hashes or user rows. */
export type AuthAccepted = { status: "accepted" };
/**
 * Sign-in outcomes. "mfa_required" / "mfa_enrollment_required" come with the limited
 * teka3b.mfa challenge cookie only (Path=/api/v1/mfa): NO session exists yet.
 */
export type AuthSignedIn = { status: "signed_in" } | { status: "mfa_required" } | { status: "mfa_enrollment_required" };
export type AuthSignedOut = { status: "signed_out" };
export type AuthPasswordReset = { status: "password_reset" };
export type AuthPasswordChanged = { status: "password_changed" };

/** Success shapes the browser dereferences (anything else is unusable, never a success). */
export const signInResponse: z.ZodType<AuthSignedIn> = z.object({ status: z.enum(["signed_in", "mfa_required", "mfa_enrollment_required"]) });
export const passwordChangedResponse: z.ZodType<AuthPasswordChanged> = z.object({ status: z.literal("password_changed") });
