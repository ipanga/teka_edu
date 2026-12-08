import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ChildAvatar } from "@/components/children/ChildAvatar";
import { ChildSwitch } from "@/components/learning/ChildSwitch";
import { ObservationForm } from "@/components/learning/ObservationForm";
import { ObservationHistory } from "@/components/learning/ObservationHistory";
import { SessionHistory } from "@/components/learning/SessionHistory";
import { AppShell } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { isLearningMonth } from "@/server/learning/http";
import { enrollmentLine } from "@/server/pages/children";
import { learningClass, loadLearningChild, orNull } from "@/server/pages/learning";
import { today } from "@/server/services/learning";
import { childCompetencies, childStats } from "@/server/services/statistics";
import { managedByV2Message } from "@/server/services/child-class";
import { isLearningDay } from "@/shared/contracts/learning-dates";
import { DOMAIN_LABEL_FR, isStatDomain, STAT_DOMAINS, type ChildStats, type DimensionLatest, type Exposure, type StatDomain } from "@/shared/contracts/statistics";
import { addMonths, dayFr, monthFr, plural, shortDayFr } from "@/shared/format-fr";
import { COMPREHENSION_LABEL, CONCEPT_LABEL, NOT_OBSERVED, PRODUCTION_LABEL } from "@/shared/i18n/learning-fr";
import { familyHref } from "@/shared/links";

export const metadata: Metadata = { title: "Progression" };

const one = (v: string | string[] | undefined) => (typeof v === "string" && v !== "" ? v : null);

/** The page's filters, validated like the API (a wrong value is reported, never silently replaced by another period). */
function filters(sp: Record<string, string | string[] | undefined>) {
  const du = one(sp.du);
  const au = one(sp.au);
  const mois = one(sp.mois);
  const domaine = one(sp.domaine);
  const issues: string[] = [];
  if (du && !isLearningDay(du)) issues.push("La date de début n’est pas une date valable.");
  if (au && !isLearningDay(au)) issues.push("La date de fin n’est pas une date valable.");
  if (du && au && isLearningDay(du) && isLearningDay(au) && du > au) issues.push("La date de début est après la date de fin.");
  if (mois && !isLearningMonth(mois)) issues.push("Le mois choisi n’est pas valable.");
  if (mois && (du || au)) issues.push("Choisissez un mois OU des dates, pas les deux.");
  if (domaine && !isStatDomain(domaine)) issues.push("Le domaine choisi n’existe pas.");
  if (issues.length > 0) return { issues, q: { from: null, to: null, month: null, domain: null } };
  return { issues, q: { from: mois ? null : du, to: mois ? null : au, month: mois, domain: (domaine as StatDomain | null) ?? null } };
}

function Tile({ value, label, sub, definition }: { value: ReactNode; label: string; sub?: ReactNode; definition: string }) {
  return (
    <div className="stat">
      <span className="num">{value}</span>
      <span className="lab">{label}</span>
      {sub ? <span className="sub">{sub}</span> : null}
      <details className="disclosure">
        <summary>
          Définition
          <Icon name="down" />
        </summary>
        <div className="disclosure-body small">{definition}</div>
      </details>
    </div>
  );
}

function Latest<V extends string>({ d, labels }: { d: DimensionLatest<V>; labels: Record<string, string> }) {
  if (!d) return <span className="muted">{NOT_OBSERVED}</span>;
  return (
    <span>
      {labels[d.value]} <span className="small muted">· le {dayFr(d.observedOn)}</span>
    </span>
  );
}

function trace(e: Exposure): string {
  return `${shortDayFr(e.date)} · activité ${e.activityIndex}${e.catchUp ? ` (rattrapage : activité ${e.lessonActivityIndex} de la leçon du ${shortDayFr(e.lessonDate)})` : ` de la leçon du ${shortDayFr(e.lessonDate)}`}`;
}

/**
 * « Progression » of ONE authorised child (C1-C14, INDIVIDUAL_PROGRESS_AND_STATISTICS.md),
 * computed by PostgreSQL in one snapshot: counts, lists, dates and definitions only (no
 * percentage, score, mastery, streak or comparison). Unknown values read « — / Non observé »,
 * never 0. The session figures ignore the domain (labelled); the competency and observation
 * figures follow it. The complete session and observation histories load every page.
 */
