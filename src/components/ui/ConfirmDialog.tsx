"use client";

import { useRef, type ReactNode } from "react";
import { Button } from "./Button";

/**
 * A native modal confirmation (same pattern as the archive dialog of ManageChild): the
 * opener button keeps focus management (focus returns to it on close), Escape cancels,
 * the confirm button shows its loading state. `onConfirm` receives `close`.
 */
export function ConfirmDialog({
  id,
  openerLabel,
  openerClassName = "btn btn-quiet",
  title,
  children,
  confirmLabel,
  busyLabel,
  busy,
  onConfirm,
  onClosed,
  danger = false,
}: {
  id: string;
  openerLabel: ReactNode;
  openerClassName?: string;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busyLabel: string;
  busy: boolean;
  onConfirm: (close: () => void) => void;
  /** Called whenever the dialog closes (confirm, cancel or Escape), e.g. to clear typed secrets. */
  onClosed?: () => void;
  danger?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={openerRef} type="button" className={openerClassName} onClick={() => dialogRef.current?.showModal()}>
        {openerLabel}
      </button>
      <dialog ref={dialogRef} className="dialog" aria-labelledby={`${id}-title`} onClose={() => {
          onClosed?.();
          openerRef.current?.focus();
        }}
      >
        <div className="dialog-body">
          <h2 id={`${id}-title`} tabIndex={-1} autoFocus>
            {title}
          </h2>
          {children}
          <div className="dialog-actions">
            <button type="button" className="btn btn-quiet" onClick={() => dialogRef.current?.close()} disabled={busy}>
              Annuler
            </button>
            <Button variant={danger ? "danger" : "primary"} onClick={() => onConfirm(() => dialogRef.current?.close())} loading={busy} loadingLabel={busyLabel}>
              {confirmLabel}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
