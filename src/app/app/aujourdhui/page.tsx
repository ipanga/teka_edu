import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChildAvatar } from "@/components/children/ChildAvatar";
import { ChildSwitch } from "@/components/learning/ChildSwitch";
import { FixtureBanner } from "@/components/learning/FixtureBanner";
import { DurationLine, MaterialChips } from "@/components/learning/LessonGuide";
import { StartSessionButton } from "@/components/learning/StartSessionButton";
import { AppShell, householdLabel } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { learningClass, loadLearningChild, orNull } from "@/server/pages/learning";
import { publishedLesson, today } from "@/server/services/learning";
import { managedByV2Message } from "@/server/services/child-class";
import { lessonContent } from "@/shared/contracts/lesson";
import { dayFr, weekdayFr } from "@/shared/format-fr";
import { SESSION_STATUS_LABEL, START_REASON } from "@/shared/i18n/learning-fr";
import { familyHref } from "@/shared/links";

export const metadata: Metadata = { title: "Aujourd’hui" };

/**
 * « Aujourd’hui » (Phase 3C.4): the selected child's day on the authoritative Africa/Kinshasa
 * date from PostgreSQL. The scheduled lesson date and the actual day are shown apart; an
 * unavailable lesson is « en préparation » with the start disabled and its reason; open
 * sessions (today's and earlier ones) stay reachable; earlier available lessons are a
 * friendly option, never a debt. Adults record; the child has no account.
 */
