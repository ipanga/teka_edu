/**
 * Request bodies accepted by the restricted Better Auth HTTP surface
 * (/api/v1/auth/*). All objects are strict: unknown fields are rejected (422
 * unknown_field) so that no public request can set a role, a status, a verification
 * flag, a registration origin, a name, a callback URL or a redirect target.
 */
import { z } from "zod";

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email());

/** Passwords are length-checked by the Teka policy (code points), not here. */
export const passwordField = z.string().min(1).max(1024);

export const signUpBody = z.strictObject({ email: emailField, password: passwordField });
export const signInBody = z.strictObject({ email: emailField, password: passwordField });
export const emailOnlyBody = z.strictObject({ email: emailField });
export const resetPasswordBody = z.strictObject({
  newPassword: passwordField,
  token: z.string().min(8).max(256).regex(/^[A-Za-z0-9_-]+$/),
});
export const emptyBody = z.strictObject({});

export type SignUpBody = z.infer<typeof signUpBody>;
export type SignInBody = z.infer<typeof signInBody>;

/** Minimal JSON responses of the auth surface: never tokens, hashes or user rows. */
export type AuthAccepted = { status: "accepted" };
export type AuthSignedIn = { status: "signed_in" };
export type AuthSignedOut = { status: "signed_out" };
export type AuthPasswordReset = { status: "password_reset" };
