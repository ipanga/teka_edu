import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { decideStaffArea, type StaffArea } from "@/server/authz/policy";
import { getPageResolution } from "@/server/pages/actor";
import { LocalStrip } from "./LocalStrip";
import { Brand } from "@/components/ui/Brand";

const AREA_LABEL: Record<StaffArea, string> = {
  admin: "l’administration de la plateforme",
  pedagogie: "l’administration pédagogique",
};

/**
 * /admin and /pedagogie in Phase 3A: decided on the server for every request. No staff
 * data or action exists behind these pages. src/proxy.ts sets the HTTP status (403).
 */
export async function StaffAreaPage({ area }: { area: StaffArea }) {
  const resolution = await getPageResolution();
  const decision = decideStaffArea(resolution, area);
  if (!decision.allow && decision.code === "unauthenticated") redirect("/connexion?etat=connexion-requise");
  const staff = !decision.allow && decision.code === "mfa_required";
  return (
    <>
      <LocalStrip />
      <div className="pub">
        <header className="pub-head">
          <Brand href="/" />
        </header>
        <main id="main" className="view" tabIndex={-1}>
          <div className="denied" role="alert">
            <span className="icon-wrap">
              <Icon name={staff ? "shield" : "lock"} className="icon-lg" />
            </span>
            <h1>{staff ? "Accès du personnel désactivé" : "Accès réservé à l’équipe Teka"}</h1>
            {staff ? (
              <p>
                Ce compte a un rôle d’administration. La vérification en deux étapes n’est pas encore disponible : l’accès à{" "}
                {AREA_LABEL[area]} reste désactivé pour le moment.
              </p>
            ) : (
              <p>Cet espace est réservé à {AREA_LABEL[area]}. Votre compte parent n’y a pas accès.</p>
            )}
            <Link className="btn btn-secondary" href={staff ? "/" : "/app"}>
              <Icon name="back" />
              {staff ? "Accueil" : "Revenir à mon espace"}
            </Link>
          </div>
        </main>
      </div>
    </>
  );
}