export default async function TodayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ctx = await loadLearningChild(sp, async (a, tx, child) => {
    const t = await orNull(() => today(tx, a, child.id));
    const lesson = t?.plannedLesson?.availability === "available" ? await orNull(() => publishedLesson(tx, t.plannedLesson!.level, t.plannedLesson!.date)) : null;
    return { t, lesson };
  });
  const pick = ctx.data;
  if (pick.kind === "denied") notFound();
  const hid = ctx.household.id;
  // TEKA-V2-P07B: a V2 family plays in the garden (its own calendar and day); the V1 day would show V1 publications.
  if (ctx.mode === "v2") redirect(familyHref(pick.kind === "ok" ? `/app/pilote/${pick.child.id}` : "/app/pilote", hid));
  if (pick.kind === "none") {
    return (
      <AppShell current="aujourdhui" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
        <div className="page-head">
          <p className="eyebrow">
            <Icon name="home" />
            {householdLabel(ctx.household)}
          </p>
          <h1>Aujourd’hui</h1>
        </div>
        <section className="empty" aria-labelledby="none-h">
          <span className="empty-icon">
            <Icon name="users" />
          </span>
          <h2 id="none-h">Aucun profil d’enfant à afficher</h2>
          <p>Les séances du jour se font pour un enfant de votre foyer. Ajoutez un profil, ou demandez au propriétaire du foyer de vous en confier un.</p>
          <Link className="btn btn-primary" href={familyHref("/app", hid)}>
            Aller à Mes enfants
          </Link>
        </section>
      </AppShell>
    );
  }
  const { child, siblings } = pick;
  const cls = learningClass(pick);
  const { t, lesson } = pick.data;
  const parsed = lesson ? lessonContent.safeParse(lesson.content) : null;
  const content = parsed?.success ? parsed.data : null;
  const childHref = (id: string) => `/app/aujourdhui?enfant=${id}`;
  const enr = child.activeEnrollment;
  const reason = t?.reason ? START_REASON[t.reason] : null;
  return (
    <AppShell current="aujourdhui" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      <div className="page-head">
        <p className="eyebrow">
          <Icon name="sun" />
          {t ? `${weekdayFr(t.date)} · heure de Kinshasa` : "Aujourd’hui"}
        </p>
        <div className="kid-head">
          <ChildAvatar name={child.preferredName} level={enr?.level ?? null} archived={child.archivedAt !== null} size="lg" />
          <div>
            <h1>{child.preferredName}</h1>
            <p className="kid-id">{cls.line}</p>
          </div>
        </div>
        <ChildSwitch siblings={siblings} current={child.id} href={childHref} householdId={hid} labels={cls.siblingLabels} />
      </div>
      {!t ? (
        <div className="error-state" role="alert">
          <h2>La journée n’a pas pu être lue</h2>
          <p>Ce profil n’est pas accessible pour le moment. Rechargez la page.</p>
        </div>
      ) : (
        <div className="stack-lg">
          {child.archivedAt ? (
            <Notice tone="ochre" icon="archive" role="note">
              <p>Ce profil est archivé : son historique reste consultable, aucune séance ne peut être enregistrée.</p>
            </Notice>
          ) : null}
          <section className="card stack" aria-labelledby="today-h">
            <div className="card-head">
              <h2 id="today-h">Leçon du jour</h2>
              <span className="small muted">Jour réel : {dayFr(t.date)}</span>
            </div>
            {cls.managedByV2 && cls.v2 ? (
              // TEKA-V2-P07B1 (TD-1): the V1 level is not this child's class; V1 serves nothing for it.
              <div className="stack">
                <p>{managedByV2Message(child.preferredName, cls.v2)}</p>
              </div>
            ) : t.calendar !== "eligible" ? (
              <div className="stack">
                <p>
                  <strong>Pas de leçon prévue aujourd’hui</strong> : {t.calendar === "excluded_weekend" ? "c’est le week-end." : t.calendar === "excluded_legal_holiday" ? "c’est un jour férié en RDC." : "ce jour n’est pas dans le calendrier."}
                </p>
                <p className="muted">Vous pouvez ouvrir une séance commencée un autre jour, ou consulter le calendrier.</p>
              </div>
            ) : t.plannedLesson?.availability !== "available" ? (
              <div className="stack">
                <span className="pill pill-muted">Leçon en préparation</span>
                <p>
                  La leçon prévue le <strong>{dayFr(t.date)}</strong> ({enr ? cls.label : "niveau"}) n’est pas encore publiée : elle est en préparation. Rien n’est en retard.
                </p>
                <button type="button" className="btn btn-primary btn-lg" disabled aria-describedby="start-why">
                  Commencer la séance
                </button>
                <p id="start-why" className="small muted">
                  {START_REASON.content_not_available}
                </p>
              </div>
            ) : (
              <div className="hero-body">
                <FixtureBanner origin={t.plannedLesson.contentOrigin} notice={lesson?.fixtureNotice} title={t.plannedLesson.title} />
                <p className="small muted">Leçon prévue le {dayFr(t.plannedLesson.date)}</p>
                <h3 className="hero-title">{t.plannedLesson.title}</h3>
                {content ? (
                  <>
                    <p className="hero-goal">{content.goals.map((g) => g.fr).join(" · ")}</p>
                    <DurationLine lesson={content} />
                    <MaterialChips lesson={content} />
                  </>
                ) : null}
                <div className="hero-cta">
                  {t.binding ? (
                    <Link className="btn btn-primary btn-lg" href={familyHref(`/app/enfants/${child.id}/seance/${t.binding.sessionId}`, hid)}>
                      Reprendre la séance de ce jour ({SESSION_STATUS_LABEL[t.binding.status].toLowerCase()})
                    </Link>
                  ) : t.startable ? (
                    <StartSessionButton
                      key={`${child.id}:${t.plannedLesson.level}:${t.plannedLesson.date}:${t.date}`}
                      childId={child.id}
                      householdId={hid}
                      level={t.plannedLesson.level}
                      plannedDate={t.plannedLesson.date}
                      actualDate={t.date}
                      label="Commencer la séance"
                    />
                  ) : (
                    <>
                      <button type="button" className="btn btn-primary btn-lg" disabled aria-describedby="start-why">
                        Commencer la séance
                      </button>
                      <p id="start-why" className="small muted">
                        {reason}
                      </p>
                    </>
                  )}
                  <Link className="btn btn-quiet" href={familyHref(`/app/enfants/${child.id}/lecon/${t.plannedLesson.level}/${t.plannedLesson.date}`, hid)}>
                    Voir toute la leçon
                  </Link>
                </div>
              </div>
            )}
          </section>
          {t.openSessions.length > 0 ? (
            <section className="card stack" aria-labelledby="open-h">
              <h2 id="open-h">Séances ouvertes</h2>
              <ul className="history">
                {t.openSessions.map((s) => (
                  <li key={s.sessionId}>
                    <span>
                      Leçon prévue le {dayFr(s.plannedDate)} · <span className="pill pill-warn">{SESSION_STATUS_LABEL[s.status]}</span>
                    </span>
                    <Link className="btn btn-secondary btn-sm" href={familyHref(`/app/enfants/${child.id}/seance/${s.sessionId}`, hid)}>
                      Ouvrir
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="small muted">Une séance commencée un autre jour peut être reprise aujourd’hui, si aucune autre séance n’est liée à ce jour.</p>
            </section>
          ) : null}
          {t.catchUp.length > 0 && t.calendar === "eligible" ? (
            <section className="card card-sage stack" aria-labelledby="earlier-h">
              <h2 id="earlier-h">Une leçon précédente, si vous préférez</h2>
              <p className="small">
                Vous pouvez faire aujourd’hui une leçon précédente à la place de celle du jour. C’est un choix, jamais une dette : les jours passés ne sont pas « en retard ».
              </p>
              <ul className="history">
                {t.catchUp.map((c) => (
                  <li key={c.date}>
                    <span>
                      {c.title} <span className="small muted">· prévue le {dayFr(c.date)}</span>
                    </span>
                    <Link className="btn btn-quiet btn-sm" href={familyHref(`/app/enfants/${child.id}/lecon/${c.level}/${c.date}`, hid)}>
                      Voir la leçon
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {t.plannedLesson?.availability !== "available" && t.catchUp.length === 0 ? (
            <p className="small muted">Aucune leçon publiée n’est disponible pour ce niveau : les leçons arrivent après validation par la propriétaire du contenu.</p>
          ) : null}
          {t.canRecord && !child.archivedAt && enr ? (
            <section className="card stack" aria-labelledby="spont-h">
              <h2 id="spont-h">Une observation, même sans leçon</h2>
              <p className="small">Vous avez remarqué quelque chose pendant la journée ? Vous pouvez le noter à tout moment, avec ou sans séance : rien n’est déduit automatiquement.</p>
              <p>
                <Link className="btn btn-secondary" href={`${familyHref(`/app/enfants/${child.id}/progression`, hid)}#noter`}>
                  Noter une observation spontanée
                </Link>
              </p>
            </section>
          ) : null}
          <Notice tone="sage" icon="info" role="note">
            <p>
              C’est vous, l’adulte, qui guidez et enregistrez la séance ; l’enfant n’a pas de compte. Terminer une séance ne crée aucune observation : vous notez ce que vous avez vu, si vous le souhaitez.
            </p>
            <p>
              <Link href={familyHref(`/app/enfants/${child.id}/progression`, hid)}>Voir la progression de {child.preferredName}</Link> ·{" "}
              <Link href={familyHref(`/app/calendrier?enfant=${child.id}`, hid)}>Calendrier</Link>
            </p>
          </Notice>
        </div>
      )}
    </AppShell>
  );
}
