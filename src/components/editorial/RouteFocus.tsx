"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * The path of the previous view in this document (module scope, not a ref): the staff shells are rendered by each page,
 * so this component is REMOUNTED on every client navigation and a ref would always look like a first load
 * (TEKA-V2-P07D1: focus was left on the body after choosing a module). A full page load starts again at null.
 */
let lastPath: string | null = null;

/**
 * After a client-side navigation inside /pedagogie or /admin, focus moves to the new page's h1 (one per view,
 * tabIndex -1), so keyboard and screen-reader users start at the new content. The first load is left to the browser
 * (the skip link stays the first Tab stop).
 */
export function RouteFocus() {
  const path = usePathname();
  useEffect(() => {
    const previous = lastPath;
    lastPath = path;
    if (previous === null || previous === path) return;
    document.querySelector<HTMLElement>("main h1")?.focus();
  }, [path]);
  return null;
}
