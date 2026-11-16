"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { PRINT_IMAGE_WAIT_MS, imageReady, preparePrintImages } from "./print-readiness";

/**
 * A4 printing of a complete lesson preview. Every collapsed disclosure of the page is opened for
 * the print (nothing of the imported content is left out) and restored afterwards; the page
 * prints on as many A4 sheets as the full content needs (no truncation, no one-page claim).
 * PRINT-IMAGES-01: the lesson illustrations are requested (even below the fold) and awaited, with
 * a bounded wait, before the print starts; a lesson whose images are already there, or that has
 * none, prints at once. If an illustration cannot be loaded nothing is printed and a French
 * message asks to try again (no silently incomplete sheet). The message lives in the toolbar,
 * which the print style hides.
 * Leaving the lesson while waiting (the button unmounted or detached, or another path) cancels the
 * wait: a late result never prints the next page and never updates an unmounted button.
 */
export function PrintButton() {
  const [phase, setPhase] = useState<"idle" | "waiting" | "unavailable">("idle");
  const waiting = useRef(false);
  const self = useRef<HTMLButtonElement>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
      waiting.current = false;
    },
    [],
  );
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
  const print = () => {
    if (waiting.current) return;
    const imgs = [...document.querySelectorAll<HTMLImageElement>("main img")];
    if (imgs.every(imageReady)) {
      setPhase("idle");
      window.print();
      return;
    }
    const button = self.current;
    const path = window.location.pathname + window.location.search;
    const controller = new AbortController();
    pending.current = controller;
    waiting.current = true;
    setPhase("waiting");
    void preparePrintImages(imgs, PRINT_IMAGE_WAIT_MS, controller.signal).then((ok) => {
      // Unmounted while waiting (the unmount aborted it): nothing printed, no state update.
      if (controller.signal.aborted || pending.current !== controller) return;
      pending.current = null;
      waiting.current = false;
      // Still mounted but the lesson was left (button detached or replaced, other path): never print it.
      if (!button?.isConnected || self.current !== button || window.location.pathname + window.location.search !== path) {
        setPhase("idle");
        return;
      }
      // Committed before the (blocking) print dialog opens, so the page behind it is not left « busy ».
      flushSync(() => setPhase(ok ? "idle" : "unavailable"));
      if (ok) window.print();
    });
  };
  const busy = phase === "waiting";
  return (
    <>
      {/* aria-disabled, not disabled: the focused button keeps the keyboard focus while it waits. */}
      <button ref={self} type="button" className="btn btn-secondary" onClick={print} aria-disabled={busy || undefined} aria-busy={busy || undefined}>
        {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="book" />}
        {busy ? "Préparation des illustrations…" : "Imprimer (A4)"}
      </button>
      {phase === "unavailable" ? (
        <Notice tone="danger" icon="alert" role="alert">
          {/* No-break spaces inside the guillemets: « » never wrap alone onto a line. */}
          <p>{`Une illustration de la leçon n’a pas pu être chargée : l’impression n’a pas été lancée, pour ne pas produire une fiche incomplète. Vérifiez la connexion, puis cliquez de nouveau sur « Imprimer (A4) » ; si le problème persiste, rechargez la page.`}</p>
        </Notice>
      ) : null}
    </>
  );
}
