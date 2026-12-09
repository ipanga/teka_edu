import type { Metadata } from "next";
import Link from "next/link";
import { EditorialShell, EdTitle } from "@/components/editorial/EditorialShell";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { withEditorialPage } from "@/server/pages/editorial";
import { pilotPageState } from "@/server/v2/pilot/editorial";
import { pilotReferenceView } from "@/server/v2/pilot/journal";
import { pilotProgrammeView } from "@/server/v2/pilot/programme";

export const metadata: Metadata = { title: "Programme · tableau de bord" };
export const dynamic = "force-dynamic";

const DAY_FR = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const MONTH_FR = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const GRADES = [
  ["PS", "Petite section"],
  ["MS", "Moyenne section"],
  ["GS", "Grande section"],
] as const;
const ELIGIBILITY_FR: Record<string, string> = {
  isolated_evaluation_only: "évaluation isolée seulement (droits de diffusion non validés)",
  invited_household_pilot: "pilote des foyers invités",
  unknown: "non renseigné",
};

/**
 * Human gates before any production use. Ids and state copied from docs/v2-phase06/OPEN-GATES.md (all OPEN on 2026-12-08); this page
 * never closes a gate (only the owner, an educator, a qualified listener or a rights holder can).
 */
const GATES: { id: string; label: string }[] = [
  { id: "G4", label: "Droits : images, voix, sons, crédits (questionnaire du propriétaire)" },
  { id: "G5a", label: "Revue pédagogique par une enseignante ou un enseignant" },
  { id: "G5b", label: "Écoute française qualifiée de l’audio" },
  { id: "G5c", label: "Sons réels et phonèmes enregistrés (source à choisir)" },
  { id: "G5d", label: "Revue des illustrations" },
  { id: "G5e", label: "Essais encadrés avec des enfants (5 au plus)" },
  { id: "G5f", label: "Appareils réels et accessibilité (Safari, lecteur d’écran)" },
  { id: "G5g", label: "Acceptation visuelle du propriétaire" },
  { id: "G6", label: "Surveillance de 14 jours" },
  { id: "G9", label: "Autorisation du pilote contrôlé (5 foyers au plus)" },
  { id: "G10", label: "Essais personnels du propriétaire (Phase 07-A/07-B)" },
  { id: "G11", label: "Choix de la voix (B retenue provisoirement, non approuvée)" },
];

/**
 * TEKA-V2-P07B « Programme » overview of the pedagogical area: the lessons per month and class against the school
 * calendar, the media inventory and its release eligibility, and the open human gates; 07-B.1: the grades, academic years
 * and calendar versions the platform knows (pilotReferenceView). Read only; the same access as
 * /pedagogie/pilote (MFA staff session, editorial SQL roles, pilot gate).
 */
