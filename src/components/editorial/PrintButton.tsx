"use client";

import { useEffect } from "react";
import { Icon } from "@/components/ui/Icon";

/**
 * A4 printing of a complete lesson preview. Every collapsed disclosure of the page is opened for
 * the print (nothing of the imported content is left out) and restored afterwards; the page
 * prints on as many A4 sheets as the full content needs (no truncation, no one-page claim).
 */
export function PrintButton() {
  useEffect(() => {
    let opened: HTMLDetailsElement[] = [];
    const before = () => {
      opened = [...document.querySelectorAll<HTMLDetailsElement>("main details:not([open])")];
      for (const d of opened) d.open = true;
    };
    const after = () => {
      for (const d of opened) d.open = false;
      opened = [];
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  return (
    <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
      <Icon name="book" />
      Imprimer (A4)
    </button>
  );
}
