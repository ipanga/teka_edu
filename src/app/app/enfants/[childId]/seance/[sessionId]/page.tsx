import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FixtureBanner } from "@/components/learning/FixtureBanner";
import { ActivityGuide, DurationLine, LessonGuide, shownIllustrations } from "@/components/learning/LessonGuide";
import { ObservationForm } from "@/components/learning/ObservationForm";
import { SessionRunner, type DoneSlot } from "@/components/learning/SessionRunner";
import { AppShell } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { loadLearningChild, orNull } from "@/server/pages/learning";
import { sessionDetail, today } from "@/server/services/learning";
import { childCompetencies } from "@/server/services/statistics";
import { LEVEL_LABEL } from "@/shared/contracts/children";
import { lessonContent } from "@/shared/contracts/lesson";
import { dayFr, instantFr } from "@/shared/format-fr";
import { SESSION_STATUS_LABEL } from "@/shared/i18n/learning-fr";
import { familyHref } from "@/shared/links";

export const metadata: Metadata = { title: "Séance guidée" };

/** The pinned lesson's stored title (Phase 3E: drives the data-derived rehearsal notice), if readable. */
function lessonTitle(content: unknown): string | null {
  const t = content !== null && typeof content === "object" ? (content as { title?: unknown }).title : null;
  return typeof t === "string" ? t : null;
}

/**
 * One session of one authorised child, with its PINNED immutable lesson revision (never the
 * current publication: a newer revision does not rewrite it). Planned date, actual dates and
 * closing date are the server's; a read-only caregiver, an archived profile or a closed
 * enrollment see everything and record nothing. Observations are optional, any time.
 */
