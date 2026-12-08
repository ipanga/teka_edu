"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { confirmIdentity, StepUpFields, stepUpFieldErrors } from "@/components/account/StepUp";
import { outcomeUnknown, postJson } from "@/components/forms/api";
import { ErrorSummary, type FormError } from "@/components/ui/ErrorSummary";
import { Icon } from "@/components/ui/Icon";
import { EDITORIAL_ACTOR_HEADER } from "@/shared/contracts/editorial-ui";
import { messageFor } from "@/shared/i18n/fr";

const answer = z.object({ status: z.literal("revoked"), grantId: z.string(), sessionsEnded: z.number(), self: z.boolean() });

const REFUSALS: Record<string, string> = {
  last_superadmin: "Révocation refusée : ce serait le dernier rôle de superadministration qualifié. Rien n’a été modifié.",
  staff_grant_already_revoked: "Ce rôle est déjà révoqué. Rechargez la page.",
  step_up_required: "La confirmation d’identité a expiré ou a déjà servi. Saisissez un nouveau code.",
  editorial_actor_mismatch: "La session a changé depuis l’ouverture de la page. Rechargez la page.",
  version_conflict: "Une autre révocation est en cours. Rechargez la page.",
};

type State = { kind: "idle" } | { kind: "busy" } | { kind: "done"; sessionsEnded: number } | { kind: "error"; message: string } | { kind: "unknown" };

/**
 * TEKA-V2-P07C module 7: revokes ONE staff grant through the security stream's API
 * (POST /api/v1/admin/security/staff-grants/{grantId}/revocation, migration 0029). A reason, then a fresh identity
 * confirmation (password + a NEW authenticator code: POST /api/v1/account/step-up, 10 min, single use) that the SQL
 * function consumes; the revocation, the end of the holder's sessions and the audit row happen in SQL together. The
 * request is bound to the Superadmin who opened the page (actor header). A self-revocation signs this session out.
 * Secrets live in React state only and are cleared after use, on pagehide and on unmount. Nothing is re-sent
 * automatically after an unknown outcome.
 */
export function StaffRevokeForm({ grantId, actorId, label, self }: { grantId: string; actorId: string; label: string; self: boolean }) {
  const router = useRouter();
  const p = `sa-rev-${grantId.slice(0, 8)}`;
  const [reason, setReason] = useState("");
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
    const errs = stepUpFieldErrors(p, "password_totp", password, code);
    const r = reason.trim();
    if (r.length < 1 || r.length > 300) errs.unshift({ field: `${p}-reason`, message: "Indiquez un motif (300 caractères au plus)." });
    setErrors(errs);
    setAttempt((n) => n + 1);
    if (errs.length) return;
    inFlight.current = true;
    setState({ kind: "busy" });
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
      const res = await postJson(`/api/v1/admin/security/staff-grants/${grantId}/revocation`, { reason: r }, { [EDITORIAL_ACTOR_HEADER]: actorId }, answer);
      if (res.ok) {
        if (res.data.self) {
          router.push("/connexion?etat=connexion-requise");
          return;
        }
        // The revoked grant loses its form on the next render: the confirmation is carried by the page address.
        setState({ kind: "done", sessionsEnded: res.data.sessionsEnded });
        setReason("");
        router.push(`/admin/roles?revoques=1&fait=revocation&sessions=${res.data.sessionsEnded}`);
        return;
      }
      if (outcomeUnknown(res)) {
        setState({ kind: "unknown" });
        return;
      }
      const codeName = res.problem?.code ?? "";
      setState({ kind: "error", message: REFUSALS[codeName] ?? messageFor(codeName) });
    } finally {
      inFlight.current = false;
    }
  }

  const busy = state.kind === "busy";
  return (
    <details className="sa-revoke">
      <summary>Révoquer ce rôle ({label})</summary>
      <form className="stack sa-form" onSubmit={(e) => void submit(e)} noValidate>
        <ErrorSummary id={`${p}-errors`} errors={errors} attempt={attempt} />
        {self ? <p className="notice notice-ochre">C’est votre propre rôle : après la révocation, toutes vos sessions se terminent.</p> : null}
        <div className="field">
          <label className="label" htmlFor={`${p}-reason`}>
            Motif (obligatoire, 300 caractères au plus)
          </label>
          <textarea id={`${p}-reason`} className="input" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy} />
        </div>
        <StepUpFields idPrefix={p} method="password_totp" password={password} onPassword={setPassword} code={code} onCode={setCode} errors={errors} disabled={busy} />
        <div className="row">
          <button type="submit" className="btn btn-danger" disabled={busy}>
            <Icon name="shield" />
            {busy ? "Révocation…" : "Confirmer et révoquer"}
          </button>
        </div>
        <div role="status" aria-live="polite">
          {state.kind === "done" ? <p className="notice">Rôle révoqué et inscrit au journal d’audit ; {state.sessionsEnded} session(s) de la personne terminée(s).</p> : null}
          {state.kind === "unknown" ? <p className="notice notice-ochre">La réponse n’est pas arrivée. Rechargez la page pour voir si le rôle a été révoqué ; rien n’est renvoyé automatiquement.</p> : null}
          {state.kind === "error" ? <p className="notice notice-danger">{state.message}</p> : null}
        </div>
      </form>
    </details>
  );
}
