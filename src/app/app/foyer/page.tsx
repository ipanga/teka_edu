import type { Metadata } from "next";
import { AppShell } from "@/components/shell/AppShell";
import { Notice } from "@/components/ui/Notice";
import { formatDateFr, loadFamilyContext } from "@/server/pages/family";

export const metadata: Metadata = { title: "Mon foyer" };

export default async function HouseholdPage() {
  const { actor, household } = await loadFamilyContext();
  return (
    <AppShell current="foyer" email={actor.email} householdName={household.displayName}>
      <div className="page-head">
        <h1>Mon foyer</h1>
        <p className="lede">Un espace privé : seuls les adultes membres du foyer y ont accès.</p>
      </div>
      <div className="stack-lg">
        <section className="card stack" aria-labelledby="hh-details">
          <h2 id="hh-details">Informations</h2>
          <dl className="kv-table">
            <dt>Nom du foyer</dt>
            <dd>{household.displayName ?? "Sans nom"}</dd>
            <dt>Votre rôle</dt>
            <dd>{household.myRole === "owner" ? "Propriétaire" : "Aidant·e"}</dd>
            <dt>Créé le</dt>
            <dd>{formatDateFr(household.createdAt)}</dd>
            <dt>Adultes</dt>
            <dd>Vous seul·e pour l’instant</dd>
          </dl>
        </section>
        <Notice tone="sage" role="note">
          <p>L’invitation d’un autre adulte (parent, grand-parent, personne qui garde les enfants) et le choix des enfants qu’il ou elle peut voir arriveront plus tard.</p>
        </Notice>
      </div>
    </AppShell>
  );
}
