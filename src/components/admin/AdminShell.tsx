import Link from "next/link";
import type { ReactNode } from "react";
import { RouteFocus } from "@/components/editorial/RouteFocus";
import { SignOutButton } from "@/components/shell/SignOutButton";
import { Brand } from "@/components/ui/Brand";
import { Icon, type IconName } from "@/components/ui/Icon";

export type AdminSection = "tableau" | "foyers" | "inscriptions" | "programme" | "lecons" | "medias" | "roles" | "publication" | "journal" | "sauvegardes";

const NAV: { id: AdminSection; href: string; label: string; icon: IconName }[] = [
  { id: "tableau", href: "/admin", label: "Tableau de bord", icon: "chart" },
  { id: "foyers", href: "/admin/foyers", label: "Foyers et comptes", icon: "home" },
  { id: "inscriptions", href: "/admin/inscriptions", label: "Inscriptions et classes", icon: "users" },
  { id: "programme", href: "/admin/programme", label: "Programme et calendrier", icon: "calendar" },
  { id: "lecons", href: "/admin/lecons", label: "Leçons et éditions", icon: "book" },
  { id: "medias", href: "/admin/medias", label: "Médias et droits", icon: "sprout" },
  { id: "roles", href: "/admin/roles", label: "Rôles du personnel", icon: "key" },
  { id: "publication", href: "/admin/publication", label: "Préparation de la publication", icon: "sun" },
  { id: "journal", href: "/admin/journal", label: "Journal d’audit", icon: "shield" },
  { id: "sauvegardes", href: "/admin/sauvegardes", label: "Sauvegardes", icon: "archive" },
];

/**
 * TEKA-V2-P07C Superadmin console shell (Oka tokens, admin.css). Distinct from the family app and from the editorial
 * shell. It names the role, never prints the staff e-mail address or an account id. A permanent strip says what this
 * is: a LOCAL console over FICTIONAL data, read-only except the recorded media decisions.
 */
export function AdminShell({ current, children }: { current: AdminSection; children: ReactNode }) {
  return (
    <>
      <p className="proto-strip sa-strip">
        <span>
          <span className="dot" aria-hidden="true" />
          Console Superadmin locale · données FICTIVES uniquement · lecture seule, sauf les décisions de revue des médias (confirmées et journalisées)
        </span>
      </p>
      <RouteFocus />
      <div className="sa">
        <header className="sa-head">
          <div className="sa-head-row">
            <Brand href="/admin" />
            <p className="sa-area">Superadministration</p>
            <span className="sa-spacer" />
            <span className="tag sa-role">
              <Icon name="shield" />
              Superadmin · vérification en deux étapes
            </span>
          </div>
        </header>
        <div className="sa-body">
          <nav className="sa-nav" aria-label="Modules de la superadministration">
            <ul>
              {NAV.map((n) => (
                <li key={n.id}>
                  <Link href={n.href} aria-current={current === n.id ? "page" : undefined}>
                    <Icon name={n.icon} />
                    <span>{n.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="sa-nav-foot">
              <Link href="/app/compte" className="sa-account">
                <Icon name="user" />
                <span>Mon compte et sécurité</span>
              </Link>
              <SignOutButton />
            </div>
          </nav>
          <main id="main" className="sa-main view" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>
    </>
  );
}

export function SaTitle({ children, lede }: { children: ReactNode; lede?: ReactNode }) {
  return (
    <div className="page-head">
      <h1 tabIndex={-1} className="sa-title">
        {children}
      </h1>
      {lede ? <p className="lede">{lede}</p> : null}
    </div>
  );
}

export function Stat({ value, label, sub }: { value: number | string; label: string; sub?: string }) {
  return (
    <div className="stat sa-stat">
      <span className="num">{value}</span>
      <span className="lab">{label}</span>
      {sub ? <span className="sub">{sub}</span> : null}
    </div>
  );
}

/** A module waiting for the SECURITY stream (07-C): the page names the interface it will use, shows no data. */
export function PendingSecurity({ what, contract }: { what: string; contract: ReactNode }) {
  return (
    <section className="card stack sa-pending" aria-labelledby="pending-h">
      <h2 id="pending-h">
        <Icon name="clock" /> En attente de l’intégration du volet sécurité
      </h2>
      <p>{what}</p>
      <div className="notice notice-ochre">
        <Icon name="info" />
        <div className="notice-body">{contract}</div>
      </div>
    </section>
  );
}
