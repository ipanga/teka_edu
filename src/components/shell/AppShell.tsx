import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/ui/Brand";
import { Icon, type IconName } from "@/components/ui/Icon";
import { adminConsoleModeOrClosed } from "@/server/admin/config";
import { editorialPageMode } from "@/server/editorial/config";
import { familyMode } from "@/server/pages/family-mode";
import { familyHref } from "@/shared/links";
import { HouseholdSwitcher } from "./HouseholdSwitcher";
import { LocalStrip } from "./LocalStrip";
import { SignOutButton } from "./SignOutButton";

/** Private household label: the owner's optional name, else a neutral one. */
export function householdLabel(h: { displayName: string | null; myRole: "owner" | "caregiver" }): string {
  return h.displayName ?? (h.myRole === "owner" ? "Mon foyer" : "Foyer sans nom");
}

export type AppSection = "aujourdhui" | "calendrier" | "enfants" | "foyer" | "compte" | "jouer" | "progression";

/** Phase 3C.4: « Aujourd’hui » and « Calendrier » join the three 3B sections (five tabs, verified at 360 px). */
const NAV: { id: AppSection; label: string; tab: string; icon: IconName; href: string }[] = [
  { id: "aujourdhui", label: "Aujourd’hui", tab: "Aujourd’hui", icon: "sun", href: "/app/aujourdhui" },
  { id: "calendrier", label: "Calendrier", tab: "Calendrier", icon: "calendar", href: "/app/calendrier" },
  { id: "enfants", label: "Mes enfants", tab: "Enfants", icon: "users", href: "/app" },
  { id: "foyer", label: "Mon foyer", tab: "Foyer", icon: "home", href: "/app/foyer" },
  { id: "compte", label: "Mon compte", tab: "Compte", icon: "user", href: "/app/compte" },
];

/**
 * TEKA-V2-P07B: navigation of a V2 family (family-mode "v2"). « Qui joue ? » (the illustrated child chooser) is the
 * home; the calendar and the progress pages read the V2 records; « Mon foyer » stays in the sidebar and in « Mes
 * enfants » (five tabs on phones, as verified at 360 px). The V1 « Aujourd'hui » is not offered: it would show the
 * V1 publications, which a V2 family does not use.
 */
const NAV_V2: { id: AppSection; label: string; tab: string; icon: IconName; href: string; tabbar: boolean }[] = [
  { id: "jouer", label: "Qui joue ?", tab: "Jouer", icon: "play", href: "/app/pilote", tabbar: true },
  { id: "calendrier", label: "Calendrier", tab: "Calendrier", icon: "calendar", href: "/app/pilote/calendrier", tabbar: true },
  { id: "progression", label: "Progression", tab: "Progrès", icon: "chart", href: "/app/pilote/progression", tabbar: true },
  { id: "enfants", label: "Mes enfants", tab: "Enfants", icon: "users", href: "/app/enfants", tabbar: true },
  { id: "foyer", label: "Mon foyer", tab: "Foyer", icon: "home", href: "/app/foyer", tabbar: false },
  { id: "compte", label: "Mon compte", tab: "Compte", icon: "user", href: "/app/compte", tabbar: true },
];

type ShellHousehold = { id: string; displayName: string | null; myRole: "owner" | "caregiver" };
type StaffRole = "superadmin" | "pedagogical_admin" | "editorial_owner";

/**
 * TEKA-V2-P07C (owner order 2026-12-08): a STAFF-ONLY account (staff roles, no household membership) gets no family
 * menu: « Mon compte » plus the staff areas its roles open in this build (the console / editorial area only when their
 * mode is on). Links only: every area re-decides access on the server.
 */
function staffNav(roles: readonly StaffRole[]): { id: AppSection | "admin" | "pedagogie"; label: string; tab: string; icon: IconName; href: string; tabbar: boolean }[] {
  const out: { id: AppSection | "admin" | "pedagogie"; label: string; tab: string; icon: IconName; href: string; tabbar: boolean }[] = [
    { id: "compte", label: "Mon compte", tab: "Compte", icon: "user", href: "/app/compte", tabbar: true },
  ];
  if (roles.includes("superadmin") && adminConsoleModeOrClosed() !== "disabled") out.push({ id: "admin", label: "Superadministration", tab: "Admin", icon: "shield", href: "/admin", tabbar: true });
  if ((roles.includes("pedagogical_admin") || roles.includes("editorial_owner")) && editorialPageMode() !== "disabled") {
    out.push({ id: "pedagogie", label: "Administration pédagogique", tab: "Pédagogie", icon: "book", href: "/pedagogie", tabbar: true });
  }
  return out;
}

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
  staffOnly,
  children,
}: {
  current: AppSection | null;
  email: string;
  household?: ShellHousehold;
  households?: ShellHousehold[];
  /** The roles of a staff-only account (no household): the family menu is replaced by the staff menu. */
  staffOnly?: readonly StaffRole[];
  children: ReactNode;
}) {
  const hid = household?.id ?? null;
  const v2 = familyMode() === "v2";
  const nav = staffOnly ? staffNav(staffOnly) : v2 ? NAV_V2 : NAV.map((n) => ({ ...n, tabbar: true }));
  const home = staffOnly ? "/app/compte" : familyHref(v2 ? "/app/pilote" : "/app", hid);
  return (
    <>
      <LocalStrip />
      <div className="app" data-family={v2 ? "v2" : undefined}>
        <div className="sidebar">
          <div>
            <Brand href={home} />
          </div>
          <nav aria-label="Navigation principale">
            <p className="nav-label">{staffOnly ? "Espace équipe" : "Espace famille"}</p>
            <ul className="nav">
              {nav.map((n) => (
                <li key={n.id}>
                  <Link href={staffOnly ? n.href : familyHref(n.href, hid)} aria-current={current === n.id ? "page" : undefined}>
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
            <Brand href={home} />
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
          {nav.filter((n) => n.tabbar).map((n) => (
            <Link key={n.id} href={staffOnly ? n.href : familyHref(n.href, hid)} aria-current={current === n.id ? "page" : undefined}>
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
