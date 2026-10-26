"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/components/forms/api";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";

/** Restores an archived profile (owner only; version-checked); the list is then re-rendered. */
export function RestoreChildButton({ childId, name, version }: { childId: string; name: string; version: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function restore() {
    setBusy(true);
    setError(null);
    const r = await sendJson("POST", `/api/v1/children/${childId}/restore`, { expectedVersion: version });
    if (r.ok) {
      router.refresh();
      return;
    }
    setBusy(false);
    if (r.status === 401) {
      window.location.assign("/connexion?etat=session-expiree");
      return;
    }
    setError(r.network ? NETWORK_ERROR : messageFor(r.problem?.code));
  }
  return (
    <div className="stack">
      <Button variant="secondary" onClick={() => void restore()} loading={busy} loadingLabel="Restauration…">
        Restaurer<span className="sr-only"> le profil de {name}</span>
      </Button>
      {error ? (
        <p className="field-error" role="alert">
          <Icon name="alert" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
