"use client";

import { outcomeUnknown, postJson } from "@/components/forms/api";
import { fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { PasswordField, TextField } from "@/components/ui/Field";
import { stepUpResponse } from "@/shared/contracts/account";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";
import { cleanTotp, TOTP_FORMAT } from "./format";

export type StepUpMethod = "password" | "password_totp";

/** A 6-digit code of the authenticator application (numeric keyboard, one-time-code autofill). */
export function TotpField({ id, label, hint, value, onChange, error, disabled }: { id: string; label: string; hint?: string; value: string; onChange: (v: string) => void; error?: string; disabled?: boolean }) {
  return (
    <TextField
      id={id}
      label={label}
      hint={hint}
      className="input input-code"
      inputMode="numeric"
      autoComplete="one-time-code"
      spellCheck={false}
      autoCapitalize="none"
      maxLength={12}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      error={error}
      disabled={disabled}
    />
  );
}

/**
 * Recent-authentication fields. The METHOD is decided by the server from the current actor
 * (account security answer): password, or password + a code for an adult who has a second
 * factor or a staff role. The client never chooses it.
 */
export function StepUpFields({
  idPrefix,
  method,
  password,
  onPassword,
  code,
  onCode,
  errors,
  disabled,
}: {
  idPrefix: string;
  method: StepUpMethod;
  password: string;
  onPassword: (v: string) => void;
  code: string;
  onCode: (v: string) => void;
  errors: FormError[];
  disabled?: boolean;
}) {
  return (
    <fieldset className="stack">
      <legend className="legend">Confirmez votre identité</legend>
      <PasswordField id={`${idPrefix}-pw`} label="Mot de passe actuel" autoComplete="current-password" value={password} onChange={onPassword} error={fieldError(errors, `${idPrefix}-pw`)} disabled={disabled} />
      {method === "password_totp" ? (
        <TotpField
          id={`${idPrefix}-code`}
          label="Code de l’application d’authentification"
          hint="6 chiffres, affichés par votre application."
          value={code}
          onChange={onCode}
          error={fieldError(errors, `${idPrefix}-code`)}
          disabled={disabled}
        />
      ) : null}
    </fieldset>
  );
}

export function stepUpFieldErrors(idPrefix: string, method: StepUpMethod, password: string, code: string): FormError[] {
  const errs: FormError[] = [];
  if (!password) errs.push({ field: `${idPrefix}-pw`, message: "Saisissez votre mot de passe actuel." });
  if (method === "password_totp" && !TOTP_FORMAT.test(cleanTotp(code))) errs.push({ field: `${idPrefix}-code`, message: "Saisissez le code à 6 chiffres de votre application." });
  return errs;
}

export type StepUpOutcome = { ok: true; validUntil: string } | { ok: false; signedOut: boolean; message: string; field: "pw" | "code" | null };

/**
 * POST /api/v1/account/step-up. A proof is bound to THIS session, single use and valid
 * 10 minutes. An unknown outcome is reported as a failure to confirm (the following action
 * is then simply refused by the server if no proof exists): nothing is assumed.
 */
export async function confirmIdentity(method: StepUpMethod, password: string, code: string): Promise<StepUpOutcome> {
  const body = method === "password_totp" ? { password, totpCode: cleanTotp(code) } : { password };
  const r = await postJson("/api/v1/account/step-up", body, {}, stepUpResponse);
  if (r.ok) return { ok: true, validUntil: r.data.validUntil };
  if (r.network) return { ok: false, signedOut: false, message: NETWORK_ERROR, field: null };
  if (outcomeUnknown(r)) return { ok: false, signedOut: false, message: "La confirmation n’a pas pu être vérifiée. Réessayez dans un instant.", field: null };
  const c = r.problem?.code;
  if (r.status === 401 && c !== "step_up_failed") return { ok: false, signedOut: true, message: messageFor("unauthenticated"), field: null };
  if (c === "step_up_failed") return { ok: false, signedOut: false, message: messageFor(c), field: "pw" };
  if (c === "validation_failed") return { ok: false, signedOut: false, message: "Cette page n’est plus à jour. Rechargez-la puis réessayez.", field: null };
  return { ok: false, signedOut: false, message: messageFor(c), field: null };
}
