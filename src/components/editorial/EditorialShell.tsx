import Link from "next/link";
import type { ReactNode } from "react";
import { SignOutButton } from "@/components/shell/SignOutButton";
import { Brand } from "@/components/ui/Brand";
import { Icon } from "@/components/ui/Icon";
import type { EditorialRoleName } from "@/server/authz/policy";
import type { ExecutionScope } from "@/shared/contracts/provenance";
import { ROLE_LABEL } from "@/shared/i18n/editorial-fr";
import { EditorialActorScope } from "./actor";
import { RouteFocus } from "./RouteFocus";

/**
 * Phase 3D.3 editorial shell (ADMINISTRATION_UX §1, §3): distinct from the family app and from
 * the future Superadmin shell, with a warm ochre header band. It names the current editorial
 * role(s) and links to the account / security page; it never prints the staff e-mail address or
 * an account id (screenshots and print stay free of personal identifiers). A permanent strip
 * says what this environment is: a local, FICTIONAL test scope with no real lessons and no real
 * owner acceptance. Phase 3E (Native05b): the strip follows the SQL class the page guard validated
 * for THIS request (`scope`; absent = the Phase 3D fixture text): a synthetic rehearsal says its
 * decisions are simulated; the genuine local scope no longer claims to be fictional.
 * `actor` is the SQL-validated adult of this page request (the page guard's actor.userId): it is
 * never rendered, only given to the forms, which bind each request to it (actor.tsx).
 */
const STRIP: Record<ExecutionScope, string> = {
  fictional_fixture: "Environnement local de test · contenus FICTIFS uniquement · aucune leçon réelle, aucune acceptation réelle par la personne responsable du contenu",
  canonical_rehearsal:
    "Répétition synthétique locale · contenus « [ESSAI SYNTHÉTIQUE] » uniquement · décisions simulées, aucune acceptation réelle par la personne responsable du contenu",
  canonical_local: "Environnement local, hors production · contenu réel : seule une décision explicite de la personne responsable du contenu le rend visible aux familles de cet environnement",
  canonical_production:
    "Production · contenu réel : seule une décision explicite de la personne responsable du contenu, confirmée par sa vérification en deux étapes, le rend visible aux familles",
};

export function EditorialShell({
  roles,
  actor,
  children,
  crumbs,
  scope,
}: {
  roles: EditorialRoleName[];
  actor: string;
  children: ReactNode;
  crumbs?: { href: string; label: string }[];
  scope?: ExecutionScope;
}) {
  return (
    <>
      <p className="proto-strip ed-strip">
        <span>
          <span className="dot" aria-hidden="true" />
          {STRIP[scope ?? "fictional_fixture"]}
        </span>
      </p>
      <RouteFocus />
      <div className="ed">
        <header className="ed-head">
          <div className="ed-head-row">
            <Brand href="/pedagogie" />
            <p className="ed-area">Administration pédagogique</p>
            <span className="ed-spacer" />
            <ul className="ed-roles" aria-label="Rôle de votre session">
              {roles.map((r) => (
                <li key={r} className="tag tag-ochre">
                  <Icon name="shield" />
                  {ROLE_LABEL[r]}
                </li>
              ))}
            </ul>
          </div>
          <nav className="ed-nav" aria-label="Navigation de l’administration pédagogique">
            <Link href="/pedagogie">
              <Icon name="calendar" />
              Paquets mensuels
            </Link>
            <Link href="/app/compte#sec-secu">
              <Icon name="key" />
              Mon compte et sécurité
            </Link>
            <SignOutButton />
          </nav>
          {crumbs && crumbs.length > 0 ? (
            <nav className="ed-crumbs" aria-label="Fil d’Ariane">
              <ol>
                {crumbs.map((c) => (
                  <li key={c.href}>
                    <Link href={c.href}>{c.label}</Link>
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}
        </header>
        <main id="main" className="ed-main view" tabIndex={-1}>
          <EditorialActorScope actor={actor}>{children}</EditorialActorScope>
        </main>
      </div>
    </>
  );
}

/** The one h1 of an editorial view (focusable target of RouteFocus). */
export function EdTitle({ children }: { children: ReactNode }) {
  return (
    <h1 tabIndex={-1} className="ed-title">
      {children}
    </h1>
  );
}

/**
 * What families can start NOW (effective availability) next to the publication HISTORY of the
 * revision (distinct lessons ever published, from the append-only events; never the raw current
 * pointers, which a later publication of the same date replaces). A lesson published once but
 * withdrawn, superseded or republished by another revision is never presented as available.
 */
export function AvailabilityText({ available, everPublished }: { available: number; everPublished: number }) {
  return (
    <>
      {available} leçon(s) disponible(s) maintenant pour de nouvelles séances
      {everPublished !== available
        ? ` (${everPublished} leçon(s) de cette révision publiée(s) au moins une fois, dont ${everPublished - available} plus disponible(s) : retrait de sécurité, révision plus récente ou date republiée par une autre révision)`
        : ""}
    </>
  );
}

/** A full SHA-256, exact and never shortened, wrapping inside its box. */
export function Hash({ value }: { value: string }) {
  return <code className="hash">{value}</code>;
}
