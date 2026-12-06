import type { Metadata } from "next";
import Link from "next/link";
import { ChildCards } from "@/components/children/ChildCards";
import { AppShell, householdLabel } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { FAMILY_COPY } from "@/components/v2/pilot-family/copy";
import { hasSameLevelSiblings, toCard } from "@/server/pages/children";
import { loadFamilyContext } from "@/server/pages/family";
import { listChildren } from "@/server/services/children";
import { pilotEntry } from "@/server/v2/pilot/family";
import { familyHref } from "@/shared/links";

export const metadata: Metadata = { title: "Mes enfants" };

export default async function ChildrenPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const {
    actor,
    household,
    households,
    data: loaded,
  } = await loadFamilyContext(
    // TEKA-V2-P05B: admission of the displayed household and the database read switches. No query while V2 is closed.
    async (a, tx, d) => ({ list: await listChildren(tx, a, d.displayed.id), v2: await pilotEntry(tx, d.displayed.id) }),
    undefined,
    { searchParams: await searchParams },
  );
  const data = loaded?.list;
  const owner = household.myRole === "owner";
  const all = data?.children ?? [];
  const active = all.filter((c) => c.archivedAt === null);
  const archivedCount = all.length - active.length;
  const hid = household.id;
  // TEKA-V2-P03 / P05B: one link to V2; nothing rendered when a gate or switch is off or the household is not admitted.
  const v2 = loaded?.v2 ?? null;
  const release = v2?.mode === "canonical";
  return (
    <AppShell current="enfants" email={actor.email} household={household} households={households}>
      <div className="page-head">
        <p className="eyebrow">
          <Icon name="home" />
          {householdLabel(household)}
        </p>
        <h1>Mes enfants</h1>
        <p className="lede">
          {owner ? "Les profils de votre foyer. Un enfant n’a pas de compte : c’est vous qui gérez son profil." : "Les profils qui vous ont été confiés dans ce foyer."}
        </p>
      </div>
      <div className="stack-lg">
        {owner || archivedCount > 0 ? (
          <div className="row">
            {owner ? (
              <Link className="btn btn-primary" href={familyHref("/app/enfants/ajouter", hid)}>
                <Icon name="plus" />
                Ajouter un enfant
              </Link>
            ) : null}
            {owner ? (
              <Link className="btn btn-secondary" href={familyHref("/app/foyer", hid)}>
                <Icon name="users" />
                Adultes et invitations
              </Link>
            ) : null}
            {archivedCount > 0 ? (
              <Link className="btn btn-secondary" href={familyHref("/app/enfants/archives", hid)}>
                <Icon name="archive" />
                Profils archivés ({archivedCount})
              </Link>
            ) : null}
          </div>
        ) : null}
        {active.length > 0 ? (
          <ChildCards cards={active.map(toCard)} canManage={owner} householdId={hid} />
        ) : (
          <section className="empty" aria-labelledby="empty-title">
            <span className="empty-icon">
              <Icon name="users" />
            </span>
            <h2 id="empty-title">{owner ? "Aucun profil d’enfant pour l’instant" : "Aucun profil ne vous a été confié"}</h2>
            <p>
              {owner
                ? "Ajoutez le profil d’un enfant pour commencer : un prénom d’usage, son niveau et, si vous le souhaitez, une date de début."
                : "Le propriétaire du foyer choisit les profils que vous pouvez voir. Aucun ne vous a encore été confié dans ce foyer."}
            </p>
            {owner ? (
              <Link className="btn btn-primary" href={familyHref("/app/enfants/ajouter", hid)}>
                Ajouter un enfant
              </Link>
            ) : null}
          </section>
        )}
        {v2 && active.length > 0 ? (
          <Notice tone="ochre" icon="sprout" role="note">
            <p>
              {release ? FAMILY_COPY.releaseLinkNote : FAMILY_COPY.childLinkNote}{" "}
              <Link href={familyHref("/app/pilote", hid)}>{release ? FAMILY_COPY.releaseLinkLabel : FAMILY_COPY.childLinkLabel}</Link>
            </p>
          </Notice>
        ) : null}
        {hasSameLevelSiblings(active) ? (
          <Notice tone="sage" icon="users" role="note">
            <p>
              <strong>Deux enfants dans la même classe ?</strong> Chacun a son propre profil, son historique, ses séances et ses
              observations. Rien n’est partagé entre leurs profils, et Teka ne les compare jamais.
            </p>
          </Notice>
        ) : null}
        <Notice tone="sage" role="note">
          <p>
            La séance du jour est dans <Link href={familyHref("/app/aujourdhui", hid)}>Aujourd’hui</Link>, et le suivi de chaque enfant dans sa page « Progression ». Aucun progrès n’est déduit : seules les séances faites et les observations datées sont comptées.
          </p>
        </Notice>
      </div>
    </AppShell>
  );
}
