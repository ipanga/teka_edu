import type { Metadata } from "next";
import Link from "next/link";
import { EmailRequestForm } from "@/components/forms/EmailRequestForm";
import { StateCard } from "@/components/ui/StateCard";

export const metadata: Metadata = { title: "Confirmation de l’adresse" };

const RESEND_CONFIRMATION = "Si cette adresse peut être utilisée, un nouveau lien de confirmation vient d’être envoyé. Il expire dans 24 heures et ne sert qu’une fois.";

/**
 * Landing page of the verification link. The link itself is handled server-side by
 * GET /api/v1/auth/verify-email, which redirects here with a state (never a token).
 * This page grants nothing: signing in still requires a verified address server-side.
 */
export default async function VerificationPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : "";
  const etat = typeof sp.etat === "string" ? sp.etat : "";

  if (error === "TOKEN_EXPIRED") {
    return (
      <StateCard kind="warn" icon="clock" title="Ce lien a expiré">
        <p>Les liens de confirmation sont valables 24 heures. Demandez-en un nouveau : l’ancien ne fonctionnera plus.</p>
        <EmailRequestForm id="rv" endpoint="/api/v1/auth/send-verification-email" submitLabel="Recevoir un nouveau lien" confirmation={RESEND_CONFIRMATION} />
      </StateCard>
    );
  }
  if (etat === "utilise") {
    return (
      <StateCard
        kind="warn"
        icon="info"
        title="Ce lien a déjà servi"
        actions={
          <Link className="btn btn-primary" href="/connexion">
            Se connecter
          </Link>
        }
      >
        <p>Chaque lien ne fonctionne qu’une fois. Votre adresse est probablement déjà confirmée : connectez-vous. Sinon, vous pourrez demander un nouveau lien.</p>
      </StateCard>
    );
  }
  if (error || etat === "invalide") {
    return (
      <StateCard kind="bad" icon="alert" title="Lien non valable">
        <p>Ce lien est incomplet ou n’existe pas. Copiez-le en entier depuis l’e-mail, ou demandez un nouveau lien.</p>
        <EmailRequestForm id="rv" endpoint="/api/v1/auth/send-verification-email" submitLabel="Recevoir un nouveau lien" confirmation={RESEND_CONFIRMATION} />
      </StateCard>
    );
  }
  if (etat === "trop-de-tentatives") {
    return (
      <StateCard kind="warn" icon="clock" title="Trop de tentatives">
        <p>Pour protéger les comptes, patientez une minute puis ouvrez à nouveau le lien reçu par e-mail.</p>
      </StateCard>
    );
  }
  if (etat === "confirme") {
    return (
      <StateCard
        icon="checkCircle"
        title="Adresse confirmée"
        actions={
          <Link className="btn btn-primary" href="/connexion">
            Se connecter
          </Link>
        }
      >
        <p>Merci. Votre compte est actif. Connectez-vous, puis créez l’espace de votre famille.</p>
        <p className="small">
          Vous avez reçu une invitation à rejoindre un foyer ? <Link href="/connexion?suite=invitation">Connectez-vous pour l’ouvrir</Link>.
        </p>
      </StateCard>
    );
  }
  return (
    <StateCard icon="mail" title="Vérifiez votre boîte mail">
      <p>Ouvrez le lien de confirmation reçu par e-mail. Il expire dans 24 heures et ne sert qu’une fois.</p>
      <p className="muted small">Vous n’avez rien reçu ? Demandez un nouveau lien :</p>
      <EmailRequestForm id="rv" endpoint="/api/v1/auth/send-verification-email" submitLabel="Recevoir un nouveau lien" confirmation={RESEND_CONFIRMATION} />
    </StateCard>
  );
}
