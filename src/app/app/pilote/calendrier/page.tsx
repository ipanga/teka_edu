import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { SiblingSwitch } from "@/components/v2/family/SiblingSwitch";
import { assessmentFr, GRADE_LABEL_FR, pilotDayFr } from "@/components/v2/pilot-family/copy";
import { DONE_EARLIER_FR } from "@/components/v2/pilot-library/earlier";
import { canUseV2 } from "@/server/v2/feature";
import type { PilotCalendarDay } from "@/server/v2/pilot/library";
import { familyHref } from "@/shared/links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Calendrier" };

const MONTH_FR = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const WEEKDAYS = ["Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam.", "Dim."];
const STATUS_FR = { new: "à faire", "in-progress": "en cours", completed: "terminé" } as const;
/** A past game never played is not late: it is simply « pas joué » (nothing to catch up). */
const statusFr = (status: keyof typeof STATUS_FR, when: PilotCalendarDay["when"]) => (status === "new" && when === "past" ? "pas joué" : STATUS_FR[status]);

function monthLabel(month: string): string {
  const s = MONTH_FR.format(new Date(`${month}-01T00:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function dayText(d: PilotCalendarDay): string {
  if (d.beforeStart && (d.kind === "lesson" || d.kind === "vacation_lesson")) return "avant le début avec Teka";
  switch (d.kind) {
    case "lesson":
    case "vacation_lesson": {
      const optional = d.kind === "vacation_lesson" ? " (vacances : facultatif)" : "";
      if (d.when === "future") return `jeu prévu${optional}`;
      if (d.lessons.length === 0) return `pas de jeu disponible${optional}`;
      return (
        d.lessons.map((l) => `${l.titleFr} : ${statusFr(l.status, d.when)}${l.notAssessed > 0 ? ` (${assessmentFr(l.assessed, l.notAssessed)})` : ""}${l.doneEarlier ? ` (${DONE_EARLIER_FR})` : ""}`).join(" ; ") +
        optional
      );
    }
    case "weekend":
      return "week-end";
    case "holiday":
      return "jour férié";
    case "vacation":
      return "vacances";
    default:
      return "pas d’école";
  }
}

/**
 * TEKA-V2-P07B « Calendrier » of a V2 family: one child at a time (sibling pills), one month at a time, on the SAME
 * school day as the garden and the player (pilotClock: the test day in the local test build, the household's civil
 * day in a canonical release). Past and today's games link to the library or the dashboard; a future day only says that
 * a game is planned. Gate first: generic 404 while V2 is off.
 */
export default async function V2CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!canUseV2()) notFound();
  const sp = await searchParams;
  const [{ loadV2ChildPage }, { pilotCalendarView }] = await Promise.all([import("@/server/pages/v2-family"), import("@/server/v2/pilot/library")]);
  const ctx = await loadV2ChildPage(sp, (a, tx, id) => pilotCalendarView(tx, a, id));
  if (ctx.mode !== "v2") notFound();
  const hid = ctx.household.id;
  const { siblings, selected, data } = ctx.data;
  const months = [...new Set((data?.days ?? []).map((d) => d.date.slice(0, 7)))];
  const wanted = typeof sp.mois === "string" ? sp.mois : null;
  const todayMonth = data?.today.slice(0, 7) ?? null;
  const month = wanted && months.includes(wanted) ? wanted : todayMonth && months.includes(todayMonth) ? todayMonth : (months[0] ?? null);
  const i = month ? months.indexOf(month) : -1;
  const days = (data?.days ?? []).filter((d) => d.date.slice(0, 7) === month);
  const lead = days[0] ? (new Date(`${days[0].date}T00:00:00Z`).getUTCDay() + 6) % 7 : 0;
  const isLink = (d: PilotCalendarDay) => (d.kind === "lesson" || d.kind === "vacation_lesson") && !d.beforeStart && d.when !== "future" && d.lessons.length > 0;
  /*
   * TEKA-V2-P07D1 (TD-35): on phones the month shows Monday to Friday only (five columns, every day link ≥ 44 px), as long as
   * no Saturday or Sunday of the month is itself a game link; « Les jeux du mois » below still lists every game.
   */
  const weekCol = (k: number) => k >= 5;
  const weekdaysOnly = !days.some((d, j) => weekCol((lead + j) % 7) && isLink(d));
  const base = (m: string) => familyHref(`/app/pilote/calendrier?enfant=${selected?.id ?? ""}&mois=${m}`, hid);
  const lessonHref = (d: PilotCalendarDay) =>
    selected ? familyHref(d.when === "today" ? `/app/pilote/${selected.id}` : `/app/pilote/${selected.id}/bibliotheque?mois=${d.date.slice(0, 7)}`, hid) : "#";

  return (
    <AppShell current="calendrier" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      <div className="page-head">
        <h1>Calendrier</h1>
        {data ? (
          <p className="lede">
            {data.programme ? (
              <>
                Programme pilote, jour {data.programme.pilotDay} sur {data.programme.pilotDays} : leçon du <strong>{pilotDayFr(data.today)}</strong>
              </>
            ) : (
              <>
                Aujourd’hui : <strong>{pilotDayFr(data.today)}</strong>
              </>
            )}
            {selected?.grade ? ` · ${selected.name}, ${GRADE_LABEL_FR[selected.grade]}` : ""}
          </p>
        ) : null}
      </div>
      <div className="stack-lg">
        <SiblingSwitch siblings={siblings} selectedId={selected?.id ?? null} path="/app/pilote/calendrier" householdId={hid} extra={month ? `&mois=${month}` : ""} />
        {!selected ? (
          <section className="empty">
            <h2>Aucun enfant pour l’instant</h2>
            <p>Ajoutez un enfant pour voir son calendrier de jeux.</p>
            <Link className="btn btn-primary" href={familyHref("/app/enfants/ajouter", hid)}>
              <Icon name="plus" /> Ajouter un enfant
            </Link>
          </section>
        ) : !data || !data.enabled || data.days.length === 0 ? (
          <section className="empty">
            <h2>La classe de {selected.name} n’est pas encore choisie</h2>
            <p>Le calendrier des jeux apparaît dès que la classe est confirmée.</p>
            <Link className="btn btn-primary" href={familyHref(`/app/pilote/${selected.id}`, hid)}>
              Choisir la classe
            </Link>
          </section>
        ) : (
          <section className="card v2-cal" aria-labelledby="cal-month">
            <div className="v2-cal__head">
              {i > 0 ? (
                <Link className="btn btn-secondary" href={base(months[i - 1]!)} aria-label={`Mois précédent : ${monthLabel(months[i - 1]!)}`}>
                  <Icon name="back" />
                </Link>
              ) : (
                <span />
              )}
              <h2 id="cal-month">{month ? monthLabel(month) : ""}</h2>
              {i >= 0 && i < months.length - 1 ? (
                <Link className="btn btn-secondary v2-cal__next" href={base(months[i + 1]!)} aria-label={`Mois suivant : ${monthLabel(months[i + 1]!)}`}>
                  <Icon name="back" />
                </Link>
              ) : (
                <span />
              )}
            </div>
            <ol className={`v2-cal__grid${weekdaysOnly ? " is-weekdays-phone" : ""}`} role="list" aria-label={`Jours de ${month ? monthLabel(month) : ""}`}>
              {WEEKDAYS.map((w, k) => (
                <li key={w} className={`v2-cal__wd${weekCol(k) ? " is-wkcol" : ""}`} aria-hidden="true">
                  {w}
                </li>
              ))}
              {Array.from({ length: lead }, (_, k) => (
                // A month starting on a weekend needs no leading cell in the five-column phone layout.
                <li key={`pad-${k}`} className={`v2-cal__pad${weekCol(k) || weekCol(lead) ? " is-wkcol" : ""}`} aria-hidden="true" />
              ))}
              {days.map((d, j) => {
                const n = Number(d.date.slice(8));
                const lesson = (d.kind === "lesson" || d.kind === "vacation_lesson") && !d.beforeStart;
                const done = d.lessons.length > 0 && d.lessons.every((l) => l.status === "completed");
                const going = !done && d.lessons.some((l) => l.status !== "new");
                const cls = [
                  "v2-cal__day",
                  `is-${d.kind}`,
                  d.when === "today" ? "is-today" : "",
                  d.beforeStart ? "is-before" : "",
                  weekCol((lead + j) % 7) ? "is-wkcol" : "",
                  done ? "is-done" : going ? "is-going" : lesson && d.when === "today" && d.lessons.length > 0 ? "is-todo" : lesson && d.when === "past" && d.lessons.length > 0 ? "is-unplayed" : "",
                ].join(" ");
                const label = `${pilotDayFr(d.date)}${d.when === "today" ? " (aujourd’hui)" : ""} : ${dayText(d)}`;
                const mark = done ? "✓" : going ? "◐" : lesson && d.when === "today" && d.lessons.length > 0 ? "●" : lesson && d.when === "past" && d.lessons.length > 0 ? "○" : lesson && d.when === "future" ? "·" : "";
                const inner = (
                  <>
                    <span className="v2-cal__n" aria-hidden="true">
                      {n}
                    </span>
                    {mark ? (
                      <span className="v2-cal__mark" aria-hidden="true">
                        {mark}
                      </span>
                    ) : null}
                    <span className="sr-only">{label}</span>
                  </>
                );
                return (
                  <li key={d.date} className={cls} title={label}>
                    {isLink(d) ? (
                      <Link href={lessonHref(d)} className="v2-cal__link">
                        {inner}
                      </Link>
                    ) : (
                      inner
                    )}
                  </li>
                );
              })}
            </ol>
            {weekdaysOnly ? <p className="v2-cal__wknote muted">Sur un téléphone, seuls les jours d’école (lundi à vendredi) sont affichés : il n’y a pas de jeu le week-end.</p> : null}
            <ul className="v2-cal__legend" aria-label="Légende">
              <li>
                <span className="v2-cal__mark is-done">✓</span> terminé
              </li>
              <li>
                <span className="v2-cal__mark is-going">◐</span> en cours
              </li>
              <li>
                <span className="v2-cal__mark is-todo">●</span> à faire aujourd’hui
              </li>
              <li>
                <span className="v2-cal__mark is-unplayed">○</span> pas joué (rien à rattraper)
              </li>
              <li>
                <span className="v2-cal__mark">·</span> à venir
              </li>
              <li>
                <span className="v2-cal__swatch is-vacation_lesson" /> vacances : facultatif
              </li>
            </ul>
            <h3>Les jeux du mois</h3>
            <ul className="v2-cal__list" role="list">
              {days
                .filter((d) => d.lessons.length > 0 && !d.beforeStart)
                .map((d) =>
                  d.lessons.map((l) => (
                    <li key={l.lessonVersionId}>
                      <Link href={lessonHref(d)}>
                        <span className="v2-cal__date">{pilotDayFr(d.date)}</span>
                        <span className="v2-cal__title">{l.titleFr}</span>
                        <span className={`v2-status is-${l.status === "new" && d.when === "past" ? "unplayed" : l.status}`}>{statusFr(l.status, d.when)}</span>
                        {l.doneEarlier ? (
                          <span className="v2-status is-earlier" data-done-earlier="">
                            {DONE_EARLIER_FR}
                          </span>
                        ) : null}
                        {d.kind === "vacation_lesson" ? <span className="v2-status">facultatif</span> : null}
                      </Link>
                    </li>
                  )),
                )}
            </ul>
            <p className="muted">Les jours passés ne sont jamais « en retard » : rien n’est à rattraper. Les vacances restent facultatives.</p>
          </section>
        )}
      </div>
    </AppShell>
  );
}
