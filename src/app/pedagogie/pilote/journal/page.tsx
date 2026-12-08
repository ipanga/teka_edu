import type { Metadata } from "next";
import Link from "next/link";
import { EditorialShell, EdTitle } from "@/components/editorial/EditorialShell";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { withEditorialPage } from "@/server/pages/editorial";
import { pilotPageState } from "@/server/v2/pilot/editorial";
import { parsePilotJournalFilters, pilotJournalView, PILOT_JOURNAL_KINDS, type PilotJournalKind } from "@/server/v2/pilot/journal";

export const metadata: Metadata = { title: "Journal des publications" };
export const dynamic = "force-dynamic";

const KIND_FR: Record<PilotJournalKind, string> = { published: "Publiée", withdrawn: "Retirée", superseded: "Remplacée" };
const ROLE_FR = { pedagogical_admin: "administration pédagogique", editorial_owner: "responsable du contenu" } as const;
const RESUME_FR = { resume_allowed: "reprise des séances commencées autorisée", closed: "séances commencées fermées" } as const;
const GRADES = [
  ["PS", "Petite section"],
  ["MS", "Moyenne section"],
  ["GS", "Grande section"],
] as const;
const WHEN = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kinshasa" });
const DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * TEKA-V2-P07B1 (owner §7): the publication journal of the pilot, across all editions (published, withdrawn, superseded),
 * newest first. Read only; the same access as /pedagogie/pilote (withEditorialPage: MFA staff session, SQL class,
 * editorial SQL roles; then the pilot gate pilotPageState). Data: teka_v2_pilot.edition_event under its existing staff
 * RLS policy. Other staff members are never named, only their role.
 */
export default async function PilotJournalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filters = parsePilotJournalFilters(await searchParams);
  const page = await withEditorialPage(async ({ tx, actor, scope }) => {
    const gate = await pilotPageState(tx, scope);
    return { gate, view: gate.state === "ok" ? await pilotJournalView(tx, actor, filters) : null };
  });
  if (page.kind === "closed") return <StaffAreaPage area="pedagogie" />;
  const { view } = page.data;
  const crumbs = [
    { href: "/pedagogie", label: "Paquets mensuels" },
    { href: "/pedagogie/pilote", label: "Éditions" },
  ];
  const href = (patch: Partial<Record<"type" | "classe" | "mois", string | null>>) => {
    const q = new URLSearchParams();
    const next = { type: filters.kind, classe: filters.grade, mois: filters.month, ...patch };
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `/pedagogie/pilote/journal?${s}` : "/pedagogie/pilote/journal";
  };
  return (
    <EditorialShell roles={page.roles} actor={page.actor.userId} scope={page.scope} crumbs={crumbs}>
      <div className="page-head">
        <EdTitle>Journal des publications</EdTitle>
        <p className="lede">Lecture seule. Chaque publication, retrait ou remplacement d’une édition du pilote, du plus récent au plus ancien.</p>
      </div>
      {!view ? (
        <p className="notice">Le journal n’est disponible que sur une base de test, avec le pilote éditorial activé et un rôle éditorial.</p>
      ) : (
        <div className="stack-lg">
          <section className="card stack" aria-labelledby="jr-filter-h">
            <h2 id="jr-filter-h">Filtrer</h2>
            <p className="muted">
              En tout : {view.counts.published} publication(s), {view.counts.withdrawn} retrait(s), {view.counts.superseded} remplacement(s).
            </p>
            <nav aria-label="Type d’événement" className="ed-filter">
              <Link className={`btn btn-sm ${filters.kind === null ? "btn-secondary" : "btn-quiet"}`} aria-current={filters.kind === null ? "page" : undefined} href={href({ type: null })}>
                Tous
              </Link>
              {PILOT_JOURNAL_KINDS.map((k) => (
                <Link key={k} className={`btn btn-sm ${filters.kind === k ? "btn-secondary" : "btn-quiet"}`} aria-current={filters.kind === k ? "page" : undefined} href={href({ type: k })}>
                  {KIND_FR[k]}
                </Link>
              ))}
            </nav>
            <nav aria-label="Classe" className="ed-filter">
              <Link className={`btn btn-sm ${filters.grade === null ? "btn-secondary" : "btn-quiet"}`} aria-current={filters.grade === null ? "page" : undefined} href={href({ classe: null })}>
                Toutes les classes
              </Link>
              {GRADES.map(([g, l]) => (
                <Link key={g} className={`btn btn-sm ${filters.grade === g ? "btn-secondary" : "btn-quiet"}`} aria-current={filters.grade === g ? "page" : undefined} href={href({ classe: g })}>
                  {l}
                </Link>
              ))}
            </nav>
          </section>
          <section className="card stack" aria-labelledby="jr-h">
            <h2 id="jr-h">Événements ({view.entries.length})</h2>
            {view.truncated ? <p role="status">Liste tronquée : seuls les {view.entries.length} événements les plus récents sont affichés.</p> : null}
            {view.entries.length === 0 ? (
              <p className="muted">Aucun événement pour ce filtre.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table jr-table">
                  <thead>
                    <tr>
                      <th scope="col">Quand</th>
                      <th scope="col">Événement</th>
                      <th scope="col">Leçon</th>
                      <th scope="col">Par</th>
                      <th scope="col">Détail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.entries.map((e) => (
                      <tr key={`${e.edition.id}-${e.kind}`}>
                        <td className="jr-when">{WHEN.format(new Date(e.recordedAt))}</td>
                        <td>
                          <span className={e.kind === "published" ? "tag" : "tag tag-ochre"}>{KIND_FR[e.kind]}</span>
                          {e.correction ? <span className="small muted"> (correction)</span> : null}
                        </td>
                        <td>
                          <Link href={`/pedagogie/pilote/edition/${e.edition.id}`}>{e.edition.titleFr ?? e.edition.lessonKey}</Link>
                          <br />
                          <span className="small muted">
                            {e.edition.gradeCode} · {DAY.format(new Date(`${e.edition.assignmentDate}T00:00:00Z`))} · version {e.edition.versionNo}
                          </span>
                        </td>
                        <td>{e.byMe ? "vous" : ROLE_FR[e.actorRole]}</td>
                        <td className="small ed-events">
                          {e.resumePolicy ? <p>{RESUME_FR[e.resumePolicy]}</p> : null}
                          {e.reason && e.reason.length > 80 ? (
                            <details>
                              <summary>Motif enregistré</summary>
                              <p className="muted">{e.reason}</p>
                            </details>
                          ) : e.reason ? (
                            <p className="muted">{e.reason}</p>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </EditorialShell>
  );
}
