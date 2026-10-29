"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * After a client-side navigation inside /pedagogie, focus moves to the new page's h1 (one per
 * view, tabIndex -1), so keyboard and screen-reader users start at the new content. The first
 * load is left to the browser (the skip link stays the first Tab stop).
 */
export function RouteFocus() {
  const path = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    document.querySelector<HTMLElement>("main h1")?.focus();
  }, [path]);
  return null;
}
