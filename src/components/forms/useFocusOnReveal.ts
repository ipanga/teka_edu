"use client";

import { useEffect, useRef } from "react";

/**
 * Moves keyboard focus to a confirmation element once it is actually rendered.
 * Runs in an effect after React committed the new state (the ref is attached), and only
 * when `shown` turns true, never on unrelated re-renders. With `scrollToTop`, a
 * confirmation that replaces a whole form starts at the top of the page (no clipped
 * heading on mobile); otherwise the browser scrolls the element into view as it focuses.
 */
export function useFocusOnReveal<T extends HTMLElement>(shown: boolean, scrollToTop = false) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!shown) return;
    const el = ref.current;
    if (!el) return;
    if (scrollToTop) window.scrollTo({ top: 0, left: 0 });
    el.focus({ preventScroll: scrollToTop });
  }, [shown, scrollToTop]);
  return ref;
}