export default async function ProgrammeDashboard() {
  const page = await withEditorialPage(async ({ tx, scope }) => {
    const gate = await pilotPageState(tx, scope);
    return { gate, view: gate.state === "ok" ? await pilotProgrammeView(tx) : null, ref: gate.state === "ok" ? await pilotReferenceView(tx) : null };
  });
  if (page.kind === "closed") return <StaffAreaPage area="pedagogie" />;
  const { view, ref } = page.data;
  const crumbs = [
    { href: "/pedagogie", label: "Paquets mensuels" },
    { href: "/pedagogie/pilote", label: "Éditions" },
  ];
  const totals = GRADES.map(([g]) => (view?.months ?? []).reduce((n, m) => n + (m.grades[g]?.visibleDays ?? 0), 0));
  return (
    <EditorialShell roles={page.roles} actor={page.actor.userId} scope={page.scope} crumbs={crumbs}>
      <div className="page-head">
        <EdTitle>Programme : tableau de bord</EdTitle>
        <p className="lede">Lecture seule. Leçons par mois et par classe, comparées au calendrier scolaire ; inventaire des médias ; validations humaines encore ouvertes.</p>
      </div>
      {!view ? (
        <p className="notice">Le tableau de bord n’est disponible que sur une base de test, avec le pilote éditorial activé.</p>
      ) : (
        <div className="stack-lg">
          <section className="card stack" aria-labelledby="prog-h">
            <h2 id="prog-h">Leçons publiées par mois</h2>
            <p className="muted">
              Calendrier {view.calendar ? `${view.calendar.profileId}, version ${view.calendar.versionNo}` : "introuvable"}. « Jours couverts » : jours
              d’école ayant une leçon visible. Total : {GRADES.map(([, l], i) => `${l} ${totals[i]}`).join(" · ")}.
            </p>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Mois</th>
                    <th scope="col">Jours d’école (dont vacances facultatives)</th>
                    {GRADES.map(([g, l]) => (
                      <th key={g} scope="col">
                        {l} : jours couverts · éditions
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {view.months.map((m) => (
                    <tr key={m.month}>
                      <th scope="row">
                        <Link className="ed-row-link" href={`/pedagogie/pilote?mois=${m.month}`}>{MONTH_FR.format(new Date(`${m.month}-01T00:00:00Z`))}</Link>
                      </th>
                      <td>
                        {m.eligibleDays} ({m.vacationDays})
                      </td>
                      {GRADES.map(([g]) => {
                        const c = m.grades[g];
                        const gap = c ? m.eligibleDays - c.visibleDays : m.eligibleDays;
                        return (
                          <td key={g}>
                            {c ? `${c.visibleDays} · ${c.editions}` : "—"}
                            {gap > 0 ? <span className="tag tag-ochre"> {gap} sans leçon</span> : <span className="tag"> complet</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          {ref ? (
            <section className="card stack" aria-labelledby="ref-h">
              <h2 id="ref-h">Classes, années scolaires et calendriers</h2>
              <p className="muted">Données de référence, en lecture seule. Les modifier reste une opération d’exploitation encadrée (hors de cette page).</p>
              <div className="table-wrap">
                <table className="data-table">
                  <caption className="sr-only">Classes</caption>
                  <thead>
                    <tr>
                      <th scope="col">Classe</th>
                      <th scope="col">Code</th>
                      <th scope="col">État</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ref.grades.map((g) => (
                      <tr key={g.code}>
                        <td>{g.displayName}</td>
                        <td>{g.code}</td>
                        <td>{g.active ? <span className="tag">active</span> : <span className="tag tag-ochre">inactive</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <caption className="sr-only">Années scolaires et versions de calendrier</caption>
                  <thead>
                    <tr>
                      <th scope="col">Année scolaire</th>
                      <th scope="col">Du … au …</th>
                      <th scope="col">Calendriers (version, état de la publication)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ref.academicYears.map((y) => (
                      <tr key={y.id}>
                        <td>{y.id}</td>
                        <td>
                          {DAY_FR.format(new Date(`${y.startDate}T00:00:00Z`))} – {DAY_FR.format(new Date(`${y.endDate}T00:00:00Z`))}
                        </td>
                        <td>
                          {ref.calendars.filter((c) => c.academicYearId === y.id).map((c) => `${c.profileId} v${c.versionNo} (${c.releaseStatus === "published" ? "publié" : c.releaseStatus})`).join(" · ") || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
          <section className="card stack" aria-labelledby="media-h">
            <h2 id="media-h">Médias</h2>
            {view.media ? (
              <>
                <p>
                  {view.media.illustrations} illustrations et {view.media.audio} fichiers audio distincts, dans {view.media.manifests} manifestes (les anciens
                  manifestes sont gardés : les éditions historiques continuent de trouver leurs médias).
                </p>
                <ul className="list-dots">
                  {Object.entries(view.media.byEligibility).map(([k, n]) => (
                    <li key={k}>
                      {n} : {ELIGIBILITY_FR[k] ?? k}
                    </li>
                  ))}
                </ul>
                <p className="muted">Une vérification automatique ne remplace ni l’écoute qualifiée ni la validation des droits.</p>
              </>
            ) : (
              <p className="muted">Inventaire indisponible : le magasin de médias n’est pas configuré sur ce serveur.</p>
            )}
          </section>
          <section className="card stack" aria-labelledby="gates-h">
            <h2 id="gates-h">Validations humaines avant toute production</h2>
            <p className="muted">État déclaré dans docs/v2-phase06/OPEN-GATES.md. Cette page ne valide rien.</p>
            <ul className="list-plain">
              {GATES.map((g) => (
                <li key={g.id}>
                  <span className="tag tag-ochre">ouvert</span> <strong>{g.id}</strong> : {g.label}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </EditorialShell>
  );
}