export default async function SessionPage({ params, searchParams }: { params: Promise<{ childId: string; sessionId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { childId, sessionId } = await params;
  const ctx = await loadLearningChild(
    await searchParams,
    async (a, tx, child) => {
      const detail = await orNull(() => sessionDetail(tx, a, sessionId));
      if (!detail || detail.childId !== child.id) return null;
      const t = await orNull(() => today(tx, a, child.id));
      const comps = t?.canRecord && !child.archivedAt ? await orNull(() => childCompetencies(tx, a, child.id)) : null;
      return { detail, t, comps };
    },
    childId,
  );
  const pick = ctx.data;
  if (pick.kind !== "ok" || !pick.data) notFound();
  const { child } = pick;
  const { detail, t, comps } = pick.data;
  const hid = ctx.household.id;
  const parsed = lessonContent.safeParse(detail.lesson.content);
  const lesson = parsed.success ? parsed.data : null;
  const enrollmentOpen = child.activeEnrollment?.id === detail.enrollmentId;
  const canRecord = !!t?.canRecord && !child.archivedAt && enrollmentOpen;
  // Phase 3D.3: illustrations of a PINNED revision with the descriptors of THAT revision (historical
  // alt text), through the child's scoped no-store endpoint.
  const src = (sha: string) => `/api/v1/children/${child.id}/illustrations/${sha}`;
  const pinnedIll = shownIllustrations(detail.lesson.illustrations, src);
  // Catch-up blocks: the activity of the PINNED source revision stored on the event.
  const sources = new Map(detail.catchUpSources.map((l) => [l.lessonRevisionId, { parsed: lessonContent.safeParse(l.content), ill: shownIllustrations(l.illustrations, src) }] as const));
  const done: Record<number, DoneSlot> = {};
  for (const e of detail.events) {
    if (e.kind !== "activity_done" || e.activityIndex === null) continue;
    const s = e.catchUp ? sources.get(e.catchUp.lessonRevisionId) : undefined;
    const srcAct = e.catchUp && s?.parsed.success ? s.parsed.data.activities.find((x) => x.index === e.catchUp!.activityIndex) : undefined;
    // Every illustration of that historical activity (ActivityGuide keeps those of its own index).
    const srcIll = srcAct ? (s?.ill ?? []) : [];
    done[e.activityIndex] = {
      date: e.actualDate,
      catchUp: e.catchUp
        ? {
            plannedDate: e.catchUp.plannedLesson.date,
            level: e.catchUp.plannedLesson.level,
            activityIndex: e.catchUp.activityIndex,
            title: srcAct?.title ?? null,
            guide: srcAct ? <ActivityGuide activity={srcAct} illustrations={srcIll} /> : null,
          }
        : null,
    };
  }
  // Days on which an activity was actually done (C1 sense), apart from the recorded session days.
  const doneDays = [...new Set(Object.values(done).map((d) => d.date))].sort();
  const suggested = lesson ? [...new Set(lesson.activities.flatMap((a) => a.competencies.map((c) => c.competencyId)))] : [];
  const closed = detail.status === "completed" || detail.status === "ended_partial";
  return (
    <AppShell current="aujourdhui" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      <div className="page-head">
        <Link className="back-link" href={familyHref(`/app/aujourdhui?enfant=${child.id}`, hid)}>
          <Icon name="back" />
          Aujourd’hui
        </Link>
        <p className="eyebrow">
          {child.preferredName} · {LEVEL_LABEL[detail.level]} · <span className={`pill ${closed ? "pill-ok" : "pill-warn"}`}>{SESSION_STATUS_LABEL[detail.status]}</span>
        </p>
        <h1>{lesson?.title ?? "Séance"}</h1>
        <ul className="dates" aria-label="Dates de la séance">
          <li>
            Leçon prévue le <b>{dayFr(detail.plannedDate)}</b>
          </li>
          <li>
            {detail.actualDates.length > 1 ? "Jours de séance" : "Jour de séance"} : <b>{detail.actualDates.map(dayFr).join(", ")}</b>
          </li>
          <li>{doneDays.length === 0 ? "Aucune activité faite pour l’instant" : <>Activités faites le{doneDays.length > 1 ? "s" : ""} <b>{doneDays.map(dayFr).join(", ")}</b></>}</li>
          {detail.usedInsteadOf ? (
            <li>
              À la place de la leçon du <b>{dayFr(detail.usedInsteadOf)}</b>
            </li>
          ) : null}
          {detail.closedOn ? (
            <li>
              Terminée le <b>{dayFr(detail.closedOn)}</b>
            </li>
          ) : null}
          {detail.ingestedTo ? <li>Dernier enregistrement reçu le {instantFr(detail.ingestedTo)}</li> : null}
          <li>Version {detail.version}</li>
        </ul>
      </div>
      <div className="stack-lg">
        <FixtureBanner
          origin={detail.lesson.contentOrigin}
          notice={detail.lesson.fixtureNotice}
          title={lessonTitle(detail.lesson.content)}
        />
        {!enrollmentOpen ? (
          <Notice tone="ochre" icon="archive" role="note">
            <p>Cette séance appartient à une inscription précédente : elle reste consultable avec sa leçon d’origine, sans nouvel enregistrement.</p>
          </Notice>
        ) : child.archivedAt ? (
          <Notice tone="ochre" icon="archive" role="note">
            <p>Ce profil est archivé : la séance est consultable, rien ne peut être enregistré.</p>
          </Notice>
        ) : !t?.canRecord ? (
          <Notice tone="sage" icon="lock" role="note">
            <p>Ce profil vous a été confié en lecture seule : vous voyez la séance, sans pouvoir l’enregistrer.</p>
          </Notice>
        ) : null}
        {lesson ? (
          <>
            <section className="card stack" aria-labelledby="overview-h">
              <h2 id="overview-h">Avant de commencer</h2>
              <DurationLine lesson={lesson} />
              <details className="disclosure">
                <summary>
                  Guide complet de la leçon (objectifs, matériel, sécurité, déroulé)
                  <Icon name="down" />
                </summary>
                <div className="disclosure-body">
                  <LessonGuide lesson={lesson} illustrations={pinnedIll} />
                </div>
              </details>
            </section>
            <SessionRunner
              key={`${child.id}:${detail.sessionId}`}
              childId={child.id}
              householdId={hid}
              sessionId={detail.sessionId}
              status={detail.status}
              version={detail.version}
              today={t?.date ?? detail.startedOn}
              activities={lesson.activities.map((a) => ({ index: a.index, title: a.title, minutes: a.minutes, optional: a.optional, kind: a.kind, adultGuided: a.adultGuided }))}
              guides={Object.fromEntries(lesson.activities.map((a) => [a.index, <ActivityGuide key={a.index} activity={a} illustrations={pinnedIll} />]))}
              done={done}
              skipped={detail.skipped}
              canRecord={canRecord}
            />
          </>
        ) : (
          <div className="error-state" role="alert">
            <h2>Le contenu de cette leçon n’a pas pu être lu</h2>
            <p>La séance et ses dates restent enregistrées.</p>
          </div>
        )}
        {canRecord && comps && t ? (
          <section className="card stack" aria-labelledby="obs-h" id="observation">
            <h2 id="obs-h">Observation (facultative)</h2>
            <p className="small muted">Elle n’est jamais obligatoire pour terminer la séance, et terminer n’en crée aucune.</p>
            <ObservationForm
              key={`${child.id}:${detail.sessionId}`}
              childId={child.id}
              today={t.date}
              competencies={comps.competencies}
              suggested={suggested}
              sessionId={detail.level === comps.level ? detail.sessionId : null}
              verifyHref={`${familyHref(`/app/enfants/${child.id}/progression`, hid)}#observations`}
            />
          </section>
        ) : null}
        <p>
          <Link href={familyHref(`/app/enfants/${child.id}/progression`, hid)}>Progression et historique de {child.preferredName}</Link>
        </p>
      </div>
    </AppShell>
  );
}
