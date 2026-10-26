import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/shell/AppShell";
import { SignOutButton } from "@/components/shell/SignOutButton";
import { Notice } from "@/components/ui/Notice";
import { formatDateTimeFr, loadFamilyContext } from "@/server/pages/family";

export const metadata: Metadata = { title: "Mon compte" };

export default async function AccountPage() {
  const { actor, household } = await loadFamilyContext();
  return (
    <AppShell current="compte" email={actor.email} householdName={household.displayName}>
      <div className="page-head">
        <h1>Mon compte</h1>
      </div>
      <div className="stack-lg">
        <section className="card stack" aria-labelledby="acc-id">
          <h2 id="acc-id">Identité du compte</h2>
          <dl className="kv-table">
            <dt>Adresse e-mail</dt>
            <dd>{actor.email}</dd>
            <dt>Adresse confirmée</dt>
            <dd>Oui</dd>
            <dt>Session ouverte jusqu’au</dt>
            <dd>{formatDateTimeFr(actor.sessionExpiresAt)} (prolongée tant que vous utilisez Teka Edu)</dd>
          </dl>
          <div className="row">
            <SignOutButton variant="secondary" />
          </div>
        </section>
        <Notice tone="sage" role="note">
          <p>
            La modification du mot de passe depuis votre espace, la liste des appareils connectés et la suppression du compte arriveront plus
            tard. En attendant, <Link href="/mot-de-passe-oublie">« Mot de passe oublié »</Link> permet de choisir un nouveau mot de passe ;
            toutes vos sessions sont alors fermées.
          </p>
        </Notice>
      </div>
    </AppShell>
  );
}
