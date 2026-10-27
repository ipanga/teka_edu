/**
 * Phase 3B.3 MFA challenge routes (/api/v1/mfa/*). Strict bodies: unknown fields are 422
 * unknown_field (no method, trustDevice, userId, purpose or assurance can be chosen by the
 * client). The challenge itself travels ONLY in the teka3b.mfa cookie, never in a body.
 */
import { z } from "zod";

export const mfaEmptyBody = z.strictObject({});
/** A 6-digit TOTP code or a recovery code (format checked by the server after NFKC). */
export const mfaCodeBody = z.strictObject({ code: z.string().min(1).max(64) });

export type MfaPurpose = "sign_in" | "enrollment" | "recovery" | "replacement";

export type MfaStateView = {
  purpose: MfaPurpose;
  /** sign_in: enter a code; enrollment-like purposes: start (new key) or verify (first code). */
  step: "code" | "start" | "verify";
  expiresAt: string;
  /** The adult holds a global role (a lost factor then needs the operator authorisation). */
  staff: boolean;
};

export type MfaSignedIn = { status: "signed_in" };
export type MfaRecoveryAccepted = { status: "recovery_accepted"; next: "replacement" | "recovery"; remainingRecoveryCodes: number };
export type MfaReplacementReady = { status: "replacement_ready" };
/** Shown ONCE (no-store): the provisioning QR (inline SVG) and the manual key. */
export type MfaEnrollmentStarted = { status: "enrollment_started"; qrSvg: string; manualKey: string; issuer: string; digits: 6; period: 30; restartsLeft: number };
/** Shown ONCE (no-store). No session is created: the adult signs in again. */
export type MfaEnrolled = { status: "enrolled" | "replaced"; recoveryCodes: string[] };
export type MfaCancelled = { status: "cancelled" };

/*
 * Shapes of the success bodies the MFA screens dereference (unusable otherwise, never a
 * success). The QR must be an SVG document and the manual key base32: anything else is
 * not displayed.
 */
const instant = z.string().refine((v) => !Number.isNaN(Date.parse(v)));

export const mfaStateResponse: z.ZodType<MfaStateView> = z.object({
  purpose: z.enum(["sign_in", "enrollment", "recovery", "replacement"]),
  step: z.enum(["code", "start", "verify"]),
  expiresAt: instant,
  staff: z.boolean(),
});
export const mfaSignedInResponse: z.ZodType<MfaSignedIn> = z.object({ status: z.literal("signed_in") });
export const mfaRecoveryResponse: z.ZodType<MfaRecoveryAccepted> = z.object({
  status: z.literal("recovery_accepted"),
  next: z.enum(["replacement", "recovery"]),
  remainingRecoveryCodes: z.number().int().min(0),
});
export const mfaReplacementResponse: z.ZodType<MfaReplacementReady> = z.object({ status: z.literal("replacement_ready") });
export const mfaEnrollmentStartedResponse: z.ZodType<MfaEnrollmentStarted> = z.object({
  status: z.literal("enrollment_started"),
  qrSvg: z.string().max(200_000).regex(/^<svg[\s>][\s\S]*<\/svg>\s*$/),
  manualKey: z.string().regex(/^[A-Z2-7]{16,128}=*$/),
  issuer: z.string().min(1).max(64),
  digits: z.literal(6),
  period: z.literal(30),
  restartsLeft: z.number().int().min(0),
});
export const mfaEnrolledResponse: z.ZodType<MfaEnrolled> = z.object({
  status: z.enum(["enrolled", "replaced"]),
  recoveryCodes: z.array(z.string().regex(/^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/)).min(1).max(20),
});
export const mfaCancelledResponse: z.ZodType<MfaCancelled> = z.object({ status: z.literal("cancelled") });
