"use client";

import { useEffect, useState } from "react";
import { postJson } from "./api";
import { Icon } from "@/components/ui/Icon";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";

const COOLDOWN_SECONDS = 60;

/** Resend button with a 60 s cooldown; the answer never reveals whether the address exists. */
export function ResendVerification({ email, label = "Renvoyer l’e-mail" }: { email: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function resend() {
    setBusy(true);
    setStatus(null);
    const r = await postJson("/api/v1/auth/send-verification-email", { email });
    setBusy(false);
    if (r.ok) {
      setWait(COOLDOWN_SECONDS);
      setStatus({ tone: "ok", text: "Si cette adresse peut être utilisée, un nouveau lien vient d’être envoyé." });
    } else {
      setStatus({ tone: "error", text: r.network ? NETWORK_ERROR : messageFor(r.problem?.code) });
    }
  }

  return (
    <div className="stack">
      <button
        type="button"
        className="btn btn-secondary"
        disabled={busy || wait > 0}
        aria-busy={busy || undefined}
        onClick={() => void resend()}
      >
        {busy ? <span className="spinner" aria-hidden="true" /> : null}
        {wait > 0 ? `${label} (dans ${wait} s)` : label}
      </button>
      <p className={status?.tone === "error" ? "field-error" : "small muted"} role="status">
        {status ? (
          <>
            {status.tone === "error" ? <Icon name="alert" /> : null}
            <span>{status.text}</span>
          </>
        ) : null}
      </p>
    </div>
  );
}
