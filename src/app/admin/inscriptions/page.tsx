import type { Metadata } from "next";
import { AdminShell, SaTitle } from "@/components/admin/AdminShell";
import { GRADE_FR } from "@/components/admin/format";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { adminEnrollmentSummary } from "@/server/admin/service";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · inscriptions" };
export const dynamic = "force-dynamic";

const SOURCE_FR = { v2: "Classes V2", v1: "Niveaux V1", none: "Sans inscription ouverte" } as const;

/** Module 3: child enrollment, class and academic year (counts only). */
export default async function AdminEnrollments() {
  const page = await withAdminPage(({ tx }) => adminEnrollmentSummary(tx));
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  const rows = page.data;
  const none = rows.find((r) => r.source === "none")?.open ?? 0;
  return (
    <AdminShell current="inscriptions">
      <SaTitle lede="Nombres d’inscriptions par année scolaire et par classe. Aucune donnée individuelle d’enfant n’est lue ici.">Inscriptions, classes et années scolaires</SaTitle>
      <div className="stack-lg">
        {(["v2", "v1"] as const).map((src) => (
          <section key={src} className="card stack" aria-labelledby={`enr-${src}`}>
            <h2 id={`enr-${src}`}>{SOURCE_FR[src]}</h2>
            <div className="table-wrap" role="region" aria-labelledby={`enr-${src}`} tabIndex={0}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Année scolaire</th>
                    <th scope="col">Classe</th>
                    <th scope="col">Ouvertes</th>
                    <th scope="col">Clôturées</th>
                  </tr>
                </thead>
                <tbody>
                  {rows
                    .filter((r) => r.source === src)
                    .map((r) => (
                      <tr key={`${r.academicYearId}-${r.grade}`}>
                        <td>{r.academicYearId}</td>
                        <td>{(r.grade && GRADE_FR[r.grade]) ?? r.grade}</td>
                        <td className="num">{r.open}</td>
                        <td className="num">{r.closed}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
        <p className="notice">
          <span className="notice-body">Enfants actifs sans aucune inscription ouverte (ni V1 ni V2) : {none}.</span>
        </p>
      </div>
    </AdminShell>
  );
}
