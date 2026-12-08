"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { postJson } from "./api";
import { ClientForm } from "./ClientForm";
import { ResendVerification } from "./ResendVerification";
import { useFocusOnReveal } from "./useFocusOnReveal";
import { LegalDialogButton } from "@/components/legal/LegalDialogButton";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { CheckboxChoice, PasswordField, TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { checkPassword } from "@/shared/password-policy";
import { maskEmail, messageFor, NETWORK_ERROR, PASSWORD_MESSAGES } from "@/shared/i18n/fr";
import type { ReturnSuite } from "@/shared/links";
import { LEGAL_NOTICE_VERSION } from "@/shared/legal";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** `suite`: a fixed, allow-listed return target carried to the sign-in links. */
export function RegisterForm({ suite = null }: { suite?: ReturnSuite | null }) {
  const login = suite ? `/connexion?suite=${suite}` : "/connexion";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [adult, setAdult] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const headingRef = useFocusOnReveal<HTMLHeadingElement>(sentTo !== null, true);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: FormError[] = [];
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL.test(cleanEmail)) errs.push({ field: "reg-email", message: "Saisissez une adresse e-mail valide, par exemple nom@exemple.org." });
    const issues = checkPassword(password, { email: cleanEmail });
    if (issues[0]) errs.push({ field: "reg-pw", message: PASSWORD_MESSAGES[`password_${issues[0]}`] });
    if (!adult) errs.push({ field: "reg-adult", message: "Confirmez que vous êtes un adulte." });
    if (!privacy) errs.push({ field: "reg-privacy", message: "Confirmez avoir lu la politique de confidentialité et accepté l’hébergement hors de la RDC." });
    setAttempt((a) => a + 1);
    setErrors(errs);
    if (errs.length) return;

    setBusy(true);
    const r = await postJson<{ status: "accepted" }>("/api/v1/auth/sign-up/email", {
      email: cleanEmail,
      password,
      consent: { adult, privacy, transfer: privacy, version: LEGAL_NOTICE_VERSION },
    });
    setBusy(false);
    if (r.ok) {
      setPassword("");
      setSentTo(cleanEmail);
      return;
    }
    const code = r.problem?.code;
    const field = code?.startsWith("password_") ? "reg-pw" : "reg-email";
    setErrors([{ field, message: r.network ? NETWORK_ERROR : messageFor(code) }]);
    setAttempt((a) => a + 1);
  }

  if (sentTo) {
    return (
      <div className="auth-wrap">
        <div className="card state-card">
          <span className="icon-wrap">
            <Icon name="mail" />
          </span>
          <h1 ref={headingRef} tabIndex={-1}>
            Vérifiez votre boîte mail
          </h1>
          <p>
            Si cette adresse peut être utilisée, un e-mail de confirmation vient d’être envoyé à <strong>{maskEmail(sentTo)}</strong>. Le lien
            expire dans 24 heures et ne sert qu’une fois.
          </p>
          <p className="muted small">
            Vous avez déjà un compte avec cette adresse ? <Link href={login}>Se connecter</Link>
          </p>
          {suite === "invitation" ? (
            <p className="small">
              Après avoir confirmé votre adresse, <Link href={login}>connectez-vous</Link> : l’invitation reçue s’ouvrira. Si elle ne s’ouvre plus,
              cliquez de nouveau sur le lien de l’e-mail d’invitation.
            </p>
          ) : null}
          <p className="muted small">Dans cette version locale, les e-mails arrivent dans la boîte de test locale, jamais dans une vraie messagerie.</p>
          <div className="row">
            <ResendVerification email={sentTo} />
            <button type="button" className="btn btn-quiet" onClick={() => setSentTo(null)}>
              Modifier l’adresse
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <h1>Créer un compte parent</h1>
        <p className="muted">Un compte par adulte. Les enfants n’ont pas de compte : vous créerez leurs profils plus tard.</p>
        <ClientForm className="stack" noValidate onSubmit={(e) => void onSubmit(e)} aria-describedby="reg-intro">
          <ErrorSummary id="reg-sum" errors={errors} attempt={attempt} />
          <span id="reg-intro" className="sr-only">
            Tous les champs sont obligatoires.
          </span>
          <TextField
            id="reg-email"
            label="Adresse e-mail"
            type="email"
            autoComplete="email"
            inputMode="email"
            spellCheck={false}
            autoCapitalize="none"
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldError(errors, "reg-email")}
            disabled={busy}
          />
          <PasswordField
            id="reg-pw"
            label="Mot de passe"
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
            withRequirements
            email={email.trim().toLowerCase()}
            error={fieldError(errors, "reg-pw")}
            disabled={busy}
          />
          <fieldset className="stack">
            <legend className="sr-only">Engagements</legend>
            <CheckboxChoice id="reg-adult" checked={adult} onChange={setAdult} error={fieldError(errors, "reg-adult")} disabled={busy}>
              Je suis un adulte (parent ou responsable de l’enfant).
            </CheckboxChoice>
            <CheckboxChoice id="reg-privacy" checked={privacy} onChange={setPrivacy} error={fieldError(errors, "reg-privacy")} disabled={busy}>
              J’ai lu la politique de confidentialité et j’accepte que mes données et celles des enfants que j’ajoute soient hébergées au Canada et sauvegardées en France (OVHcloud), et transmises à Cloudflare et Resend, hors de la RDC, dans des pays qui peuvent ne pas offrir un niveau de protection équivalent.
            </CheckboxChoice>
            {/* TEKA-V2-P07B: a <div>, not a <p>: the buttons carry a <dialog>, which the HTML parser never keeps inside a
                <p> (it closes the paragraph first), so the server HTML did not match React's tree (React error 418). */}
            <div className="small">
              <LegalDialogButton doc="confidentialite">Lire la politique de confidentialité</LegalDialogButton>
              {" · "}
              <LegalDialogButton doc="conditions">Lire les conditions d’utilisation</LegalDialogButton>
            </div>
          </fieldset>
          <Button type="submit" size="lg" loading={busy} loadingLabel="Création du compte…">
            Créer mon compte
          </Button>
        </ClientForm>
      </div>
      <p className="small form-foot">
        Déjà inscrit·e ? <Link href={login}>Se connecter</Link>
      </p>
    </div>
  );
}
