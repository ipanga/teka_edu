/**
 * « Mes enfants » (Phase 3B, moved here from /app by TEKA-V2-P07B so that /app and /app/enfants share it).
 * V1 family (family-mode "v1", every production household while V2 is off): exactly the V1 page.
 * V2 family: /app opens « Qui joue aujourd'hui ? » instead (entry "app"); /app/enfants lists the children with their V2
 * class (never the V1 level, which knows no Moyenne section) and the V2 actions (play, calendar, library, progress).
 */
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChildCards } from "@/components/children/ChildCards";
import { V2ChildCards } from "@/components/children/V2ChildCards";
import { AppShell, householdLabel } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { FAMILY_COPY } from "@/components/v2/pilot-family/copy";
import { hasSameLevelSiblings, toCard } from "@/server/pages/children";
import { loadFamilyContext } from "@/server/pages/family";
import { childClassesOf, NO_CLASSES } from "@/server/services/child-class";
import { listChildren } from "@/server/services/children";
import { familyHref } from "@/shared/links";

export const childrenMetadata: Metadata = { title: "Mes enfants" };

export async function ChildrenOverview({ searchParams, entry }: { searchParams: Record<string, string | string[] | undefined>; entry: "app" | "enfants" }) {
  const {
    actor,
    household,
    households,
    data: loaded,
    mode,
  } = await loadFamilyContext(
    // TEKA-V2-P05B: admission of the displayed household and the database read switches. No query while V2 is closed.
    // TEKA-V2-P07B: the V2 classes of the children (empty unless the household is admitted).
    async (a, tx, d) => {
      const list = await listChildren(tx, a, d.displayed.id);
      // TEKA-V2-P07B1 (TD-1): the canonical classes, read whether or not V2 is on (a V1 fallback never shows a V2
      // Moyenne section child as Petite section).
      const classes = await childClassesOf(tx, d.displayed.id);
      if (!(await import("@/server/v2/feature")).canUseV2()) return { list, classes, v2: null, grades: new Map<string, "PS" | "MS" | "GS">() };
      const { pilotEntry, pilotGradesOf } = await import("@/server/v2/pilot/family");
      return { list, classes, v2: await pilotEntry(tx, d.displayed.id), grades: await pilotGradesOf(tx, d.displayed.id) };
    },
    undefined,
    { searchParams },
  );
  const hid = household.id;
  if (mode === "v2" && entry === "app") redirect(familyHref("/app/pilote", hid));

  const data = loaded?.list;
  const owner = household.myRole === "owner";
  const all = data?.children ?? [];
  const active = all.filter((c) => c.archivedAt === null);
  const archivedCount = all.length - active.length;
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
        {owner || archivedCount > 0 || v2 ? (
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
            ) : v2 ? (
              // TEKA-V2-P07B review MINOR-4: « Mon foyer » is not in the V2 phone tab bar; every adult reaches it here
              // (the row itself renders for every V2 household, 2nd review MINOR-C).
              <Link className="btn btn-secondary" href={familyHref("/app/foyer", hid)}>
                <Icon name="home" />
                Mon foyer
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
        {active.length > 0 && mode === "v2" ? (
          <V2ChildCards
            householdId={hid}
            canManage={owner}
            cards={active.map((c) => ({ id: c.id, name: c.preferredName, grade: loaded?.grades.get(c.id) ?? null }))}
          />
        ) : active.length > 0 ? (
          <ChildCards cards={active.map((c) => toCard(c, loaded?.classes ?? NO_CLASSES))} canManage={owner} householdId={hid} />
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
        {v2 && mode !== "v2" && active.length > 0 ? (
          <Notice tone="ochre" icon="sprout" role="note">
            <p>
              {release ? FAMILY_COPY.releaseLinkNote : FAMILY_COPY.childLinkNote}{" "}
              <Link href={familyHref("/app/pilote", hid)}>{release ? FAMILY_COPY.releaseLinkLabel : FAMILY_COPY.childLinkLabel}</Link>
            </p>
          </Notice>
        ) : null}
        {mode === "v2" ? null : hasSameLevelSiblings(active, loaded?.classes) ? (
          <Notice tone="sage" icon="users" role="note">
            <p>
              <strong>Deux enfants dans la même classe ?</strong> Chacun a son propre profil, son historique, ses séances et ses
              observations. Rien n’est partagé entre leurs profils, et Teka ne les compare jamais.
            </p>
          </Notice>
        ) : null}
        {mode === "v2" ? (
          <Notice tone="sage" icon="users" role="note">
            <p>
              Chaque enfant a son propre profil, sa classe, ses jeux et son suivi. Rien n’est partagé entre leurs profils, et Teka ne
              compare jamais les enfants.
            </p>
          </Notice>
        ) : (
        <Notice tone="sage" role="note">
          <p>
            La séance du jour est dans <Link href={familyHref("/app/aujourdhui", hid)}>Aujourd’hui</Link>, et le suivi de chaque enfant dans sa page « Progression ». Aucun progrès n’est déduit : seules les séances faites et les observations datées sont comptées.
          </p>
        </Notice>
        )}
      </div>
    </AppShell>
  );
}
