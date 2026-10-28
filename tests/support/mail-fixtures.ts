/**
 * Phase 3D.1 SYNTHETIC mail values for the mail suites (fictional, random per call). They are
 * created here, never written literally next to an assertion (R72: a reporter copies source
 * lines around a failure), and the integration suites register them as private / secret
 * values before use. No real address, domain, key or token appears anywhere.
 */
import { randomBytes, randomUUID } from "node:crypto";

const part = (n = 6) => randomBytes(n).toString("hex");

/** A fictional recipient on the reserved .test domain. */
export function fictionalAddress(label = "parent"): string {
  return `${label}.${part(4)}@exemple.test`;
}

/** A same-origin one-time link shaped like the real ones (random token-like parts). */
export function fictionalLink(origin: string, kind: "verification" | "password_reset" | "invitation"): string {
  const token = randomBytes(32).toString("base64url");
  if (kind === "invitation") return `${origin}/invitation/ouvrir#jeton=${token}`;
  if (kind === "password_reset") return `${origin}/api/v1/auth/reset-password/${token}?callbackURL=%2Fmot-de-passe%2Fnouveau`;
  return `${origin}/api/v1/auth/verify-email?token=${token}&callbackURL=%2Fverification`;
}

/** A fake, key-SHAPED value for SDK tests over a fake fetch (never a real credential). */
export function fakeResendKey(): string {
  return `re_FAKE_${part(12)}`;
}

/** A UUID-shaped provider id, as a fake Resend answer would carry. */
export function fakeProviderId(): string {
  return randomUUID();
}

/** A provider error message that (like some real 403 texts) embeds the recipient. */
export function vendorMessageWith(address: string): string {
  return `The ${address} recipient is not allowed for this key (fake vendor text ${part(3)})`;
}

export const LOCAL_ORIGIN = "http://localhost:3004";
export const PRODUCTION_ORIGIN = "https://edu.tootiye.com";
export const LOCAL_FROM = "Teka Edu (local) <ne-pas-repondre@teka-local.test>";
