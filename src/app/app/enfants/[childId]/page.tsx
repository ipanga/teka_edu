import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChildAvatar } from "@/components/children/ChildAvatar";
import { AppShell, householdLabel } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { enrollmentLine, startLabel } from "@/server/pages/children";
import { formatDateFr, loadFamilyContext } from "@/server/pages/family";
import { childClassesOf, classLabel, managedByV2Message, v1LevelSuperseded } from "@/server/services/child-class";
import { getChild, listChildren } from "@/server/services/children";
import { ENGLISH_STEP_LABEL } from "@/shared/contracts/children";
import { familyHref } from "@/shared/links";

export const metadata: Metadata = { title: "Profil d’enfant" };

/**
 * One child, authorised on the server against the child's OWN household (never the
 * displayed one). An unreadable child (unknown, other household, not granted) is the
 * same 404 « Profil introuvable » that names nobody and leaves the display unchanged.
 * Every link of the page names the child's household (correction R44): navigating on
 * from here keeps displaying it, without any background request.
 */
export default async function ChildProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ childId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { childId } = await params;
  const ctx = await loadFamilyContext(
    async (a, tx) => {
      const r = await getChild(tx, a, childId);
      if (r.kind !== "ok") return null;
      const siblings = await listChildren(tx, a, r.child.householdId);
      // TEKA-V2-P07B1 (TD-1): canonical classes (open V2 class first), read whether or not V2 is on.
      const classes = await childClassesOf(tx, r.child.householdId);
      return { child: r.child, classes, siblings: (siblings?.children ?? []).filter((c) => c.archivedAt === null || c.id === r.child.id) };
    },
    (d) => d?.child.householdId ?? null,
    { searchParams: await searchParams },
  );
  if (!ctx.data) notFound();
  const { child, siblings, classes } = ctx.data;
  // TEKA-V2-P07B: a V2 family's child page is the child's dashboard (V2 class, games, calendar, library, progress).
  if (ctx.mode === "v2" && child.archivedAt === null) redirect(familyHref(`/app/pilote/${child.id}`, child.householdId));
  const e = child.activeEnrollment;
  const labelOf = (c: { id: string; archivedAt: string | null; activeEnrollment: { level: string } | null }) =>
    classLabel(classes, { id: c.id, archived: c.archivedAt !== null, v1Level: c.activeEnrollment?.level ?? null });
  const v2 = classes.byChild.get(child.id) ?? null;
  const managed = v2 !== null && v1LevelSuperseded(v2, e?.level ?? null);
  const owner = child.access === "owner";
  const hid = child.householdId;
  return (
    <AppShell current="enfants" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      {ctx.aligned ? (
        <Notice tone="sage" icon="home" role="status">
          <p>
            Foyer affiché : <strong>{householdLabel(ctx.household)}</strong>, celui de ce profil.
          </p>
        </Notice>
      ) : null}
      <div className="page-head">
        <Link className="back-link" href={familyHref("/app", hid)}>
          <Icon name="back" />
          Mes enfants
        </Link>
        <div className="kid-head">
          <ChildAvatar name={child.preferredName} level={e?.level ?? null} archived={child.archivedAt !== null} size="lg" />
          <div>
            <h1>{child.preferredName}</h1>
            <p className="kid-id">
              {v2 ? `${labelOf(child)} · année ${v2.academicYearId}` : e ? `${labelOf(child)} · année ${e.academicYear}` : child.archivedAt && classes.v2Household ? labelOf(child) : "Sans inscription en cours"} · profil privé de votre foyer
            </p>
          </div>
        </div>
        {siblings.length > 1 ? (
          <nav aria-label="Changer d’enfant">
            <ul className="kid-nav">
              {siblings.map((s) => (
                <li key={s.id}>
                  <Link href={familyHref(`/app/enfants/${s.id}`, hid)} aria-current={s.id === child.id ? "page" : undefined}>
                    <ChildAvatar name={s.preferredName} level={s.activeEnrollment?.level ?? null} size="xs" />
                    {s.preferredName}
                    <span className="sr-only">, {labelOf(s)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </div>
      <div className="stack-lg manage-col">
        {child.archivedAt ? (
          <div className="banner" role="status">
            <p>
              <strong>Profil archivé le {formatDateFr(child.archivedAt)}.</strong> Il est en lecture seule. Son historique est conservé.
            </p>
            {owner ? (
              <Link className="btn btn-primary" href={familyHref(`/app/enfants/${child.id}/modifier`, hid)}>
                Restaurer le profil
              </Link>
            ) : null}
          </div>
        ) : null}
        {managed && v2 ? (
          <Notice tone="sage" icon="info" role="note">
            <p>{managedByV2Message(child.preferredName, v2.grade)}</p>
          </Notice>
        ) : null}
        <section className="card stack" aria-labelledby="enr-h">
          <h2 id="enr-h">Inscription</h2>
          {e ? (
            <dl className="kv-table">
              <dt>Classe</dt>
              <dd>{labelOf(child)}</dd>
              <dt>Année scolaire</dt>
              <dd>{e.academicYear}</dd>
              <dt>Début avec Teka</dt>
              <dd>{startLabel(e)}</dd>
              <dt>Inscription ouverte le</dt>
              <dd>{formatDateFr(e.openedAt)}</dd>
              {child.englishSupportStep ? (
                <>
                  <dt>Aide en anglais</dt>
                  <dd>{ENGLISH_STEP_LABEL[child.englishSupportStep]}</dd>
                </>
              ) : null}
            </dl>
          ) : (
            <p className="muted">Aucune inscription ouverte.</p>
          )}
        </section>
        <section className="card stack" aria-labelledby="prev-h">
          <h2 id="prev-h">Inscriptions précédentes</h2>
          {child.previousEnrollments.length > 0 ? (
            <ul className="history">
              {child.previousEnrollments.map((p) => (
                <li key={p.id}>
                  {/* TEKA-V2-P07B1 (TD-1): in a household that uses V2, a V1 level may be a placeholder: never shown as a class. */}
                  <span>{classes.v2Household ? `Inscription de l’ancienne version · ${p.academicYear}` : enrollmentLine(p)}</span>
                  <span className="small muted">
                    {formatDateFr(p.openedAt)} – {p.closedAt ? formatDateFr(p.closedAt) : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Aucune inscription précédente. Un changement de niveau gardera ici l’inscription close.</p>
          )}
        </section>
        <section className="card stack" aria-labelledby="sessions-h">
          <h2 id="sessions-h">Séances et suivi</h2>
          <p className="muted">
            La séance du jour, le calendrier de son niveau et la progression de {child.preferredName} : séances, activités faites et observations datées, avec leur historique complet.
          </p>
          <div className="row">
            <Link className="btn btn-primary" href={familyHref(`/app/aujourdhui?enfant=${child.id}`, hid)}>
              <Icon name="sun" />
              Aujourd’hui
            </Link>
            <Link className="btn btn-secondary" href={familyHref(`/app/enfants/${child.id}/progression`, hid)}>
              <Icon name="sprout" />
              Progression
            </Link>
            <Link className="btn btn-secondary" href={familyHref(`/app/calendrier?enfant=${child.id}`, hid)}>
              <Icon name="calendar" />
              Calendrier
            </Link>
          </div>
        </section>
        {owner ? (
          !child.archivedAt ? (
            <div className="row">
              <Link className="btn btn-primary" href={familyHref(`/app/enfants/${child.id}/modifier`, hid)}>
                <Icon name="edit" />
                Gérer le profil
              </Link>
            </div>
          ) : null
        ) : (
          <Notice tone="sage" icon="lock" role="note">
            <p>
              Ce profil vous a été confié en {child.access === "record" ? "lecture et enregistrement" : "lecture seule"}. Seul le propriétaire du
              foyer peut le modifier, changer son niveau ou l’archiver.
              {child.access === "record"
                ? " Vous pouvez enregistrer ses séances et ses observations ; le serveur vérifie votre accès à chaque enregistrement."
                : " Vous voyez ses séances et sa progression, sans pouvoir rien enregistrer."}
            </p>
          </Notice>
        )}
      </div>
    </AppShell>
  );
}
