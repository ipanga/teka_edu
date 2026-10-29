"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { postJson } from "./api";
import { ClientForm } from "./ClientForm";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { PasswordField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { checkPassword } from "@/shared/password-policy";
import { messageFor, NETWORK_ERROR, PASSWORD_MESSAGES } from "@/shared/i18n/fr";

type Phase = "loading" | "form" | "invalid" | "rate" | "done";

/**
 * The reset link lands here as /reinitialisation?token=... (after GET
 * /api/v1/auth/reset-password/:token). On arrival the token is moved into memory and
 * removed from the address bar; it is never stored in localStorage or sent elsewhere.
 */
export function ResetPasswordForm() {
  const [phase, setPhase] = useState<Phase>("loading");
  const tokenRef = useRef<string | null>(null);
  const arrivalReadRef = useRef(false);
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // Consume the arrival URL once per mounted component: Strict Mode replays this effect
    // after the token was stripped, and a second read would overwrite it with null.
    if (arrivalReadRef.current) return;
    arrivalReadRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");
    const error = params.get("error");
    window.history.replaceState(null, "", "/reinitialisation");
    tokenRef.current = token && /^[A-Za-z0-9_-]{8,256}$/.test(token) ? token : null;
    // Reading the address bar once on arrival is an external-system sync.
    setPhase(error === "RATE_LIMITED" ? "rate" : tokenRef.current && !error ? "form" : "invalid");
  }, []);

  useEffect(() => {
    if (phase !== "form" && phase !== "loading") headingRef.current?.focus();
  }, [phase]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setAttempt((a) => a + 1);
    const issues = checkPassword(password);
    if (issues[0]) {
      setErrors([{ field: "rs-pw", message: PASSWORD_MESSAGES[`password_${issues[0]}`] }]);
      return;
    }
    setErrors([]);
    setBusy(true);
    const r = await postJson("/api/v1/auth/reset-password", { newPassword: password, token: tokenRef.current });
    setBusy(false);
    if (r.ok) {
      tokenRef.current = null;
      setPassword("");
      setPhase("done");
      return;
    }
    const code = r.problem?.code;
    if (code === "reset_token_invalid") {
      tokenRef.current = null;
      setPhase("invalid");
      return;
    }
    setErrors([{ field: "rs-pw", message: r.network ? NETWORK_ERROR : messageFor(code) }]);
  }

  if (phase === "loading") {
    return (
      <div className="auth-wrap">
        <div className="card auth-card" role="status" aria-busy="true">
          <p className="muted">Vérification du lien…</p>
        </div>
      </div>
    );
  }

  if (phase === "invalid" || phase === "rate" || phase === "done") {
    const content = {
      invalid: {
        kind: "warn",
        icon: "clock" as const,
        title: "Ce lien n’est plus valable",
        text: "Les liens de réinitialisation expirent après 30 minutes et ne servent qu’une fois. Si vous n’avez pas changé votre mot de passe vous-même, demandez un nouveau lien.",
        href: "/mot-de-passe-oublie",
        label: "Demander un nouveau lien",
      },
      rate: {
        kind: "warn",
        icon: "clock" as const,
        title: "Trop de tentatives",
        text: "Pour protéger les comptes, patientez une minute puis ouvrez à nouveau le lien reçu par e-mail.",
        href: "/mot-de-passe-oublie",
        label: "Demander un nouveau lien",
      },
      done: {
        kind: "",
        icon: "checkCircle" as const,
        title: "Mot de passe modifié",
        text: "Toutes vos sessions ont été fermées, y compris sur vos autres appareils.",
        href: "/connexion",
        label: "Se connecter",
      },
    }[phase];
    return (
      <div className="auth-wrap">
        <div className={`card state-card ${content.kind}`.trim()}>
          <span className="icon-wrap">
            <Icon name={content.icon} />
          </span>
          <h1 ref={headingRef} tabIndex={-1}>
            {content.title}
          </h1>
          <p>{content.text}</p>
          <div className="row">
            <Link className="btn btn-primary" href={content.href}>
              {content.label}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <h1>Choisir un nouveau mot de passe</h1>
        <ClientForm className="stack" noValidate onSubmit={(e) => void onSubmit(e)}>
          <ErrorSummary id="rs-sum" errors={errors} attempt={attempt} />
          <PasswordField
            id="rs-pw"
            label="Nouveau mot de passe"
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
            withRequirements
            error={fieldError(errors, "rs-pw")}
            disabled={busy}
          />
          <p className="small muted">Après le changement, toutes vos sessions seront fermées.</p>
          <Button type="submit" size="lg" loading={busy} loadingLabel="Enregistrement…">
            Enregistrer le mot de passe
          </Button>
        </ClientForm>
      </div>
    </div>
  );
}
