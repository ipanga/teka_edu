import type { Metadata } from "next";
import Link from "next/link";
import { EditorialShell, EdTitle } from "@/components/editorial/EditorialShell";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { withEditorialPage } from "@/server/pages/editorial";
import { pilotPageState } from "@/server/v2/pilot/editorial";
import { pilotProgrammeView } from "@/server/v2/pilot/programme";

export const metadata: Metadata = { title: "Programme · tableau de bord" };
export const dynamic = "force-dynamic";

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
 * Human gates before any production use. Their state is the one recorded in docs/v2-phase06/OPEN-GATES.md; this page
 * never closes a gate (only the owner, an educator, a qualified listener or a rights holder can).
 */
const GATES: { id: string; label: string }[] = [
  { id: "G4", label: "Validation pédagogique par une enseignante ou un enseignant" },
  { id: "G5a–G5g", label: "Droits : illustrations, voix (modèle et enregistrements), sons, provenance" },
  { id: "G6", label: "Écoute française qualifiée de l’audio" },
  { id: "G9", label: "Essais encadrés avec des enfants et des appareils réels" },
  { id: "G10", label: "Essais personnels du propriétaire (Phase 07-A/07-B)" },
  { id: "G11", label: "Choix de la voix (B retenue provisoirement, non approuvée)" },
];

/**
 * TEKA-V2-P07B « Programme » overview of the pedagogical area: the lessons per month and class against the school
 * calendar, the media inventory and its release eligibility, and the open human gates. Read only; the same access as
 * /pedagogie/pilote (MFA staff session, editorial SQL roles, pilot gate).
 */
export default async function ProgrammeDashboard() {
  const page = await withEditorialPage(async ({ tx, scope }) => {
    const gate = await pilotPageState(tx, scope);
    return { gate, view: gate.state === "ok" ? await pilotProgrammeView(tx) : null };
  });
  if (page.kind === "closed") return <StaffAreaPage area="pedagogie" />;
  const { view } = page.data;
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
              d’école ayant une leçon visible. Total : {GRADES.map(([g, l], i) => `${l} ${totals[i]}`).join(" · ")}.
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
                        <Link href={`/pedagogie/pilote?mois=${m.month}`}>{MONTH_FR.format(new Date(`${m.month}-01T00:00:00Z`))}</Link>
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
