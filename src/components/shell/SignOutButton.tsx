"use client";

import { useState } from "react";
import { postJson } from "@/components/forms/api";
import { Icon } from "@/components/ui/Icon";
import { SIGN_OUT_ERRORS } from "@/shared/i18n/fr";

/**
 * Real sign-out: the server deletes the session row and clears the cookie. Only a
 * successful answer leads to the "signed out" page (a full navigation that discards
 * every in-memory state of the family space). Any failure (network, 429, 5xx...) keeps
 * the current page, re-enables the button and says the session may still be open.
 */
export function SignOutButton({ variant = "quiet" }: { variant?: "quiet" | "secondary" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    setBusy(true);
    setError(null);
    const r = await postJson("/api/v1/auth/sign-out", {});
    if (r.ok) {
      window.location.assign("/connexion?etat=deconnecte");
      return;
    }
    setBusy(false);
    setError(r.network ? SIGN_OUT_ERRORS.network : r.status === 429 ? SIGN_OUT_ERRORS.rate_limited : SIGN_OUT_ERRORS.other);
  }

  return (
    <div className="stack">
      <button type="button" className={`btn btn-${variant}`} disabled={busy} aria-busy={busy || undefined} onClick={() => void signOut()}>
        {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="logout" />}
        {busy ? "Déconnexion…" : "Se déconnecter"}
      </button>
      {error ? (
        <p className="field-error" role="alert">
          <Icon name="alert" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
