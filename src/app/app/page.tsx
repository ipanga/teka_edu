import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { loadFamilyContext } from "@/server/pages/family";

export const metadata: Metadata = { title: "Mes enfants" };

export default async function ChildrenPage() {
  const { actor, household } = await loadFamilyContext();
  return (
    <AppShell current="enfants" email={actor.email} householdName={household.displayName}>
      <div className="page-head">
        <p className="eyebrow">
          <Icon name="home" />
          {household.displayName ?? "Mon foyer"}
        </p>
        <h1>Mes enfants</h1>
      </div>
      <section className="empty" aria-labelledby="empty-title">
        <span className="empty-icon">
          <Icon name="users" />
        </span>
        <h2 id="empty-title">Aucun profil d’enfant pour l’instant</h2>
        <p>
          L’ajout des profils d’enfants, les séances et le suivi de chaque enfant arrivent dans une prochaine version de Teka Edu. Votre
          foyer est prêt à les accueillir.
        </p>
        <Link className="btn btn-secondary" href="/app/foyer">
          Voir mon foyer
        </Link>
      </section>
    </AppShell>
  );
}