export default async function ProgressPage({ params, searchParams }: { params: Promise<{ childId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { childId } = await params;
  const sp = await searchParams;
  const f = filters(sp);
  const ctx = await loadLearningChild(
    sp,
    async (a, tx, child) => {
      const stats = await orNull(() => childStats(tx, a, child.id, f.q));
      const t = await orNull(() => today(tx, a, child.id));
      // The competency list only for an adult who may record now (current grant, active profile).
      const comps = t?.canRecord && !child.archivedAt && child.activeEnrollment ? await orNull(() => childCompetencies(tx, a, child.id)) : null;
      return { stats, t, comps };
    },
    childId,
  );
  const pick = ctx.data;
  // TEKA-V2-P07B: a V2 family's progress is read from its V2 activity records.
  if (ctx.mode === "v2" && pick.kind === "ok" && pick.child.archivedAt === null) redirect(familyHref(`/app/pilote/progression?enfant=${pick.child.id}`, ctx.household.id));
  if (pick.kind !== "ok" || !pick.data.stats) notFound();
  const { child, siblings } = pick;
  const cls = learningClass(pick);
  const s: ChildStats = pick.data.stats;
  const t = pick.data.t;
  const comps = pick.data.comps;
  const hid = ctx.household.id;
  const enr = child.activeEnrollment;
  const p = s.period;
  const periodLabel = p.month ? monthFr(p.month) : p.from || p.to ? `${p.from ? `du ${dayFr(p.from)}` : "depuis le début"} ${p.to ? `au ${dayFr(p.to)}` : "à aujourd’hui"}` : "Depuis le début";
  const months: string[] = [];
  for (let m = "2026-09"; m <= s.today.slice(0, 7) && m <= "2027-07"; m = addMonths(m, 1)) months.push(m);
  const canCorrect = !!t?.canRecord && !child.archivedAt;
  const dt = s.sessions.declaredTime;
  const domainNote = p.domain ? `Domaine : ${DOMAIN_LABEL_FR[p.domain]}` : "Tous les domaines";
  return (
    <AppShell current="enfants" email={ctx.actor.email} household={ctx.household} households={ctx.households}>
      <div className="page-head">
        <Link className="back-link" href={familyHref(`/app/enfants/${child.id}`, hid)}>
          <Icon name="back" />
          Profil de {child.preferredName}
        </Link>
        <div className="kid-head">
          <ChildAvatar name={child.preferredName} level={enr?.level ?? null} archived={child.archivedAt !== null} size="lg" />
          <div>
            <h1>Progression de {child.preferredName}</h1>
            <p className="kid-id">
              {cls.line}
              {/* TEKA-V2-P07B1 (TD-1): a V1 level of a V2 household may be a placeholder: never listed as a class. */}
              {child.previousEnrollments.length > 0
                ? pick.classes.v2Household
                  ? " · inscriptions précédentes conservées"
                  : ` · inscriptions précédentes : ${child.previousEnrollments.map(enrollmentLine).join(", ")}`
                : ""}
            </p>
          </div>
        </div>
        <ChildSwitch siblings={siblings} current={child.id} href={(id) => `/app/enfants/${id}/progression`} householdId={hid} labels={cls.siblingLabels} />
      </div>
      <div className="stack-lg">
        {cls.managedByV2 && cls.v2 ? (
            <Notice tone="sage" icon="info" role="note">
              <p>{managedByV2Message(child.preferredName, cls.v2)}</p>
            </Notice>
          ) : null}
        <form className="card stack" method="get" aria-labelledby="filters-h">
          <h2 id="filters-h">Période et domaine</h2>
          <input type="hidden" name="foyer" value={hid} />
          <div className="filters">
            <div className="field">
              <label htmlFor="f-mois">Mois</label>
              <select id="f-mois" name="mois" className="select" defaultValue={p.month ?? ""}>
                <option value="">Aucun mois précis</option>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {monthFr(m)}
                    {m === s.today.slice(0, 7) ? " (en cours)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="f-du">Du</label>
              <input id="f-du" name="du" type="date" className="input" defaultValue={p.month ? "" : (p.from ?? "")} />
            </div>
            <div className="field">
              <label htmlFor="f-au">Au</label>
              <input id="f-au" name="au" type="date" className="input" defaultValue={p.month ? "" : (p.to ?? "")} />
            </div>
            <div className="field">
              <label htmlFor="f-dom">Domaine</label>
              <select id="f-dom" name="domaine" className="select" defaultValue={p.domain ?? ""}>
                <option value="">Tous les domaines</option>
                {STAT_DOMAINS.map((d) => (
                  <option key={d} value={d}>
                    {DOMAIN_LABEL_FR[d]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="row">
            <button type="submit" className="btn btn-primary">
              Afficher
            </button>
            <Link className="btn btn-quiet" href={familyHref(`/app/enfants/${child.id}/progression`, hid)}>
              Depuis le début, tous les domaines
            </Link>
          </div>
          <p className="small muted">Choisissez un mois, ou des dates précises. Les dates sont celles de Kinshasa.</p>
        </form>
        {f.issues.length > 0 ? (
          <Notice tone="ochre" icon="alert" role="alert">
            <p>
              <strong>Ces filtres n’ont pas été appliqués :</strong> {f.issues.join(" ")} Les chiffres ci-dessous sont depuis le début, tous domaines.
            </p>
          </Notice>
        ) : null}
        <Notice tone="sage" icon="info" role="note">
          <p>
            <strong>{periodLabel}</strong> · {domainNote}. Chaque enfant a sa propre progression : Teka ne compare jamais les enfants, et n’affiche ni score, ni pourcentage, ni note.
          </p>
        </Notice>

        {canCorrect && comps && t && comps.competencies.length > 0 ? (
          <section className="card stack" aria-labelledby="noter-h" id="noter">
            <h2 id="noter-h">Noter une observation spontanée</h2>
            <p className="small muted">
              Avec ou sans séance, même sans leçon publiée : une observation ne crée aucune séance et ne décide d’aucune réussite. Elle porte sur une compétence du niveau actuel de {child.preferredName}.
            </p>
            <ObservationForm key={`spontaneous:${child.id}`} childId={child.id} today={t.date} competencies={comps.competencies} suggested={[]} sessionId={null} />
          </section>
        ) : null}

        <section className="card stack" aria-labelledby="sess-h">
          <div className="card-head">
            <h2 id="sess-h">Séances</h2>
            <span className="small muted">Toutes les séances, quel que soit le domaine choisi</span>
          </div>
          <div className="stat-grid">
            <Tile value={s.sessions.learningDays.count} label="Journées d’apprentissage" definition="Jours réels où au moins une activité a été faite. Les jours avec seulement un début, une pause, une reprise ou une observation ne comptent pas ; deux adultes le même jour comptent une fois." />
            <Tile value={s.sessions.completedSessions} label="Séances terminées" sub="toutes les activités obligatoires faites" definition="Séances terminées avec toutes les activités obligatoires faites (une activité facultative non faite n’empêche pas une séance d’être terminée), comptées au jour où elles ont été terminées." />
            <Tile
              value={
                <>
                  {s.sessions.openSessions} · {s.sessions.endedPartialSessions}
                </>
              }
              label="En pause ou incomplètes"
              sub={`${plural(s.sessions.openSessions, "ouverte", "ouvertes")} · ${plural(s.sessions.endedPartialSessions, "terminée en partie", "terminées en partie")}`}
              definition="Séances encore ouvertes (en cours ou en pause), rattachées au dernier jour réel où quelque chose a été fait ; sans période, toutes les séances ouvertes. À part : les séances terminées en partie, au jour de leur fin."
            />
            <Tile value={s.sessions.activitiesDone} label="Activités faites" definition="Activités enregistrées comme faites, une fois par activité de séance, au jour réel où elles ont été faites. Un bloc de rattrapage compte pour l’activité qu’il remplace." />
            <Tile
              value={dt.minutes === null ? "—" : `${dt.minutes} min`}
              label="Temps déclaré (facultatif)"
              sub={dt.minutes === null ? `aucune durée déclarée${dt.sessionsClosed > 0 ? ` sur ${plural(dt.sessionsClosed, "séance terminée", "séances terminées")}` : ""}` : `déclaré pour ${dt.sessionsWithTime} séance(s) sur ${dt.sessionsClosed} terminée(s)`}
              definition="Somme des durées que les adultes ont déclarées en terminant une séance. « — » quand aucune durée n’a été déclarée : ce n’est jamais 0, et ce n’est pas une mesure d’attention."
            />
          </div>
          <h3>Historique mensuel</h3>
          {s.sessions.months.length === 0 ? (
            <p className="muted">Aucun mois à afficher pour cette période.</p>
          ) : (
            // Focusable named region: a table wider than a phone scrolls with the keyboard too.
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Historique mensuel des séances (défilement horizontal possible)">
              <table className="data-table">
                <caption className="sr-only">Historique mensuel des séances</caption>
                <thead>
                  <tr>
                    <th scope="col">Mois</th>
                    <th scope="col">Journées</th>
                    <th scope="col">Activités faites</th>
                    <th scope="col">Terminées</th>
                    <th scope="col">Ouvertes</th>
                    <th scope="col">Terminées en partie</th>
                  </tr>
                </thead>
                <tbody>
                  {s.sessions.months.map((m) => (
                    <tr key={m.month}>
                      <th scope="row">
                        {monthFr(m.month)}
                        {m.partial ? <span className="small muted"> (partiel)</span> : null}
                      </th>
                      <td className="num">{m.learningDays}</td>
                      <td className="num">{m.activitiesDone}</td>
                      <td className="num">{m.completedSessions}</td>
                      <td className="num">{m.openSessions}</td>
                      <td className="num">{m.endedPartialSessions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="small muted">Mois du calendrier de Kinshasa, selon les jours réels. Le mois en cours, ou un mois coupé par les dates choisies, est marqué « partiel ».</p>
        </section>

        <section className="card stack" aria-labelledby="comp-h">
          <div className="card-head">
            <h2 id="comp-h">Compétences travaillées</h2>
            <span className="small muted">{domainNote}</span>
          </div>
          <div className="stat-grid">
            <Tile value={s.competencies.introduced.length} label="Compétences découvertes" definition="Compétences rencontrées pour la toute première fois dans la période, par une activité faite de la leçon de la séance (ou, pour un rattrapage, de sa leçon d’origine). Un objectif seulement prévu au programme ne compte pas." />
            <Tile value={s.competencies.revisited.length} label="Compétences reprises" definition="Compétences retravaillées dans la période, un jour PLUS TARD que leur première rencontre (le même jour ne compte pas)." />
            <Tile value={s.competencies.workedCount} label="Travaillées dans la période" definition="Toutes les compétences rencontrées dans la période : découvertes ou reprises." />
          </div>
          {s.competencies.introduced.length > 0 ? (
            <details className="disclosure">
              <summary>
                Découvertes ({s.competencies.introduced.length})
                <Icon name="down" />
              </summary>
              <ul className="history disclosure-body">
                {s.competencies.introduced.map((c) => (
                  <li key={`${c.curriculumRevisionId}:${c.competencyId}`}>
                    <span>
                      {c.objectiveFr} <span className="small muted">({c.competencyId})</span>
                    </span>
                    <span className="small muted">{trace(c.firstExposure)}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {s.competencies.revisited.length > 0 ? (
            <details className="disclosure">
              <summary>
                Reprises ({s.competencies.revisited.length})
                <Icon name="down" />
              </summary>
              <ul className="history disclosure-body">
                {s.competencies.revisited.map((c) => (
                  <li key={`${c.curriculumRevisionId}:${c.competencyId}`}>
                    <span>
                      {c.objectiveFr} <span className="small muted">({c.competencyId}) · découverte le {dayFr(c.firstDate)}</span>
                    </span>
                    <span className="small muted">{c.exposures.map(trace).join(" ; ")}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>

        <section className="card stack" aria-labelledby="obs-h" id="observations">
          <div className="card-head">
            <h2 id="obs-h">Observations</h2>
            <span className="small muted">
              État au {dayFr(s.observations.asOf)} · {domainNote}
            </span>
          </div>
          <p className="small muted">
            Pour chaque compétence, la dernière observation comptée de chaque dimension, séparément, au {dayFr(s.observations.asOf)} (les observations plus anciennes comprises). Une observation remplacée par une correction ne compte plus ; « Démontré » ne s’affiche que s’il a été observé.
          </p>
          {s.observations.byCompetency.length === 0 ? (
            <p className="muted">Aucune observation comptée à cette date.</p>
          ) : (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Dernières observations comptées par compétence (défilement horizontal possible)">
              <table className="data-table">
                <caption className="sr-only">Dernières observations comptées par compétence</caption>
                <thead>
                  <tr>
                    <th scope="col">Compétence</th>
                    <th scope="col">La notion</th>
                    <th scope="col">Compréhension du français</th>
                    <th scope="col">Expression en français</th>
                    <th scope="col">Observations comptées</th>
                  </tr>
                </thead>
                <tbody>
                  {s.observations.byCompetency.map((c) => (
                    <tr key={`${c.curriculumRevisionId}:${c.competencyId}`}>
                      <th scope="row">
                        {c.objectiveFr} <span className="small muted">({c.competencyId})</span>
                      </th>
                      <td>
                        <Latest d={c.concept} labels={CONCEPT_LABEL} />
                      </td>
                      <td>
                        <Latest d={c.comprehension} labels={COMPREHENSION_LABEL} />
                      </td>
                      <td>
                        <Latest d={c.production} labels={PRODUCTION_LABEL} />
                      </td>
                      <td className="num">{c.effectiveCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h3>Seul ou avec aide (observations de la période)</h3>
          <div className="stat-grid">
            <Tile value={s.observations.help.independent} label="Seul ou seule" definition="Observations comptées de la période où l’enfant a réussi sans aide. « Non observé » n’est pas compté ; une observation remplacée non plus." />
            <Tile value={s.observations.help.prompted} label="Avec une relance" definition="Observations comptées de la période avec une relance de l’adulte." />
            <Tile value={s.observations.help.modelled} label="Après un modèle" definition="Observations comptées de la période après un modèle de l’adulte." />
          </div>
          <h3>Observations et traces</h3>
          <p className="small muted">
            Historique complet de la période : {plural(s.observationRecords.totalInPeriod, "enregistrement", "enregistrements")}, dont {s.observationRecords.effectiveInPeriod} compté(s) et {s.observationRecords.replacedInPeriod} remplacé(s) par une correction (conservés, non comptés).
          </p>
          {/* Keyed by child, period and domain only (a new scope is a new history). A new record saved elsewhere (spontaneous form) changes
              refreshToken, which reloads the rows IN PLACE: an open correction and its unconfirmed intent survive (C4-PENDING-CORRECTION-COUNT-REMOUNT). */}
          <ObservationHistory
            key={`${child.id}:${p.from}:${p.to}:${p.domain}`}
            childId={child.id}
            from={p.from}
            to={p.to}
            domain={p.domain}
            asOf={s.observations.asOf}
            today={s.today}
            canCorrect={canCorrect}
            refreshToken={`${s.observationRecords.totalInPeriod}:${s.observationRecords.effectiveInPeriod}:${s.observationRecords.replacedInPeriod}`}
          />
        </section>

        <section className="card stack" aria-labelledby="hist-h">
          <h2 id="hist-h">Historique des séances</h2>
          <p className="small muted">Toutes les séances de la période (jour de début), inscriptions précédentes comprises, avec la leçon de chacune telle qu’elle était.</p>
          <SessionHistory key={`${child.id}:${p.from}:${p.to}`} childId={child.id} householdId={hid} from={p.from} to={p.to} currentEnrollmentId={enr?.id ?? null} />
        </section>
      </div>
    </AppShell>
  );
}
