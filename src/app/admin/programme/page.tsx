import type { Metadata } from "next";
import { AdminShell, SaTitle } from "@/components/admin/AdminShell";
import { fmtDate, fmtMonth } from "@/components/admin/format";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { calendarViews, GRADES, publishedCalendar } from "@/server/admin/programme";
import { adminCalendarVersions } from "@/server/admin/service";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · programme et calendrier" };
export const dynamic = "force-dynamic";

/** Module 4: curriculum reference data and the school calendar (read only; changes stay audited operator operations). */
export default async function AdminProgramme() {
  const page = await withAdminPage(async ({ tx }) => calendarViews(await adminCalendarVersions(tx)));
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  const views = page.data;
  const cal = publishedCalendar(views);
  return (
    <AdminShell current="programme">
      <SaTitle lede="Classes, versions du calendrier scolaire et jours d’école par mois. Lecture seule : toute modification reste une opération d’exploitation signée et journalisée.">
        Programme et calendrier
      </SaTitle>
      <div className="stack-lg">
        <section className="card stack" aria-labelledby="gr-h">
          <h2 id="gr-h">Classes</h2>
          <ul className="row">
            {GRADES.map(([g, l]) => (
              <li key={g} className="tag sa-info">
                {g} · {l}
              </li>
            ))}
          </ul>
        </section>
        <section className="card stack" aria-labelledby="cal-h">
          <h2 id="cal-h">Versions du calendrier</h2>
          <div className="table-wrap" role="region" aria-labelledby="cal-h" tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Profil</th>
                  <th scope="col">Version</th>
                  <th scope="col">Année</th>
                  <th scope="col">En vigueur le</th>
                  <th scope="col">Publication</th>
                  <th scope="col">Jours d’école</th>
                  <th scope="col">Jours fériés</th>
                </tr>
              </thead>
              <tbody>
                {views.map((v) => (
                  <tr key={`${v.profileId}-${v.versionNo}`}>
                    <td>{v.profileId}</td>
                    <td className="num">{v.versionNo}</td>
                    <td>{v.academicYearId}</td>
                    <td>{fmtDate(v.effectiveFrom)}</td>
                    <td>{v.releaseStatus === "published" ? "Publiée" : v.releaseStatus}</td>
                    <td className="num">{v.valid ? v.eligible : "invalide"}</td>
                    <td className="num">{v.holidays}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        {cal ? (
          <section className="card stack" aria-labelledby="month-h">
            <h2 id="month-h">
              Jours d’école par mois ({cal.profileId}, version {cal.versionNo})
            </h2>
            <div className="table-wrap" role="region" aria-labelledby="month-h" tabIndex={0}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Mois</th>
                    <th scope="col">Jours d’école</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(cal.eligibleByMonth)
                    .sort()
                    .map(([m, n]) => (
                      <tr key={m}>
                        <td>{fmtMonth(m)}</td>
                        <td className="num">{n}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <p className="notice notice-ochre">Aucun calendrier publié.</p>
        )}
      </div>
    </AdminShell>
  );
}
