"use client";

import { useRef } from "react";
import { LEGAL_TITLES, LegalContent, type LegalDoc } from "./LegalContent";

/**
 * Opens a draft notice in a native modal <dialog> without leaving the form (nothing typed
 * is lost). Focus moves into the dialog, Escape closes it, focus returns to the opener.
 */
export function LegalDialogButton({ doc, children }: { doc: LegalDoc; children: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const titleId = `dlg-${doc}-title`;
  return (
    <>
      <button ref={openerRef} type="button" className="link-btn" onClick={() => dialogRef.current?.showModal()}>
        {children}
      </button>
      <dialog
        ref={dialogRef}
        className="dialog dialog-wide"
        aria-labelledby={titleId}
        onClose={() => openerRef.current?.focus()}
      >
        <div className="dialog-body">
          <h2 id={titleId} tabIndex={-1} autoFocus>
            {LEGAL_TITLES[doc]}
          </h2>
          <LegalContent doc={doc} headingLevel={3} />
          <div className="dialog-actions">
            <button type="button" className="btn btn-primary" onClick={() => dialogRef.current?.close()}>
              Fermer
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
