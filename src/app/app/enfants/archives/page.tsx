import type { Metadata } from "next";
import Link from "next/link";
import { ChildAvatar } from "@/components/children/ChildAvatar";
import { RestoreChildButton } from "@/components/children/RestoreChildButton";
import { AppShell, householdLabel } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { toCard } from "@/server/pages/children";
import { loadFamilyContext } from "@/server/pages/family";
import { childClassesOf } from "@/server/services/child-class";
import { listChildren } from "@/server/services/children";
import { familyHref } from "@/shared/links";

export const metadata: Metadata = { title: "Profils archivés" };

export default async function ArchivedChildrenPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor, household, households, data } = await loadFamilyContext(
    async (a, tx, d) => {
      const list = await listChildren(tx, a, d.displayed.id);
      return list ? { ...list, classes: await childClassesOf(tx, d.displayed.id) } : null;
    },
    undefined, { searchParams: await searchParams });
  const owner = household.myRole === "owner";
  const archived = (data?.children ?? []).filter((c) => c.archivedAt !== null);
  return (
    <AppShell current="enfants" email={actor.email} household={household} households={households}>
      <div className="page-head">
        <Link className="back-link" href={familyHref("/app", household.id)}>
          <Icon name="back" />
          Mes enfants
        </Link>
        <p className="eyebrow">
          <Icon name="home" />
          {householdLabel(household)}
        </p>
        <h1>Profils archivés</h1>
        <p className="lede">
          Un profil archivé est en lecture seule et n’apparaît plus dans « Mes enfants ». Son historique est conservé. L’archivage se défait ; ce
          n’est pas une suppression.
        </p>
      </div>
      {archived.length > 0 ? (
        <div className="kid-grid">
          {archived.map((c) => {
            const card = toCard(c, data!.classes);
            return (
              <article key={c.id} className="card kid-card" aria-labelledby={`a-${c.id}`}>
                <div className="kid-head">
                  <ChildAvatar name={card.name} level={card.level} archived />
                  <div>
                    <h2 id={`a-${c.id}`}>{card.name}</h2>
                    <p className="kid-id">
                      {card.levelLabel} · {card.yearLabel}
                    </p>
                  </div>
                </div>
                <dl className="kv-table">
                  <dt>Archivé le</dt>
                  <dd>{card.archivedLabel}</dd>
                </dl>
                <div className="row">
                  <Link className="btn btn-quiet" href={familyHref(`/app/enfants/${c.id}`, household.id)}>
                    Historique<span className="sr-only"> de {card.name}</span>
                  </Link>
                  {owner ? <RestoreChildButton childId={c.id} name={card.name} version={c.version} /> : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <section className="empty" aria-labelledby="arch-empty">
          <span className="empty-icon">
            <Icon name="archive" />
          </span>
          <h2 id="arch-empty">Aucun profil archivé</h2>
          <p>Les profils que vous archivez apparaîtront ici, avec la possibilité de les restaurer.</p>
        </section>
      )}
    </AppShell>
  );
}
