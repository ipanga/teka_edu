"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { confirmIdentity, StepUpFields, stepUpFieldErrors } from "@/components/account/StepUp";
import { outcomeUnknown, postJson } from "@/components/forms/api";
import { EDITORIAL_ACTOR_HEADER } from "@/shared/contracts/editorial-ui";
import { ErrorSummary, type FormError } from "@/components/ui/ErrorSummary";
import { Icon } from "@/components/ui/Icon";
import { messageFor } from "@/shared/i18n/fr";
import { DECISION_FR, RIGHTS_FR } from "./labels";

const DECISIONS = ["in_review", "changes_requested", "rejected", "content_review_passed"] as const;
const RIGHTS = ["unknown", "evidence_requested", "evidence_received_pending_owner", "problem_reported"] as const;
const answer = z.object({ id: z.number(), rightsCleared: z.literal(false), productionEligible: z.literal(false) });

type State = { kind: "idle" } | { kind: "busy" } | { kind: "done" } | { kind: "error"; message: string } | { kind: "unknown" };

/**
 * TEKA-V2-P07C: records ONE review / rights-evidence decision for one exact media version (id, version, digest).
 * Fresh identity confirmation first (password + a NEW authenticator code: POST /api/v1/account/step-up, valid 10 min,
 * single use), then the decision, whose SQL function consumes that proof and writes the review row and its audit row
 * together. The secrets live in React state only and are cleared as soon as the confirmation answers, on pagehide and
 * on unmount. No choice here can mark rights as cleared or an asset as production-eligible (owner gate G4).
 * An unknown outcome is never re-sent automatically: the page is reloaded to show what was recorded.
 */
export function MediaReviewForm({ mediaId, version, sha256, actorId }: { mediaId: string; version: number; sha256: string; actorId: string }) {
  const router = useRouter();
  const [decision, setDecision] = useState<(typeof DECISIONS)[number]>("in_review");
  const [rights, setRights] = useState<(typeof RIGHTS)[number]>("unknown");
  const [note, setNote] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ kind: "idle" });
  const inFlight = useRef(false);
  const clear = useCallback(() => {
    setPassword("");
    setCode("");
  }, []);
  useEffect(() => {
    window.addEventListener("pagehide", clear);
    return () => {
      window.removeEventListener("pagehide", clear);
      clear();
    };
  }, [clear]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const errs = stepUpFieldErrors("sa-review", "password_totp", password, code);
    if (note.trim().length > 500) errs.push({ field: "sa-review-note", message: "La note est limitée à 500 caractères." });
    setErrors(errs);
    setAttempt((n) => n + 1);
    if (errs.length) return;
    inFlight.current = true;
    setState({ kind: "busy" });
    const body = { mediaId, version, sha256, decision, rights, note: note.trim() || null };
    const pw = password;
    const c = code;
    clear();
    try {
      const proof = await confirmIdentity("password_totp", pw, c);
      if (!proof.ok) {
        setState({ kind: "error", message: proof.message });
        if (proof.signedOut) router.push("/connexion?etat=connexion-requise");
        return;
      }
      const r = await postJson("/api/v1/admin/media/reviews", body, { [EDITORIAL_ACTOR_HEADER]: actorId }, answer);
      if (r.ok) {
        setState({ kind: "done" });
        setNote("");
        router.refresh();
        return;
      }
      if (outcomeUnknown(r)) {
        setState({ kind: "unknown" });
        return;
      }
      setState({ kind: "error", message: messageFor(r.problem?.code) });
    } finally {
      inFlight.current = false;
    }
  }

  const busy = state.kind === "busy";
  return (
    <form className="stack sa-form" onSubmit={(e) => void submit(e)} noValidate>
      <ErrorSummary id="sa-review-errors" errors={errors} attempt={attempt} />
      <div className="field">
        <label className="label" htmlFor="sa-review-decision">
          Décision de revue du contenu
        </label>
        <select id="sa-review-decision" className="select" value={decision} onChange={(e) => setDecision(e.target.value as (typeof DECISIONS)[number])} disabled={busy}>
          {DECISIONS.map((d) => (
            <option key={d} value={d}>
              {DECISION_FR[d]}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="label" htmlFor="sa-review-rights">
          Pièces de droits
        </label>
        <select id="sa-review-rights" className="select" value={rights} onChange={(e) => setRights(e.target.value as (typeof RIGHTS)[number])} disabled={busy}>
          {RIGHTS.map((d) => (
            <option key={d} value={d}>
              {RIGHTS_FR[d]}
            </option>
          ))}
        </select>
        <p className="hint">Aucun choix ne valide les droits : la validation des droits (G4) reste une décision de la personne propriétaire.</p>
      </div>
      <div className="field">
        <label className="label" htmlFor="sa-review-note">
          Note (facultative, 500 caractères au plus)
        </label>
        <textarea id="sa-review-note" className="input" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} />
      </div>
      <StepUpFields idPrefix="sa-review" method="password_totp" password={password} onPassword={setPassword} code={code} onCode={setCode} errors={errors} disabled={busy} />
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <Icon name="shield" />
          {busy ? "Enregistrement…" : "Confirmer et consigner"}
        </button>
      </div>
      <div role="status" aria-live="polite">
        {state.kind === "done" ? <p className="notice">Décision consignée et inscrite au journal d’audit. Les droits restent à valider par la personne propriétaire.</p> : null}
        {state.kind === "unknown" ? <p className="notice notice-ochre">La réponse n’est pas arrivée. Rechargez la page pour voir si la décision a été consignée ; rien n’est renvoyé automatiquement.</p> : null}
        {state.kind === "error" ? <p className="notice notice-danger">{state.message}</p> : null}
      </div>
    </form>
  );
}
