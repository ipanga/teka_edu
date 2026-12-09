"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { postJson } from "./api";
import { ClientForm } from "./ClientForm";
import { ResendVerification } from "./ResendVerification";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { PasswordField, TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { signInResponse } from "@/shared/contracts/auth";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";
import { RETURN_SUITES, type ReturnSuite } from "@/shared/links";
import { mfaStepPath, safeReturnPath } from "@/shared/return-to";

const UNREADABLE_SIGN_IN =
  "La réponse du serveur n’a pas pu être lue : la connexion a peut-être abouti. Rechargez la page ; si vous n’êtes pas connecté·e, saisissez de nouveau votre mot de passe.";

export type LoginNotice = { tone: "ochre" | "danger"; text: string } | null;

/**
 * `suite`: a fixed, allow-listed return target (never a URL from the request). `retour` (Workstream A): the
 * server-validated PATH of an interrupted editorial page, validated again here (src/shared/return-to.ts); `suite`
 * wins when both exist.
 */
export function LoginForm({ notice, suite = null, retour = null }: { notice: LoginNotice; suite?: ReturnSuite | null; retour?: string | null }) {
  const back = suite ? null : safeReturnPath(retour);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [staffBlocked, setStaffBlocked] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: FormError[] = [];
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) errs.push({ field: "login-email", message: "Saisissez votre adresse e-mail." });
    if (!password) errs.push({ field: "login-pw", message: "Saisissez votre mot de passe." });
    setAttempt((a) => a + 1);
    setErrors(errs);
    setUnverifiedEmail(null);
    setStaffBlocked(false);
    if (errs.length) return;

    setBusy(true);
    const r = await postJson("/api/v1/auth/sign-in/email", { email: cleanEmail, password }, {}, signInResponse);
    setPassword("");
    if (r.ok) {
      // Full navigation: the server resolves the session and the household again. With a
      // second factor, NO session exists yet: only the limited challenge cookie, read by the
      // MFA page (the fixed return target travels with it, never a URL from the request).
      if (r.data.status === "signed_in") window.location.assign(suite ? RETURN_SUITES[suite] : (back ?? "/app"));
      else window.location.assign(suite ? `/connexion/deux-etapes?suite=${suite}` : mfaStepPath(back));
      return;
    }
    setBusy(false);
    if (r.unusable) {
      // A success status without a usable answer: a session or a challenge may exist.
      setErrors([{ field: "login-email", message: UNREADABLE_SIGN_IN }]);
      setAttempt((a) => a + 1);
      return;
    }
    const code = r.problem?.code;
    if (code === "email_unverified") {
      setUnverifiedEmail(cleanEmail);
      setErrors([]);
      return;
    }
    if (code === "staff_access_disabled") {
      setStaffBlocked(true);
      setErrors([]);
      return;
    }
    setErrors([{ field: "login-email", message: r.network ? NETWORK_ERROR : messageFor(code) }]);
    setAttempt((a) => a + 1);
  }

  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <h1>Se connecter</h1>
        {notice ? (
          <Notice tone={notice.tone} icon={notice.tone === "danger" ? "alert" : "info"} role={notice.tone === "danger" ? "alert" : "status"}>
            <p>{notice.text}</p>
          </Notice>
        ) : null}
        {unverifiedEmail ? (
          <Notice tone="ochre" role="alert">
            <p>{messageFor("email_unverified")}</p>
            <ResendVerification email={unverifiedEmail} label="Renvoyer le lien de confirmation" />
          </Notice>
        ) : null}
        {staffBlocked ? (
          <Notice tone="ochre" icon="shield" role="alert">
            <p>{messageFor("staff_access_disabled")}</p>
          </Notice>
        ) : null}
        <ClientForm className="stack" noValidate onSubmit={(e) => void onSubmit(e)}>
          <ErrorSummary id="login-sum" errors={errors} attempt={attempt} />
          <TextField
            id="login-email"
            label="Adresse e-mail"
            type="email"
            autoComplete="username"
            inputMode="email"
            spellCheck={false}
            autoCapitalize="none"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldError(errors, "login-email")}
            disabled={busy}
          />
          <PasswordField
            id="login-pw"
            label="Mot de passe"
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
            error={fieldError(errors, "login-pw")}
            disabled={busy}
          />
          <p>
            <Link className="solo-link" href="/mot-de-passe-oublie">Mot de passe oublié ?</Link>
          </p>
          <Button type="submit" size="lg" loading={busy} loadingLabel="Connexion…">
            Se connecter
          </Button>
        </ClientForm>
      </div>
      <p className="small form-foot">
        Pas encore de compte ? <Link href={suite ? `/inscription?suite=${suite}` : "/inscription"}>Créer un compte parent</Link>
      </p>
    </div>
  );
}
