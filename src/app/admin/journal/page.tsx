import type { Metadata } from "next";
import { AdminShell, PendingSecurity, SaTitle } from "@/components/admin/AdminShell";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · journal d’audit" };
export const dynamic = "force-dynamic";

/**
 * Module 9: restricted audit records. audit_event stays write-only for the runtime role until the SECURITY stream's
 * restricted read (branch claude/v2-p07c-security) is merged; this page reads nothing until then.
 */
export default async function AdminAudit() {
  const page = await withAdminPage(() => Promise.resolve(null));
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  return (
    <AdminShell current="journal">
      <SaTitle lede="Journal d’audit restreint : qui a fait quelle opération sensible, quand, avec quel résultat.">Journal d’audit</SaTitle>
      <PendingSecurity
        what="La lecture restreinte du journal d’audit est construite par le volet sécurité de la Phase 07-C. Les décisions de revue des médias prises ici y sont déjà inscrites (une ligne par décision), mais ne sont pas encore lisibles depuis la console."
        contract={
          <>
            Interface attendue : une lecture paginée réservée à la superadministration, colonnes explicites (date, action, résultat, type et référence de la
            cible, rôle de l’auteur), filtres par action et par période, sans adresse e-mail, mot de passe, code ni donnée d’enfant.
          </>
        }
      />
    </AdminShell>
  );
}
