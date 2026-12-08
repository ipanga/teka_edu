import type { Metadata } from "next";
import { AdminShell, PendingSecurity, SaTitle } from "@/components/admin/AdminShell";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { adminOverview } from "@/server/admin/service";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · rôles du personnel" };
export const dynamic = "force-dynamic";

/**
 * Module 7: user roles and staff-role revocation. The listing of grants with their holders and the revocation
 * operation (MFA, recent authentication, audit) are built by the SECURITY stream (branch claude/v2-p07c-security);
 * this page shows the role counts the console already has and the interface it will call once that branch is merged.
 */
export default async function AdminRoles() {
  const page = await withAdminPage(({ tx }) => adminOverview(tx));
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  const o = page.data;
  return (
    <AdminShell current="roles">
      <SaTitle lede="Rôles du personnel (superadministration, administration pédagogique, responsable du contenu) et leur révocation.">Rôles du personnel</SaTitle>
      <div className="stack-lg">
        <section className="card stack" aria-labelledby="cnt-h">
          <h2 id="cnt-h">Rôles actifs</h2>
          <ul className="row">
            <li className="tag sa-info">Superadministration : {o.staffGrants.superadmin}</li>
            <li className="tag sa-info">Administration pédagogique : {o.staffGrants.pedagogical_admin}</li>
            <li className="tag sa-info">Responsable du contenu : {o.staffGrants.editorial_owner}</li>
            <li className="tag sa-warn">Révoqués : {o.staffGrantsRevoked}</li>
          </ul>
        </section>
        <PendingSecurity
          what="La liste nominative des rôles et l’action « Révoquer » arrivent avec le volet sécurité de la Phase 07-C (opération serveur et API). Aucune révocation n’est possible depuis cette page pour l’instant."
          contract={
            <>
              Interface attendue : une lecture réservée à la superadministration (rôle, date d’attribution, date de révocation, personne désignée sans
              autre donnée), et une révocation avec motif, vérification en deux étapes, confirmation d’identité récente et une ligne du journal d’audit.
              Une personne ne peut pas révoquer son propre dernier rôle de superadministration.
            </>
          }
        />
      </div>
    </AdminShell>
  );
}
