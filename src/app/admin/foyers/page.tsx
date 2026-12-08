import type { Metadata } from "next";
import Link from "next/link";
import { AdminShell, SaTitle } from "@/components/admin/AdminShell";
import { fmtDate, shortRef } from "@/components/admin/format";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { adminHouseholds } from "@/server/admin/service";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · foyers" };
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STATUS_FR: Record<string, string> = { active: "Actif", deletion_scheduled: "Suppression programmée" };

/** Module 2: households and accounts. Opaque references and counts only (no name, e-mail or child data). */
export default async function AdminHouseholds({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const after = typeof sp.apres === "string" && UUID.test(sp.apres) ? sp.apres : null;
  const page = await withAdminPage(({ tx }) => adminHouseholds(tx, after));
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  const { rows, next } = page.data;
  return (
    <AdminShell current="foyers">
      <SaTitle lede="Chaque foyer est désigné par une référence opaque. Aucun nom de foyer, adresse e-mail, prénom ou date de naissance n’est affiché.">Foyers et comptes</SaTitle>
      <section className="card stack" aria-labelledby="hh-h">
        <h2 id="hh-h">Foyers ({rows.length} sur cette page)</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Référence</th>
                <th scope="col">Statut</th>
                <th scope="col">Créé le</th>
                <th scope="col">Responsables</th>
                <th scope="col">Aidants</th>
                <th scope="col">Enfants actifs</th>
                <th scope="col">Archivés</th>
                <th scope="col">Inscriptions V2 ouvertes</th>
                <th scope="col">V1 ouvertes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.householdId}>
                  <td>
                    <code className="hash">{shortRef(r.householdId)}</code>
                  </td>
                  <td>{STATUS_FR[r.status] ?? r.status}</td>
                  <td>{fmtDate(r.createdOn)}</td>
                  <td className="num">{r.owners}</td>
                  <td className="num">{r.caregivers}</td>
                  <td className="num">{r.childrenActive}</td>
                  <td className="num">{r.childrenArchived}</td>
                  <td className="num">{r.v2Open}</td>
                  <td className="num">{r.v1Open}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <nav className="sa-pager" aria-label="Pages des foyers">
          {after ? <Link href="/admin/foyers">Première page</Link> : null}
          {next ? (
            <Link className="btn btn-secondary" href={`/admin/foyers?apres=${next}`}>
              Page suivante
            </Link>
          ) : (
            <span className="muted">Fin de la liste.</span>
          )}
        </nav>
      </section>
    </AdminShell>
  );
}
