import type { Metadata } from "next";
import { AdminShell, SaTitle } from "@/components/admin/AdminShell";
import { fmtMonth } from "@/components/admin/format";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { calendarViews, GRADES, OPEN_GATES, publishedCalendar, readiness, type ReadinessState } from "@/server/admin/programme";
import { adminCalendarVersions, adminLessonInventory } from "@/server/admin/service";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · préparation de la publication" };
export const dynamic = "force-dynamic";

const STATE: Record<ReadinessState, { label: string; cls: string }> = {
  complete: { label: "Complet", cls: "sa-ok" },
  partial: { label: "Partiel", cls: "sa-warn" },
  empty: { label: "Aucune leçon", cls: "sa-bad" },
  no_school_day: { label: "Pas d’école", cls: "sa-info" },
};

/** Module 8: editorial publication readiness (coverage vs the school calendar, open human gates). Read only. */
export default async function AdminReadiness() {
  const page = await withAdminPage(async ({ tx }) => {
    const cal = publishedCalendar(calendarViews(await adminCalendarVersions(tx)));
    return { cal, months: readiness(cal, await adminLessonInventory(tx)) };
  });
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  const { cal, months } = page.data;
  return (
    <AdminShell current="publication">
      <SaTitle lede="Couverture des jours d’école par des leçons visibles, par mois et par classe, et validations humaines encore ouvertes. « Complet » ne veut pas dire « prêt pour la production ».">
        Préparation de la publication
      </SaTitle>
      <div className="stack-lg">
        <section className="card stack" aria-labelledby="cov-h">
          <h2 id="cov-h">Couverture {cal ? `(${cal.profileId}, version ${cal.versionNo})` : "(aucun calendrier publié)"}</h2>
          <div className="table-wrap" role="region" aria-labelledby="cov-h" tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Mois</th>
                  {GRADES.map(([g, l]) => (
                    <th key={g} scope="col">
                      {l}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.month}>
                    <td>{fmtMonth(m.month)}</td>
                    {GRADES.map(([g]) => {
                      const c = m.grades[g]!;
                      return (
                        <td key={g}>
                          <span className={`tag ${STATE[c.state].cls}`}>{STATE[c.state].label}</span>
                          <br />
                          <span className="muted">
                            {c.visibleDays}/{c.schoolDays} jours{c.corrections ? ` · ${c.corrections} correction(s)` : ""}
                            {c.withdrawn ? ` · ${c.withdrawn} retrait(s)` : ""}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card stack" aria-labelledby="gates-h">
          <h2 id="gates-h">Validations humaines ouvertes</h2>
          <p className="muted">Seules la personne propriétaire, une enseignante, une écoute qualifiée ou les ayants droit peuvent les fermer ; cette console ne le peut pas.</p>
          <ul className="stack">
            {OPEN_GATES.map((g) => (
              <li key={g.id}>
                <span className="tag sa-warn">{g.id} · ouverte</span> {g.label}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </AdminShell>
  );
}
