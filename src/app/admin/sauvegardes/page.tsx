import type { Metadata } from "next";
import { AdminShell, SaTitle } from "@/components/admin/AdminShell";
import { fmtDateTime } from "@/components/admin/format";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { backupStatus } from "@/server/admin/backups";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · sauvegardes" };
export const dynamic = "force-dynamic";

/** Module 10: backup and restoration status, from the receipts the ops tooling writes (no secret, no path). */
export default async function AdminBackups() {
  const page = await withAdminPage(() => Promise.resolve(null));
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  const s = await backupStatus();
  return (
    <AdminShell current="sauvegardes">
      <SaTitle lede="Reçus des répétitions de sauvegarde et de restauration (outil de sauvegarde des médias et de la base). Lecture seule : aucune clé, aucun chemin, aucun contenu sauvegardé n’est lu.">
        Sauvegardes et restauration
      </SaTitle>
      {s.state === "not_configured" ? (
        <p className="notice notice-ochre">Aucun dossier de reçus n’est configuré sur ce serveur (TEKA_SUPERADMIN_BACKUP_EVIDENCE).</p>
      ) : s.state === "unreadable" ? (
        <p className="notice notice-danger">Le dossier de reçus configuré est illisible.</p>
      ) : s.runs.length === 0 ? (
        <p className="notice">Aucune répétition enregistrée.</p>
      ) : (
        <section className="card stack" aria-labelledby="runs-h">
          <h2 id="runs-h">Dernières répétitions ({s.runs.length})</h2>
          <div className="table-wrap" role="region" aria-labelledby="runs-h" tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Répétition</th>
                  <th scope="col">Résultat</th>
                  <th scope="col">Étapes</th>
                  <th scope="col">Vérifications</th>
                  <th scope="col">Version du code</th>
                </tr>
              </thead>
              <tbody>
                {s.runs.map((r) => (
                  <tr key={r.name}>
                    <td>{r.receipt ? fmtDateTime(r.receipt.at) : r.stamp}</td>
                    <td>
                      {r.receipt ? (
                        <span className={`tag ${r.receipt.exit === 0 ? "sa-ok" : "sa-bad"}`}>{r.receipt.exit === 0 ? "Réussie" : `Échec (code ${r.receipt.exit})`}</span>
                      ) : (
                        <span className="tag sa-warn">Reçu absent ou illisible</span>
                      )}
                    </td>
                    <td>{r.steps ? `${r.steps.passed}/${r.steps.total} conformes${r.steps.failed ? `, ${r.steps.failed} non conforme(s)` : ""}` : "—"}</td>
                    <td>
                      {r.verify.length
                        ? r.verify.map((v, i) => (
                            <span key={i} className={`tag ${v.ok ? "sa-ok" : "sa-bad"}`}>
                              {v.deep ? "Vérif. complète" : "Vérif."} {v.ok ? "OK" : `${v.problemCount} problème(s)`} · {v.objectsChecked} objet(s)
                            </span>
                          ))
                        : "—"}
                    </td>
                    <td>{r.commit ? <code className="hash">{r.commit.slice(0, 12)}</code> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">Une répétition locale réussie ne prouve pas qu’une copie hors site existe en production : cette installation reste à autoriser par la personne propriétaire.</p>
        </section>
      )}
    </AdminShell>
  );
}
