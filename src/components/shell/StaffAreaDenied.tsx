import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { decideStaffArea, type StaffArea } from "@/server/authz/policy";
import { getPageResolution } from "@/server/pages/actor";
import { messageFor } from "@/shared/i18n/fr";
import { LocalStrip } from "./LocalStrip";
import { Brand } from "@/components/ui/Brand";

const AREA_LABEL: Record<StaffArea, string> = {
  admin: "l’administration de la plateforme",
  pedagogie: "l’administration pédagogique",
};

/**
 * /admin and /pedagogie: decided on the server for every request (src/proxy.ts sets the
 * HTTP status, 403). Phase 3B.3: a staff member whose role covers the area and whose
 * session was opened with the second factor reaches a SAFE state only - the staff
 * functions do not exist yet (STAFF_FUNCTIONS_AVAILABLE = false): no data, no action.
 * A role that does not cover the area (the Superadmin role does not cover editorial work)
 * and parent accounts are refused; a password-only session never gets here.
 */
export async function StaffAreaPage({ area }: { area: StaffArea }) {
  const resolution = await getPageResolution();
  const decision = decideStaffArea(resolution, area);
  if (!decision.allow && decision.code === "unauthenticated") redirect("/connexion?etat=connexion-requise");
  const staffRoles = resolution.kind === "identity" ? resolution.identity.staffRoles : [];
  const code = decision.allow ? "forbidden" : decision.code;
  const state =
    code === "staff_functions_unavailable"
      ? { icon: "shield" as const, title: "Espace en préparation" }
      : code === "mfa_required"
        ? { icon: "shield" as const, title: "Vérification en deux étapes demandée" }
        : { icon: "lock" as const, title: "Accès réservé à l’équipe Teka" };
  return (
    <>
      <LocalStrip />
      <div className="pub">
        <header className="pub-head">
          <Brand href="/" />
        </header>
        <main id="main" className="view" tabIndex={-1}>
          <div className="denied" role={code === "staff_functions_unavailable" ? "status" : "alert"}>
            <span className="icon-wrap">
              <Icon name={state.icon} className="icon-lg" />
            </span>
            <h1>{state.title}</h1>
            {code === "staff_functions_unavailable" ? (
              <>
                <p>Votre connexion avec la vérification en deux étapes est valide.</p>
                <p>
                  Les fonctions de {AREA_LABEL[area]} ne sont pas encore disponibles : aucune donnée ni aucune action n’est accessible ici pour le
                  moment.
                </p>
              </>
            ) : code === "mfa_required" ? (
              <p>{messageFor("mfa_required")}</p>
            ) : staffRoles.length > 0 ? (
              <p>Votre rôle ne donne pas accès à {AREA_LABEL[area]}.</p>
            ) : (
              <p>Cet espace est réservé à {AREA_LABEL[area]}. Votre compte parent n’y a pas accès.</p>
            )}
            {code === "mfa_required" ? (
              <Link className="btn btn-primary" href="/connexion">
                Se reconnecter
              </Link>
            ) : (
              <Link className="btn btn-secondary" href={staffRoles.length > 0 ? "/app/compte" : "/app"}>
                <Icon name="back" />
                {staffRoles.length > 0 ? "Mon compte" : "Revenir à mon espace"}
              </Link>
            )}
          </div>
        </main>
      </div>
    </>
  );
}
