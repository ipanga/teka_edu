"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";

export type AdminNavItem = { id: string; href: string; label: string; icon: IconName };

const noop = () => () => {};

/**
 * TEKA-V2-P07D1 (TD-35): the Superadmin module menu, collapsible on phones (admin.css, ≤ 760 px) as a disclosure: a real
 * button with aria-expanded / aria-controls that names the current module, Escape closes and returns focus to it, and a
 * route change closes it (RouteFocus then moves focus to the new h1). Without JavaScript (or before hydration) the nav
 * is rendered open and the button is not shown: the menu is never out of reach. Desktop (> 760 px) is unchanged.
 */
export function AdminNav({ items, current, foot }: { items: AdminNavItem[]; current: string; foot: ReactNode }) {
  const path = usePathname();
  // true only once hydrated on the client (no effect, no hydration mismatch): enables the collapsible mode.
  const enhanced = useSyncExternalStore(noop, () => true, () => false);
  // Open for one path only: navigating to another module closes the menu without an effect.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === path;
  const button = useRef<HTMLButtonElement>(null);
  const currentLabel = items.find((n) => n.id === current)?.label ?? null;

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpenAt(null);
      button.current?.focus();
    }
  }

  return (
    <nav className="sa-nav" aria-label="Modules de la superadministration" data-collapsible={enhanced ? "" : undefined} data-open={open ? "" : undefined} onKeyDown={onKeyDown}>
      <button ref={button} type="button" className="sa-nav-toggle" aria-expanded={open} aria-controls="sa-nav-panel" onClick={() => setOpenAt(open ? null : path)}>
        <span className="sa-nav-toggle-text">
          <strong>Menu</strong>
          {currentLabel ? <span> · {currentLabel}</span> : null}
        </span>
        <Icon name="down" />
      </button>
      <div className="sa-nav-panel" id="sa-nav-panel">
        <ul>
          {items.map((n) => (
            <li key={n.id}>
              <Link href={n.href} aria-current={current === n.id ? "page" : undefined} onClick={() => setOpenAt(null)}>
                <Icon name={n.icon} />
                <span>{n.label}</span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="sa-nav-foot">{foot}</div>
      </div>
    </nav>
  );
}
