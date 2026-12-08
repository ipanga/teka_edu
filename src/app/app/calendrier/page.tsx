import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChildSwitch } from "@/components/learning/ChildSwitch";
import { AppShell } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { isLearningMonth } from "@/server/learning/http";
import { learningClass, loadLearningChild, orNull } from "@/server/pages/learning";
import { calendarMonth, today } from "@/server/services/learning";
import { managedByV2Message } from "@/server/services/child-class";
import type { CalendarDayView } from "@/shared/contracts/learning";
import { isLearningDay } from "@/shared/contracts/learning-dates";
import { addMonths, dayFr, monthFr, weekdayFr } from "@/shared/format-fr";
import { legalHolidayFr, schoolBreakFr, SESSION_STATUS_LABEL } from "@/shared/i18n/learning-fr";
import { familyHref } from "@/shared/links";

export const metadata: Metadata = { title: "Calendrier" };

const FIRST = "2026-09";
const LAST = "2027-07";
const one = (v: string | string[] | undefined) => (typeof v === "string" && v !== "" ? v : null);
const WD = [
  ["lundi", "L"],
  ["mardi", "M"],
  ["mercredi", "M"],
  ["jeudi", "J"],
  ["vendredi", "V"],
  ["samedi", "S"],
  ["dimanche", "D"],
] as const;

function planned(d: CalendarDayView): string {
  if (d.calendar === "excluded_weekend") return d.legalHoliday ? `Week-end et ${legalHolidayFr(d.legalHoliday).toLowerCase()}` : "Week-end : pas de leçon";
  if (d.calendar === "excluded_legal_holiday") return d.legalHoliday ? `${legalHolidayFr(d.legalHoliday)} : pas de leçon` : "Jour férié : pas de leçon";
  if (d.availability === "available") {
    if (d.contentOrigin === "fictional_fixture") return "Leçon prévue : publiée ([FICTIF] exercice local de test)";
    // Phase 3E: data-derived (the stored title of a rehearsal lesson), never an environment banner.
    return d.rehearsal ? "Leçon prévue : publiée ([ESSAI SYNTHÉTIQUE] répétition, décision simulée)" : "Leçon prévue : publiée";
  }
  if (d.availability === "not_authored") return "Leçon prévue : en préparation";
  return "Jour de leçon (sans inscription ouverte)";
}

function participation(d: CalendarDayView): string {
  if (!d.binding) return "Aucune séance ce jour-là";
  return `${d.binding.startDay ? "Séance commencée ce jour" : "Séance poursuivie ce jour"} · ${SESSION_STATUS_LABEL[d.binding.status].toLowerCase()}`;
}

/**
 * « Calendrier » (Phase 3C.4): the imported academic calendar of the selected child's level,
 * month by month. The PLANNED lesson slot (eligible day, published or in preparation, weekend
 * and RDC legal holiday exclusions, school breaks where Teka continues) is shown apart from the
 * ACTUAL participation (a session bound to that real day). No planned tag is shown as activity
 * and no catch-up is ever automatic: an earlier lesson is only previewed, and its start is
 * offered on the lesson page when the server allows it.
 */
