import type { Metadata } from "next";
import Link from "next/link";
import { AdminShell, SaTitle } from "@/components/admin/AdminShell";
import { fmtDate, fmtDateTime, fmtMonth, GRADE_FR } from "@/components/admin/format";
import { ROLE_FR } from "@/components/admin/labels";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { adminEditionHistory, adminLessonInventory, validHistoryAt } from "@/server/admin/service";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · leçons et éditions" };
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KIND_FR = { published: "Publiée", withdrawn: "Retirée", superseded: "Remplacée" } as const;

/** Module 5: lesson inventory and edition history (actors by role only). */
export default async function AdminLessons({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const at = typeof sp.avant === "string" && validHistoryAt(sp.avant) ? sp.avant : null;
  const id = typeof sp.id === "string" && UUID.test(sp.id) ? sp.id : null;
  const cursor = at && id ? { at, id } : null;
  const page = await withAdminPage(async ({ tx }) => ({ inv: await adminLessonInventory(tx), hist: await adminEditionHistory(tx, cursor) }));
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  const { inv, hist } = page.data;
  return (
    <AdminShell current="lecons">
      <SaTitle lede="Éditions de leçons par mois et par classe, puis l’historique des publications, retraits et remplacements.">Leçons et historique des éditions</SaTitle>
      <div className="stack-lg">
        <section className="card stack" aria-labelledby="inv-h">
          <h2 id="inv-h">Inventaire</h2>
          <div className="table-wrap" role="region" aria-labelledby="inv-h" tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Mois</th>
                  <th scope="col">Classe</th>
                  <th scope="col">Éditions</th>
                  <th scope="col">Visibles</th>
                  <th scope="col">Jours couverts</th>
                  <th scope="col">Corrections</th>
                  <th scope="col">Retirées</th>
                  <th scope="col">Remplacées</th>
                </tr>
              </thead>
              <tbody>
                {inv.map((r) => (
                  <tr key={`${r.month}-${r.gradeCode}`}>
                    <td>{fmtMonth(r.month)}</td>
                    <td>{GRADE_FR[r.gradeCode] ?? r.gradeCode}</td>
                    <td className="num">{r.editions}</td>
                    <td className="num">{r.visible}</td>
                    <td className="num">{r.visibleDays}</td>
                    <td className="num">{r.corrections}</td>
                    <td className="num">{r.withdrawn}</td>
                    <td className="num">{r.superseded}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card stack" aria-labelledby="hist-h">
          <h2 id="hist-h">Historique des éditions</h2>
          <div className="table-wrap" role="region" aria-labelledby="hist-h" tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Enregistré</th>
                  <th scope="col">Événement</th>
                  <th scope="col">Leçon</th>
                  <th scope="col">Classe · date · créneau</th>
                  <th scope="col">Par (rôle)</th>
                  <th scope="col">Motif</th>
                </tr>
              </thead>
              <tbody>
                {hist.rows.map((e) => (
                  <tr key={e.eventId}>
                    <td>{fmtDateTime(e.recordedAt)}</td>
                    <td>
                      {KIND_FR[e.kind]}
                      {e.correction ? " (correction)" : ""}
                    </td>
                    <td>
                      {e.lessonKey} · v{e.versionNo}
                    </td>
                    <td>
                      {e.gradeCode} · {fmtDate(e.assignmentDate)} · {e.slot}
                    </td>
                    <td>{ROLE_FR[e.actorRole]}</td>
                    <td>{e.reason ? (e.reason.length > 160 ? `${e.reason.slice(0, 159)}…` : e.reason) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav className="sa-pager" aria-label="Pages de l’historique">
            {cursor ? <Link href="/admin/lecons">Événements les plus récents</Link> : null}
            {hist.next ? (
              <Link className="btn btn-secondary" href={`/admin/lecons?avant=${encodeURIComponent(hist.next.at)}&id=${hist.next.id}`}>
                Événements plus anciens
              </Link>
            ) : (
              <span className="muted">Début de l’historique atteint.</span>
            )}
          </nav>
        </section>
      </div>
    </AdminShell>
  );
}
