import type { Metadata } from "next";
import Link from "next/link";
import { EmailRequestForm } from "@/components/forms/EmailRequestForm";

export const metadata: Metadata = { title: "Mot de passe oublié" };

export default function ForgotPasswordPage() {
  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <h1>Mot de passe oublié</h1>
        <p className="muted">
          Indiquez l’adresse de votre compte. Le lien vous permettra de choisir un nouveau mot de passe ; personne d’autre, pas même l’équipe
          Teka, ne le choisit à votre place.
        </p>
        <EmailRequestForm
          id="fg"
          endpoint="/api/v1/auth/request-password-reset"
          submitLabel="Recevoir le lien"
          confirmation="Si un compte existe pour cette adresse, un lien de réinitialisation vient d’être envoyé. Il expire dans 30 minutes et ne sert qu’une fois."
        />
      </div>
      <p className="small form-foot">
        <Link className="solo-link" href="/connexion">Retour à la connexion</Link>
      </p>
    </div>
  );
}
