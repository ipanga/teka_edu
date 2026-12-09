import type { Metadata } from "next";
import Link from "next/link";
import { AdminShell, SaTitle } from "@/components/admin/AdminShell";
import { fmtDateTime } from "@/components/admin/format";
import { ROLE_FR } from "@/components/admin/labels";
import { StaffRevokeForm } from "@/components/admin/StaffRevokeForm";
import { StaffAreaPage } from "@/components/shell/StaffAreaDenied";
import { adminSecurityConfigured, listStaffGrants, type StaffGrantView } from "@/server/admin/security";
import { withAdminPage } from "@/server/pages/admin";

export const metadata: Metadata = { title: "Superadministration · rôles du personnel" };
export const dynamic = "force-dynamic";

const STATUS_FR: Record<string, string> = { active: "Compte actif", suspended: "Compte suspendu", disabled: "Compte désactivé" };

/**
 * Module 7: staff roles and their revocation, on the SECURITY stream's server side (migration 0029,
 * src/server/admin/security.ts). The list is read in this page's own request transaction by
 * public.teka_admin_staff_grants (superadmin + MFA session; the read itself is audited by SQL). The revocation is the
 * client form (StaffRevokeForm) against POST /api/v1/admin/security/staff-grants/{id}/revocation, with step-up.
 * Staff are adults with a staff role: their e-mail is shown so a holder can be identified; no family data.
 */
export default async function AdminRoles({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const includeRevoked = sp.revoques === "1";
  const done = sp.fait === "revocation" && typeof sp.sessions === "string" && /^[0-9]{1,4}$/.test(sp.sessions) ? Number(sp.sessions) : null;
  const page = await withAdminPage(async ({ tx }) => (adminSecurityConfigured() ? listStaffGrants(tx, includeRevoked) : null));
  if (page.kind === "closed") return <StaffAreaPage area="admin" />;
  const r = page.data;
  const grants: StaffGrantView[] = r?.status === "ok" ? (r.grants ?? []) : [];
  return (
    <AdminShell current="roles">
      <SaTitle lede="Rôles du personnel (superadministration, administration pédagogique, responsable du contenu) et leur révocation. Chaque consultation et chaque révocation sont inscrites au journal d’audit.">
        Rôles du personnel
      </SaTitle>
      {done !== null ? (
        <p className="notice" role="status">
          Rôle révoqué et inscrit au journal d’audit ; {done} session(s) de la personne terminée(s).
        </p>
      ) : null}
      {r === null ? (
        <p className="notice notice-ochre">Le volet sécurité n’est pas configuré sur cette instance (fondations V2 en mode local de test requises) : aucune donnée n’est lue.</p>
      ) : r.status !== "ok" ? (
        <p className="notice notice-danger">Lecture refusée par la base ({r.status}). Rien n’est affiché.</p>
      ) : (
        <section className="card stack" aria-labelledby="grants-h">
          <h2 id="grants-h">
            {includeRevoked ? "Tous les rôles" : "Rôles actifs"} ({grants.length})
          </h2>
          <p>
            {includeRevoked ? <Link className="solo-link" href="/admin/roles">Afficher seulement les rôles actifs</Link> : <Link className="solo-link" href="/admin/roles?revoques=1">Afficher aussi les rôles révoqués</Link>}
          </p>
          <ul className="stack sa-grants">
            {grants.map((g) => (
              <li key={g.grantId} className="sa-grant stack">
                <h3>
                  {ROLE_FR[g.role]} · {g.email}
                  {g.self ? " (vous)" : ""}
                </h3>
                <dl className="sa-kv">
                  <dt>Attribué le</dt>
                  <dd>
                    {fmtDateTime(g.grantedAt)} · par {g.grantedBy}
                  </dd>
                  <dt>Motif d’attribution</dt>
                  <dd>{g.reason}</dd>
                  <dt>Compte</dt>
                  <dd>
                    {STATUS_FR[g.accountStatus] ?? g.accountStatus} · {g.mfaEnrolled ? "vérification en deux étapes activée" : "sans vérification en deux étapes"}
                  </dd>
                  {g.revokedAt ? (
                    <>
                      <dt>Révoqué le</dt>
                      <dd>
                        {fmtDateTime(g.revokedAt)}
                        {g.revokedBy ? ` · par ${g.revokedBy}` : ""}
                        {g.revokeReason ? ` · ${g.revokeReason}` : ""}
                      </dd>
                    </>
                  ) : null}
                </dl>
                {g.revokedAt ? null : <StaffRevokeForm grantId={g.grantId} actorId={page.actor.userId} label={ROLE_FR[g.role]} self={g.self} />}
              </li>
            ))}
          </ul>
          <p className="hint">
            Une révocation demande un motif, votre mot de passe et un nouveau code d’authentification ; elle termine immédiatement les sessions de la personne. Le
            dernier rôle de superadministration qualifié ne peut pas être révoqué.
          </p>
        </section>
      )}
    </AdminShell>
  );
}
