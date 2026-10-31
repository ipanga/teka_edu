import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FixtureBanner } from "@/components/learning/FixtureBanner";
import { DurationLine, LessonGuide, MaterialChips, shownIllustrations } from "@/components/learning/LessonGuide";
import { StartSessionButton } from "@/components/learning/StartSessionButton";
import { AppShell } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { loadLearningChild, orNull } from "@/server/pages/learning";
import { publishedLesson, today } from "@/server/services/learning";
import { LEVEL_LABEL } from "@/shared/contracts/children";
import { isLearningDay } from "@/shared/contracts/learning-dates";
import { lessonContent } from "@/shared/contracts/lesson";
import { dayFr } from "@/shared/format-fr";
import { START_REASON } from "@/shared/i18n/learning-fr";
import { familyHref } from "@/shared/links";

export const metadata: Metadata = { title: "Leçon" };

/**
 * Preview of the CURRENT published revision of (level, date) for one authorised child. It can
 * be started only when the server's today view allows it: today's lesson when startable, or an
 * earlier available lesson instead of today's (no binding today, record access, open
 * enrollment of that level). Otherwise the guide is readable and the start explains why not.
 */
export default async function LessonPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ childId: string; level: string; date: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { childId, level: rawLevel, date } = await params;
  // C4-GUIDE-DATE-FORMATTER-500: the route's level and date are checked with the strict
  // validators BEFORE any service or formatter (2026-13-01, 2026-02-30, 0000-01-01 are 404,
  // never a 500 nor a normalised date). A real but unpublished day keeps its preparation state.
  if ((rawLevel !== "PS" && rawLevel !== "GS") || !isLearningDay(date)) notFound();
  const level: "PS" | "GS" = rawLevel;
  const ctx = await loadLearningChild(
    await searchParams,
    async (a, tx, child) => ({ t: await orNull(() => today(tx, a, child.id)), lesson: await orNull(() => publishedLesson(tx, level, date)) }),
    childId,
  );
  const pick = ctx.data;
  if (pick.kind !== "ok") notFound();
  const { child } = pick;
  const { t, lesson } = pick.data;
  const hid = ctx.household.id;
  const parsed = lesson ? lessonContent.safeParse(lesson.content) : null;
  const content = parsed?.success ? parsed.data : null;
  const enr = child.activeEnrollment;
  const isToday = t?.date === date;
  const earlier = !!t && t.catchUp.some((c) => c.date === date && c.level === level);
  const startable =
    !!t && !!lesson && !!enr && enr.level === level && !child.archivedAt && t.canRecord && !t.binding && (isToday ? t.startable : earlier && t.calendar === "eligible");
  const why = !t ? null : !lesson ? START_REASON.content_not_available : t.binding ? START_REASON.day_already_bound : t.reason ? START_REASON[t.reason] : !isToday && !earlier ? "Cette leçon ne peut pas être commencée aujourd’hui." : null;
  return (
    <AppShell current="aujourdhui" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      <div className="page-head">
        <Link className="back-link" href={familyHref(`/app/aujourdhui?enfant=${child.id}`, hid)}>
          <Icon name="back" />
          Aujourd’hui
        </Link>
        <p className="eyebrow">
          {child.preferredName} · {LEVEL_LABEL[level]} · leçon prévue le {dayFr(date)}
        </p>
        <h1>{lesson && content ? content.title : "Leçon en préparation"}</h1>
      </div>
      {!lesson || !content ? (
        <section className="empty" aria-labelledby="prep-h">
          <span className="empty-icon">
            <Icon name="clock" />
          </span>
          <h2 id="prep-h">Cette leçon n’est pas publiée</h2>
          <p>Elle est encore en préparation, ou ce jour n’est pas un jour de leçon. Rien n’est en retard.</p>
        </section>
      ) : (
        <div className="stack-lg">
          <FixtureBanner origin={lesson.contentOrigin} notice={lesson.fixtureNotice} title={content.title} />
          <section className="card stack" aria-labelledby="start-h">
            <h2 id="start-h">Commencer</h2>
            <DurationLine lesson={content} />
            <MaterialChips lesson={content} />
            {startable && t && enr ? (
              <StartSessionButton
                key={`${child.id}:${level}:${date}`}
                childId={child.id}
                householdId={hid}
                level={enr.level}
                plannedDate={date}
                actualDate={t.date}
                label={isToday ? "Commencer la séance" : `Faire cette leçon aujourd’hui (${dayFr(t.date)})`}
              />
            ) : (
              <>
                <button type="button" className="btn btn-primary btn-lg" disabled aria-describedby="start-why">
                  Commencer la séance
                </button>
                <p id="start-why" className="small muted">
                  {why}
                </p>
              </>
            )}
            {!isToday && earlier ? (
              <Notice tone="sage" icon="info" role="note">
                <p>Cette leçon était prévue le {dayFr(date)}. La faire aujourd’hui est un choix : elle remplace la leçon du jour, jamais une dette.</p>
              </Notice>
            ) : null}
          </section>
          {/* Phase 3D.3: this revision's own illustrations, through the child's scoped endpoint
              (authorised there only for the child's open enrollment level). */}
          <LessonGuide lesson={content} illustrations={enr?.level === level ? shownIllustrations(lesson.illustrations, (sha) => `/api/v1/children/${child.id}/illustrations/${sha}`) : []} />
        </div>
      )}
    </AppShell>
  );
}
