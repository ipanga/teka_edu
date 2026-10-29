"use client";

import { useState, type FormEvent } from "react";
import { outcomeUnknown, postJson } from "@/components/forms/api";
import { ClientForm } from "@/components/forms/ClientForm";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { PasswordField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import type { AccountSecurityView } from "@/shared/contracts/account";
import { passwordChangedResponse } from "@/shared/contracts/auth";
import { messageFor, NETWORK_ERROR, PASSWORD_MESSAGES } from "@/shared/i18n/fr";
import { passwordChecklist } from "@/shared/password-policy";
import { loadAccount } from "./load";
import { cleanTotp, TOTP_FORMAT } from "./format";
import { confirmIdentity, TotpField } from "./StepUp";

type Note = { tone: "sage" | "ochre" | "danger"; text: string; signIn?: boolean };

/**
 * Password change (wrapped native route): the current password is the proof for a parent;
 * an adult with a second factor or a staff role first confirms with password + code
 * (step-up of THIS session). On success every session of the adult is closed, the old
 * current one included, and this browser receives ONE new session. Inputs are cleared as
 * soon as the request leaves; a lost answer is reconciled by reading the account again,
 * never by re-sending.
 */
export function PasswordSection({
  security,
  email,
  reload,
  onSignedOut,
}: {
  security: AccountSecurityView;
  email: string;
  reload: () => Promise<unknown>;
  onSignedOut: () => void;
}) {
  const needsCode = security.stepUp.required === "password_totp";
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");
  const [next, setNext] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

  function fail(errs: FormError[]) {
    setErrors(errs);
    setAttempt((a) => a + 1);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setNote(null);
    const errs: FormError[] = [];
    if (!current) errs.push({ field: "cpw-cur", message: "Saisissez votre mot de passe actuel." });
    if (needsCode && !TOTP_FORMAT.test(cleanTotp(code))) errs.push({ field: "cpw-code", message: "Saisissez le code à 6 chiffres de votre application." });
    const c = passwordChecklist(next, email);
    if (!c.min) errs.push({ field: "cpw-new", message: PASSWORD_MESSAGES.password_too_short });
    else if (!c.max) errs.push({ field: "cpw-new", message: PASSWORD_MESSAGES.password_too_long });
    else if (!c.notBlank) errs.push({ field: "cpw-new", message: PASSWORD_MESSAGES.password_blank });
    else if (!c.notCommon) errs.push({ field: "cpw-new", message: PASSWORD_MESSAGES.password_blocklisted });
    fail(errs);
    if (errs.length) return;

    const currentPassword = current;
    const newPassword = next;
    const totp = code;
    // Submitted secrets leave the inputs at once (kept only for this request).
    setCurrent("");
    setCode("");
    setNext("");
    setBusy(true);

    if (needsCode) {
      const proof = await confirmIdentity("password_totp", currentPassword, totp);
      if (!proof.ok) {
        setBusy(false);
        if (proof.signedOut) return onSignedOut();
        if (proof.field) return fail([{ field: "cpw-cur", message: proof.message }]);
        setNote({ tone: "danger", text: proof.message });
        return;
      }
    }

    const r = await postJson("/api/v1/auth/change-password", { currentPassword, newPassword }, {}, passwordChangedResponse);
    if (r.ok) {
      await reload();
      setBusy(false);
      setNote({
        tone: "sage",
        text: "Mot de passe modifié. Vos autres sessions ont été fermées ; cet appareil reste connecté avec une nouvelle session.",
      });
      return;
    }
    if (outcomeUnknown(r)) {
      // The change may have committed: the old session is then gone and the new one may
      // not have arrived. Read the account again to say what can be known.
      const check = await loadAccount();
      setBusy(false);
      if (check.kind === "signed_out") {
        setNote({
          tone: "ochre",
          signIn: true,
          text: "La réponse n’est pas arrivée et cet appareil n’est plus connecté : le mot de passe a peut-être été modifié. Reconnectez-vous avec le nouveau mot de passe ; s’il est refusé, utilisez l’ancien.",
        });
        return;
      }
      if (check.kind === "ok") await reload();
      setNote({
        tone: "ochre",
        text: `${r.network ? NETWORK_ERROR : "La réponse n’a pas pu être lue."} Le changement du mot de passe n’a pas pu être confirmé. Il a peut-être été effectué, et la connexion de cet appareil peut avoir changé. Déconnectez-vous puis reconnectez-vous avec le nouveau mot de passe pour vérifier ; s’il est refusé, utilisez l’ancien.`,
      });
      return;
    }
    setBusy(false);
    const codeName = r.problem?.code;
    if (r.status === 401) return onSignedOut();
    if (codeName === "current_password_invalid") return fail([{ field: "cpw-cur", message: messageFor(codeName) }]);
    if (codeName && codeName in PASSWORD_MESSAGES) return fail([{ field: "cpw-new", message: messageFor(codeName) }]);
    if (codeName === "step_up_required") {
      setNote({ tone: "ochre", text: "La confirmation de votre identité a expiré. Saisissez de nouveau votre mot de passe actuel et un nouveau code." });
      return;
    }
    setNote({ tone: "danger", text: messageFor(codeName) });
  }

  return (
    <ClientForm className="stack" noValidate onSubmit={(e) => void onSubmit(e)} aria-labelledby="h-cpw">
      <h3 id="h-cpw">Changer le mot de passe</h3>
      <p className="small muted">Après le changement, toutes vos autres sessions sont fermées, sur tous vos appareils.</p>
      <ErrorSummary id="cpw-sum" errors={errors} attempt={attempt} />
      <PasswordField id="cpw-cur" label="Mot de passe actuel" autoComplete="current-password" value={current} onChange={setCurrent} error={fieldError(errors, "cpw-cur")} disabled={busy} />
      {needsCode ? (
        <TotpField
          id="cpw-code"
          label="Code de l’application d’authentification"
          hint="Ce compte utilise la vérification en deux étapes : 6 chiffres, affichés par votre application."
          value={code}
          onChange={setCode}
          error={fieldError(errors, "cpw-code")}
          disabled={busy}
        />
      ) : null}
      <PasswordField id="cpw-new" label="Nouveau mot de passe" autoComplete="new-password" value={next} onChange={setNext} error={fieldError(errors, "cpw-new")} withRequirements email={email} disabled={busy} />
      {note ? (
        <Notice tone={note.tone} icon={note.tone === "sage" ? "checkCircle" : "alert"} role={note.tone === "sage" ? "status" : "alert"}>
          <p>{note.text}</p>
          {note.signIn ? (
            <p>
              <a href="/connexion">Se reconnecter</a>
            </p>
          ) : null}
        </Notice>
      ) : null}
      <div className="row">
        <Button type="submit" loading={busy} loadingLabel="Modification…">
          Changer le mot de passe
        </Button>
      </div>
    </ClientForm>
  );
}
