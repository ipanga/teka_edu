import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/ui/Brand";
import { Icon, type IconName } from "@/components/ui/Icon";
import { familyHref } from "@/shared/links";
import { HouseholdSwitcher } from "./HouseholdSwitcher";
import { LocalStrip } from "./LocalStrip";
import { SignOutButton } from "./SignOutButton";

/** Private household label: the owner's optional name, else a neutral one. */
export function householdLabel(h: { displayName: string | null; myRole: "owner" | "caregiver" }): string {
  return h.displayName ?? (h.myRole === "owner" ? "Mon foyer" : "Foyer sans nom");
}

export type AppSection = "aujourdhui" | "calendrier" | "enfants" | "foyer" | "compte";

/** Phase 3C.4: « Aujourd’hui » and « Calendrier » join the three 3B sections (five tabs, verified at 360 px). */
const NAV: { id: AppSection; label: string; tab: string; icon: IconName; href: string }[] = [
  { id: "aujourdhui", label: "Aujourd’hui", tab: "Aujourd’hui", icon: "sun", href: "/app/aujourdhui" },
  { id: "calendrier", label: "Calendrier", tab: "Calendrier", icon: "calendar", href: "/app/calendrier" },
  { id: "enfants", label: "Mes enfants", tab: "Enfants", icon: "users", href: "/app" },
  { id: "foyer", label: "Mon foyer", tab: "Foyer", icon: "home", href: "/app/foyer" },
  { id: "compte", label: "Mon compte", tab: "Compte", icon: "user", href: "/app/compte" },
];

type ShellHousehold = { id: string; displayName: string | null; myRole: "owner" | "caregiver" };

/**
 * Authenticated family shell: slim sidebar (>= 900 px), bottom tab bar below. The top bar
 * shows the DISPLAYED household (a pill, or a switcher when the adult belongs to several);
 * on a child page that is always the child's own household. Every navigation link
 * carries that household (`?foyer=`, correction R44), so general navigation keeps
 * displaying it; the server re-validates it on every page.
 */
export function AppShell({
  current,
  email,
  household,
  households,
  children,
}: {
  current: AppSection | null;
  email: string;
  household?: ShellHousehold;
  households?: ShellHousehold[];
  children: ReactNode;
}) {
  const hid = household?.id ?? null;
  return (
    <>
      <LocalStrip />
      <div className="app">
        <div className="sidebar">
          <div>
            <Brand href={familyHref("/app", hid)} />
          </div>
          <nav aria-label="Navigation principale">
            <p className="nav-label">Espace famille</p>
            <ul className="nav">
              {NAV.map((n) => (
                <li key={n.id}>
                  <Link href={familyHref(n.href, hid)} aria-current={current === n.id ? "page" : undefined}>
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
            <Brand href={familyHref("/app", hid)} />
            {household && households && households.length > 1 ? (
              <HouseholdSwitcher households={households.map((h) => ({ id: h.id, label: householdLabel(h) }))} current={household.id} />
            ) : household ? (
              <span className="hh-pill">
                <Icon name="home" />
                {householdLabel(household)}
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
            <Link key={n.id} href={familyHref(n.href, hid)} aria-current={current === n.id ? "page" : undefined}>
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
