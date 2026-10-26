import Link from "next/link";
import { AppShell } from "@/components/shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { loadFamilyContext } from "@/server/pages/family";
import { familyHref } from "@/shared/links";

/**
 * « Profil introuvable » (Phase 2B V08 denial): the same page for an unknown id, a child
 * of another household and a child that is not granted to this adult. It names nobody,
 * shows no identifier and keeps the household that was displayed before (HTTP 404): the
 * one named by the link that led here (`?foyer=`, forwarded by the proxy), if it is still
 * one of the adult's households; otherwise the default display. Never the denied child's.
 */
export default async function ChildNotFound() {
  const { actor, household, households } = await loadFamilyContext(undefined, undefined, { hint: "lenient" });
  return (
    <AppShell current="enfants" email={actor.email} household={household} households={households}>
      <div className="denied" role="alert">
        <span className="icon-wrap">
          <Icon name="lock" className="icon-lg" />
        </span>
        <h1>Profil introuvable</h1>
        <p>Ce profil n’existe pas ou ne vous est pas accessible.</p>
        <Link className="btn btn-secondary" href={familyHref("/app", household.id)}>
          <Icon name="back" />
          Revenir à Mes enfants
        </Link>
      </div>
    </AppShell>
  );
}
