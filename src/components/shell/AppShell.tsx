import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/ui/Brand";
import { Icon, type IconName } from "@/components/ui/Icon";
import { LocalStrip } from "./LocalStrip";
import { SignOutButton } from "./SignOutButton";

export type AppSection = "enfants" | "foyer" | "compte";

const NAV: { id: AppSection; label: string; tab: string; icon: IconName; href: string }[] = [
  { id: "enfants", label: "Mes enfants", tab: "Enfants", icon: "users", href: "/app" },
  { id: "foyer", label: "Mon foyer", tab: "Foyer", icon: "home", href: "/app/foyer" },
  { id: "compte", label: "Mon compte", tab: "Compte", icon: "user", href: "/app/compte" },
];

/** Authenticated family shell: slim sidebar (>= 900 px), bottom tab bar below. */
export function AppShell({
  current,
  email,
  householdName,
  children,
}: {
  current: AppSection | null;
  email: string;
  householdName?: string | null;
  children: ReactNode;
}) {
  return (
    <>
      <LocalStrip />
      <div className="app">
        <div className="sidebar">
          <div>
            <Brand href="/app" />
          </div>
          <nav aria-label="Navigation principale">
            <p className="nav-label">Espace famille</p>
            <ul className="nav">
              {NAV.map((n) => (
                <li key={n.id}>
                  <Link href={n.href} aria-current={current === n.id ? "page" : undefined}>
                    <Icon name={n.icon} />
                    <span>{n.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="sidebar-foot">
            <SignOutButton />
            <p className="who">{email}</p>
          </div>
        </div>
        <div className="main-col">
          <header className="topbar">
            <Brand href="/app" />
            {householdName !== undefined ? (
              <span className="hh-pill">
                <Icon name="home" />
                {householdName ?? "Mon foyer"}
              </span>
            ) : null}
            <span className="topbar-spacer" />
          </header>
          <main id="main" className="view" tabIndex={-1}>
            {children}
          </main>
        </div>
        <nav className="tabbar" aria-label="Navigation principale (mobile)">
          {NAV.map((n) => (
            <Link key={n.id} href={n.href} aria-current={current === n.id ? "page" : undefined}>
              <span className="tab-ic">
                <Icon name={n.icon} />
              </span>
              {n.tab}
            </Link>
          ))}
        </nav>
      </div>
    </>
  );
}
