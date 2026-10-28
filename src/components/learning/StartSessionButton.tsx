"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useFocusOnReveal } from "@/components/forms/useFocusOnReveal";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { sessionStartedShape } from "@/shared/contracts/learning-responses";
import { messageFor, UNKNOWN_OUTCOME } from "@/shared/i18n/fr";
import { familyHref } from "@/shared/links";
import { useAlive, useIntent } from "./intent";

type Outcome = { kind: "uncertain" } | { kind: "refused"; text: string; existing: string | null } | null;

/**
 * Starts today's lesson, or ONE earlier available lesson instead of today's (LATE_START §2
 * rule 4), for this child on the authoritative Kinshasa day. The server decides everything
 * again (grant, archive, window, availability, one session per day). An unknown outcome (incl.
 * a success without a valid session answer) is retried with the SAME frozen request, or
 * reconciled by reloading the page (authoritative read; the intent is kept). Owners render it
 * with a key per child and planned lesson, so a child switch unmounts it.
 */
export function StartSessionButton({
  childId,
  householdId,
  level,
  plannedDate,
  actualDate,
  label,
}: {
  childId: string;
  householdId: string;
  level: "PS" | "GS";
  plannedDate: string;
  actualDate: string;
  label: string;
}) {
  const router = useRouter();
  const alive = useAlive();
  const { send } = useIntent(sessionStartedShape);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const ref = useFocusOnReveal<HTMLDivElement>(outcome !== null);

  async function start() {
    if (busy) return;
    setBusy(true);
    setOutcome(null);
    const r = await send(`/api/v1/children/${childId}/sessions`, { plannedLesson: { level, date: plannedDate }, actualDate });
    // Unmounted (child switch, navigation): a late answer neither navigates nor shows anything.
    if (!alive.current) return;
    setBusy(false);
    if (r.kind === "ok") {
      // The validated answer must be THIS child's session (never another child's id).
      if (r.data.childId !== childId) {
        setOutcome({ kind: "uncertain" });
        return;
      }
      router.push(familyHref(`/app/enfants/${childId}/seance/${r.data.sessionId}`, householdId));
      return;
    }
    if (r.kind === "expired") {
      window.location.assign("/connexion?etat=session-expiree");
      return;
    }
    if (r.kind === "uncertain") {
      setOutcome({ kind: "uncertain" });
      return;
    }
    setOutcome({ kind: "refused", text: messageFor(r.problem.code), existing: r.problem.existingSessionId ?? null });
    router.refresh();
  }

  return (
    <div className="stack">
      <Button size="lg" onClick={() => void start()} loading={busy} loadingLabel="Ouverture de la séance…">
        {label}
      </Button>
      {outcome ? (
        <div ref={ref} tabIndex={-1}>
          {outcome.kind === "uncertain" ? (
            <Notice tone="ochre" icon="alert" role="alert">
              <p>{UNKNOWN_OUTCOME}</p>
              <div className="row">
                <Button variant="secondary" className="btn-sm" onClick={() => void start()}>
                  Réessayer (même demande)
                </Button>
                <Button variant="quiet" className="btn-sm" onClick={() => router.refresh()}>
                  Vérifier l’état actuel
                </Button>
              </div>
            </Notice>
          ) : (
            <Notice tone="ochre" icon="alert" role="alert">
              <p>{outcome.text}</p>
              {outcome.existing ? (
                <Link className="btn btn-secondary btn-sm" href={familyHref(`/app/enfants/${childId}/seance/${outcome.existing}`, householdId)}>
                  Ouvrir la séance de ce jour
                </Link>
              ) : null}
            </Notice>
          )}
        </div>
      ) : null}
    </div>
  );
}
