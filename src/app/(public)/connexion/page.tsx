import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm, type LoginNotice } from "@/components/forms/LoginForm";
import { StateCard } from "@/components/ui/StateCard";
import { messageFor } from "@/shared/i18n/fr";
import { returnSuite } from "@/shared/links";
import { safeReturnPath } from "@/shared/return-to";

export const metadata: Metadata = { title: "Se connecter" };

const NOTICES: Record<string, LoginNotice> = {
  "connexion-requise": { tone: "ochre", text: "Connectez-vous pour accéder à cet espace." },
  "session-expiree": { tone: "ochre", text: "Votre session a expiré. Reconnectez-vous pour continuer ; ce que vous aviez enregistré est conservé." },
  "mot-de-passe-modifie": { tone: "ochre", text: "Votre mot de passe a été modifié et toutes vos sessions ont été fermées. Connectez-vous avec le nouveau mot de passe." },
  "non-verifie": { tone: "ochre", text: messageFor("email_unverified") },
  suspendu: { tone: "danger", text: messageFor("account_suspended") },
  "acces-personnel": { tone: "ochre", text: messageFor("staff_access_disabled") },
  // Phase 3B.3: after an MFA activation or replacement no session exists (by design).
  "deux-etapes-activee": {
    tone: "ochre",
    text: "La vérification en deux étapes est activée et vos sessions ont été fermées. Connectez-vous avec votre mot de passe, puis avec un nouveau code de l’application : si le code affiché est celui que vous venez d’utiliser, attendez le suivant. Un code de récupération ne remplace pas ce code : il sert seulement à enregistrer une nouvelle application si vous perdez votre téléphone.",
  },
  "deux-etapes-remplacee": {
    tone: "ochre",
    text: "Votre nouvelle application d’authentification est enregistrée et vos sessions ont été fermées. Connectez-vous avec votre mot de passe, puis avec un nouveau code : si le code affiché est celui que vous venez d’utiliser, attendez le suivant.",
  },
  "verification-expiree": { tone: "ochre", text: messageFor("mfa_challenge_invalid") },
  "sessions-fermees": { tone: "ochre", text: "Vos sessions ont été fermées, y compris sur cet appareil. Reconnectez-vous pour continuer." },
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const etat = typeof sp.etat === "string" ? sp.etat : "";
  // Fixed allowlist (src/shared/links.ts): only "invitation" is honoured.
  const suite = returnSuite(sp.suite);
  if (etat === "deconnecte") {
    return (
      <StateCard
        icon="logout"
        title="Vous êtes déconnecté·e"
        actions={
          <>
            <Link className="btn btn-primary" href="/connexion">
              Se reconnecter
            </Link>
            <Link className="btn btn-quiet" href="/">
              Accueil
            </Link>
          </>
        }
      >
        <p>Votre session est fermée et les informations de votre foyer ont été retirées de cet onglet. Sur un appareil partagé, fermez aussi le navigateur.</p>
      </StateCard>
    );
  }
  // Workstream A: the validated return PATH of an interrupted editorial page (src/shared/return-to.ts). This page
  // itself performs NO session lookup (integration review); its public shell only reads the "public_status" header
  // status, so viewing or prefetching it never counts as staff activity.
  const retour = suite ? null : safeReturnPath(sp.retour);
  const notice: LoginNotice =
    NOTICES[etat] ??
    (suite === "invitation" ? { tone: "ochre", text: "Connectez-vous avec l’adresse e-mail qui a reçu l’invitation : vous reviendrez ensuite à l’invitation." } : null);
  return <LoginForm notice={notice} suite={suite} retour={retour} />;
}