export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const wantedMonth = one(sp.mois);
  const wantedDay = one(sp.jour);
  const ctx = await loadLearningChild(sp, async (a, tx, child) => {
    const t = await orNull(() => today(tx, a, child.id));
    const month = wantedMonth && isLearningMonth(wantedMonth) && wantedMonth >= FIRST && wantedMonth <= LAST ? wantedMonth : (t?.date.slice(0, 7) ?? FIRST);
    return { t, month, cal: await orNull(() => calendarMonth(tx, a, child.id, month)) };
  });
  const pick = ctx.data;
  if (pick.kind === "denied") notFound();
  const hid = ctx.household.id;
  // TEKA-V2-P07B: a V2 family reads its V2 calendar (same school day as the garden).
  if (ctx.mode === "v2") {
    // TEKA-V2-P07B review NOTE-9: keep a valid ?mois (YYYY-MM) across the V1 → V2 redirect.
    const m = typeof wantedMonth === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(wantedMonth) ? wantedMonth : null;
    const q = [pick.kind === "ok" ? `enfant=${pick.child.id}` : null, m ? `mois=${m}` : null].filter(Boolean).join("&");
    redirect(familyHref(`/app/pilote/calendrier${q ? `?${q}` : ""}`, hid));
  }
  if (pick.kind === "none") {
    return (
      <AppShell current="calendrier" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
        <div className="page-head">
          <h1>Calendrier</h1>
        </div>
        <section className="empty" aria-labelledby="none-h">
          <span className="empty-icon">
            <Icon name="calendar" />
          </span>
          <h2 id="none-h">Aucun profil d’enfant à afficher</h2>
          <p>Le calendrier suit le niveau d’un enfant de votre foyer.</p>
          <Link className="btn btn-primary" href={familyHref("/app", hid)}>
            Aller à Mes enfants
          </Link>
        </section>
      </AppShell>
    );
  }
  const { child, siblings } = pick;
  const cls = learningClass(pick);
  const { t, month, cal } = pick.data;
  const enr = child.activeEnrollment;
  const href = (m: string, day?: string) => familyHref(`/app/calendrier?enfant=${child.id}&mois=${m}${day ? `&jour=${day}` : ""}`, hid);
  const days = cal?.days ?? [];
  const lead = days.length > 0 ? (new Date(`${days[0]!.date}T00:00:00Z`).getUTCDay() + 6) % 7 : 0;
  const selected = wantedDay && isLearningDay(wantedDay) ? days.find((d) => d.date === wantedDay) : undefined;
  const invalid = (wantedMonth && wantedMonth !== month) || (wantedDay && !selected);
  return (
    <AppShell current="calendrier" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      <div className="page-head">
        <p className="eyebrow">
          <Icon name="calendar" />
          {child.preferredName} · {cls.v2 || enr ? cls.label : "sans inscription ouverte"} · année 2026-2027
        </p>
        <h1>Calendrier</h1>
        <ChildSwitch siblings={siblings} current={child.id} href={(id) => `/app/calendrier?enfant=${id}&mois=${month}`} householdId={hid} labels={cls.siblingLabels} />
      </div>
      {invalid ? (
        <Notice tone="ochre" icon="alert" role="alert">
          <p>Ce mois ou ce jour n’est pas dans l’année scolaire 2026-2027 : le mois de {monthFr(month)} est affiché.</p>
        </Notice>
      ) : null}
      {cls.managedByV2 && cls.v2 ? (
        <Notice tone="sage" icon="info" role="note">
          <p>{managedByV2Message(child.preferredName, cls.v2)}</p>
        </Notice>
      ) : null}
      <div className="cal-layout">
        <section className="card" aria-labelledby="cal-h">
          <div className="cal-toolbar">
            <h2 id="cal-h">{monthFr(month)}</h2>
            <div className="month-nav">
              <Link className="icon-btn" href={href(addMonths(month, -1))} aria-label="Mois précédent" aria-disabled={month <= FIRST ? "true" : undefined}>
                <Icon name="back" />
              </Link>
              <Link className="icon-btn flip" href={href(addMonths(month, 1))} aria-label="Mois suivant" aria-disabled={month >= LAST ? "true" : undefined}>
                <Icon name="back" />
              </Link>
              {t && t.date.slice(0, 7) !== month ? (
                <Link className="btn btn-quiet btn-sm" href={href(t.date.slice(0, 7))}>
                  Revenir à ce mois-ci
                </Link>
              ) : null}
            </div>
          </div>
          {!cal ? (
            <div className="error-state" role="alert">
              <h2>Le calendrier n’a pas pu être lu</h2>
            </div>
          ) : (
            <>
              <div className="cal-grid" aria-hidden="true">
                {WD.map(([long, short], i) => (
                  <span key={`${long}-${i}`} className="cal-wd">
                    <span className="wd-long">{long.slice(0, 3)}.</span>
                    <span className="wd-short">{short}</span>
                  </span>
                ))}
              </div>
              <ul className="cal-grid" aria-label={`Jours de ${monthFr(month)}`}>
                {Array.from({ length: lead }, (_, i) => (
                  <li key={`blank-${i}`} className="day is-blank" aria-hidden="true" />
                ))}
                {days.map((d) => {
                  const cls = ["day", d.calendar !== "eligible" ? "is-excluded" : "", d.legalHoliday ? "is-holiday" : "", d.schoolBreak ? "is-break" : "", d.date === t?.date ? "is-today" : "", d.date === selected?.date ? "is-selected" : ""].filter(Boolean).join(" ");
                  // The accessible name CONTAINS the visible text (day number, short label), the
                  // rest is screen-reader text around it (WCAG 2.5.3 label in name).
                  const details = `. ${planned(d)}. ${participation(d)}.${d.schoolBreak ? ` ${schoolBreakFr(d.schoolBreak)}.` : ""}`;
                  return (
                    <li key={d.date}>
                      <Link className={cls} href={href(month, d.date)} aria-current={d.date === selected?.date ? "date" : undefined}>
                        <span className="sr-only">{weekdayFr(d.date)} : </span>
                        <span className="num">{Number(d.date.slice(8))}</span>
                        <span className="lbl">{d.calendar === "excluded_legal_holiday" || d.legalHoliday ? "Férié" : d.calendar === "excluded_weekend" ? "" : d.availability === "available" ? "Publiée" : d.availability === "not_authored" ? "En préparation" : ""}</span>
                        <span className="sr-only">{details}</span>
                        <span className="marks" aria-hidden="true">
                          {d.availability === "available" ? <span className="m-avail" /> : d.availability === "not_authored" ? <span className="m-elig" /> : null}
                          {d.binding ? d.binding.status === "completed" ? <Icon name="checkCircle" className="m-done" /> : d.binding.status === "ended_partial" ? <span className="m-partial" /> : <Icon name="clock" className="m-pause" /> : null}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <ul className="legend">
                <li>
                  <span className="m-avail" aria-hidden="true" /> Leçon publiée
                </li>
                <li>
                  <span className="m-elig" aria-hidden="true" /> Jour de leçon, leçon en préparation
                </li>
                <li>
                  <span className="sw sw-excl" aria-hidden="true" /> Week-end
                </li>
                <li>
                  <span className="sw sw-hol" aria-hidden="true" /> Jour férié en RDC
                </li>
                <li>
                  <span className="sw sw-break" aria-hidden="true" /> Vacances scolaires : Teka continue les jours de leçon
                </li>
                <li>
                  <Icon name="checkCircle" className="m-done" /> Séance terminée · <span className="m-partial" aria-hidden="true" /> terminée en partie · <Icon name="clock" className="m-pause" /> ouverte
                </li>
              </ul>
            </>
          )}
        </section>
        <aside className="card day-panel stack" aria-labelledby="day-h">
          {selected ? (
            <>
              <h2 id="day-h">{weekdayFr(selected.date)}</h2>
              <dl className="facets">
                <div className="facet">
                  <Icon name="calendar" />
                  <div>
                    <dt>Leçon prévue</dt>
                    <dd>{planned(selected)}</dd>
                  </div>
                </div>
                {selected.schoolBreak ? (
                  <div className="facet">
                    <Icon name="sun" />
                    <div>
                      <dt>Vacances</dt>
                      <dd>{schoolBreakFr(selected.schoolBreak)}{selected.calendar === "eligible" ? " : Teka continue ce jour-là." : "."}</dd>
                    </div>
                  </div>
                ) : null}
                <div className="facet">
                  <Icon name="checkCircle" />
                  <div>
                    <dt>Participation réelle</dt>
                    <dd>{participation(selected)}</dd>
                  </div>
                </div>
              </dl>
              <div className="row">
                {selected.availability === "available" && enr ? (
                  <Link className="btn btn-secondary btn-sm" href={familyHref(`/app/enfants/${child.id}/lecon/${enr.level}/${selected.date}`, hid)}>
                    Voir la leçon
                  </Link>
                ) : null}
                {selected.binding ? (
                  <Link className="btn btn-secondary btn-sm" href={familyHref(`/app/enfants/${child.id}/seance/${selected.binding.sessionId}`, hid)}>
                    Ouvrir la séance
                  </Link>
                ) : null}
              </div>
              {selected.availability === "available" && t && selected.date < t.date && !selected.binding ? (
                <p className="small muted">Une leçon passée n’est pas en retard. Vous pouvez la faire un jour suivant, à la place de la leçon de ce jour, depuis la page de la leçon.</p>
              ) : null}
            </>
          ) : (
            <>
              <h2 id="day-h">Choisissez un jour</h2>
              <p className="muted">
                Chaque jour montre la leçon prévue (publiée ou en préparation) séparément de la séance réellement faite. Aujourd’hui : {t ? dayFr(t.date) : "—"} (heure de Kinshasa).
              </p>
            </>
          )}
        </aside>
      </div>
    </AppShell>
  );
}
