import type { Metadata } from "next";
import Link from "next/link";
import { AdminShell, SaTitle, Stat } from "@/components/admin/AdminShell";
import { fmtDateTime } from "@/components/admin/format";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { Icon } from "@/components/ui/Icon";
import { backupStatus } from "@/server/admin/backups";
import { adminMediaInventory } from "@/server/admin/media";
import { adminMediaReviews, adminOverview } from "@/server/admin/service";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · tableau de bord" };
export const dynamic = "force-dynamic";

/** Module 1: dashboard and system status (counts only; no personal data). */
export default async function AdminDashboard() {
  const page = await withAdminPage(async ({ tx }) => ({ o: await adminOverview(tx), reviews: await adminMediaReviews(tx) }));
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  const { o, reviews } = page.data;
  const [media, backups] = await Promise.all([adminMediaInventory(reviews), backupStatus()]);
  const lastRun = backups.state === "ok" ? backups.runs[0] : undefined;
  return (
    <AdminShell current="tableau">
      <SaTitle lede="Vue d’ensemble en lecture seule : des nombres, jamais de nom d’enfant, d’adresse ni de date de naissance.">Tableau de bord</SaTitle>
      <div className="stack-lg">
        <section className="card stack" aria-labelledby="sys-h">
          <h2 id="sys-h">État du système</h2>
          <dl className="sa-kv">
            <dt>Base de données</dt>
            <dd>
              <span className={`tag ${o.databaseClass === "fictional_fixture" ? "sa-info" : "sa-bad"}`}>{o.databaseClass === "fictional_fixture" ? "Base locale fictive (fictional_fixture)" : o.databaseClass}</span>
            </dd>
            <dt>Console</dt>
            <dd>Mode local de test uniquement (désactivée dans toute version de diffusion).</dd>
            <dt>Médias servis</dt>
            <dd>{media.ok ? `${media.manifests.length} manifeste(s), ${media.assets.length} version(s) de média distinctes${media.disputed ? `, ${media.disputed} référence(s) en conflit` : ""}` : "Magasin de médias indisponible sur ce serveur"}</dd>
            <dt>Dernière répétition de sauvegarde</dt>
            <dd>
              {backups.state === "not_configured"
                ? "Non configurée sur ce serveur"
                : backups.state === "unreadable"
                  ? "Reçus illisibles"
                  : lastRun?.receipt
                    ? `${fmtDateTime(lastRun.receipt.at)} · code de sortie ${lastRun.receipt.exit} · ${lastRun.steps ? `${lastRun.steps.passed}/${lastRun.steps.total} étapes conformes` : "étapes illisibles"}`
                    : "Aucune"}
            </dd>
          </dl>
        </section>
        <section className="stack" aria-labelledby="num-h">
          <h2 id="num-h">Chiffres clés</h2>
          <div className="stat-grid">
            <Stat value={o.householdsActive} label="Foyers actifs" sub={o.householdsOther ? `${o.householdsOther} autre(s) statut(s)` : undefined} />
            <Stat value={o.familyAdults} label="Adultes membres d’un foyer" />
            <Stat value={o.childrenActive} label="Enfants actifs" sub={`${o.childrenArchived} archivé(s)`} />
            <Stat value={o.v2EnrollmentsOpen} label="Inscriptions V2 ouvertes" sub={`${o.v1EnrollmentsOpen} inscription(s) V1 ouverte(s)`} />
            <Stat value={o.visibleEditions} label="Leçons visibles (éditions)" sub={`${o.editions} édition(s) au total`} />
            <Stat value={o.staffGrants.superadmin + o.staffGrants.pedagogical_admin + o.staffGrants.editorial_owner} label="Rôles du personnel actifs" sub={`${o.staffGrants.superadmin} superadmin · ${o.staffGrants.pedagogical_admin} pédagogie · ${o.staffGrants.editorial_owner} contenu · ${o.staffGrantsRevoked} révoqué(s)`} />
            <Stat value={o.mediaReviewEvents} label="Décisions de revue des médias" />
          </div>
        </section>
        <section className="card stack" aria-labelledby="gate-h">
          <h2 id="gate-h">Rappel</h2>
          <p className="notice notice-ochre">
            <Icon name="info" />
            <span className="notice-body">
              {/* TEKA-V2-P07D: one inline run (a <span>: the notice is a <p>), so the link stays inside the sentence; the
                  notice grid made the bare link a full-width row of its own. */}
              <span>
                Cette console ne ferme aucune validation humaine (G4, G5a–g, G6, G9, G10, G11) et ne rend aucun média diffusable. Voir{" "}
                <Link href="/admin/publication">Préparation de la publication</Link>.
              </span>
            </span>
          </p>
        </section>
      </div>
    </AdminShell>
  );
}
