"use client";

/**
 * Owner publication (explicit, digest-bound decision) and withdrawal of a pilot edition. The forms send the digest the
 * page displayed and the route's visible edition the page saw; the server and SQL refuse a stale one. The publication
 * is for the PRIVATE fixture evaluation only: no production, no public eligibility, no media approval.
 * Phase 07-C: both actions are sensitive. Right before sending, the staff member confirms their identity (password and
 * a NEW authenticator code: POST /api/v1/account/step-up, one proof per action, 10 minutes); migration 0029 consumes
 * the proof in SQL with the event. The fields are cleared as soon as they are read (useStepUp).
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { StepUpFields } from "@/components/account/StepUp";
import { useStepUp } from "@/components/editorial/stepUp";
import type { FormError } from "@/components/ui/ErrorSummary";
import { IssueList } from "./Badges";
import { pilotApi, refusalFr, type FieldIssue } from "./api";

type Common = { actor: string; editionId: string; contentSha256: string };

/** Confirms identity right before a sensitive action; null when confirmed, else the message to show. */
async function confirmFirst(step: ReturnType<typeof useStepUp>, setErrors: (e: FormError[]) => void): Promise<string | null> {
  const errs = step.errors();
  setErrors(errs);
  if (errs.length) return "Confirmez votre identité (mot de passe et nouveau code) avant l’envoi.";
  const c = await step.confirm();
  return c.ok ? null : c.message;
}

function StepUpBlock({ idPrefix, step, errors, disabled }: { idPrefix: string; step: ReturnType<typeof useStepUp>; errors: FormError[]; disabled: boolean }) {
  return (
    <div className="stack ed-stepup">
      <p className="small">
        Action sensible : confirmez votre identité juste avant l’envoi (mot de passe et nouveau code de l’application). Cette confirmation vaut 10 minutes, pour une seule action ; le
        mot de passe et le code sont effacés de la page dès l’envoi.
      </p>
      <StepUpFields idPrefix={idPrefix} method="password_totp" password={step.password} onPassword={step.setPassword} code={step.code} onCode={step.setCode} errors={errors} disabled={disabled} />
    </div>
  );
}


export function PublishPanel({ actor, editionId, contentSha256, routeVisibleEditionId, checksPass }: Common & { routeVisibleEditionId: string | null; checksPass: boolean }) {
  const router = useRouter();
  const [words, setWords] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [mediaAck, setMediaAck] = useState(false);
  const [notProd, setNotProd] = useState(false);
  const [policy, setPolicy] = useState<"resume_allowed" | "closed">("resume_allowed");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [issues, setIssues] = useState<FieldIssue[]>([]);
  const step = useStepUp("pub-su");
  const [stepErrors, setStepErrors] = useState<FormError[]>([]);
  const supersedes = routeVisibleEditionId !== null;
  const ready = reviewed && mediaAck && notProd && words.trim().length > 0 && checksPass;

  async function publish() {
    setBusy(true);
    const refused = await confirmFirst(step, setStepErrors);
    if (refused) {
      setBusy(false);
      return setMessage(refused);
    }
    const r = await pilotApi.post(`/editions/${editionId}/publication`, actor, {
      decision: "publish",
      reviewedSha256: contentSha256,
      expectedVisibleEditionId: routeVisibleEditionId,
      resumePolicy: supersedes ? policy : null,
      scope: "fixture_private_evaluation",
      review: { contentReviewed: true, mediaNotHumanApproved: true, notForProduction: true },
      ownerWords: words.trim(),
    });
    setBusy(false);
    if (!r.ok) {
      setIssues(r.errors);
      return setMessage(refusalFr(r));
    }
    router.refresh();
  }

  return (
    <section className="card stack" aria-labelledby="pub-h">
      <h2 id="pub-h">Décision de publication (responsable du contenu)</h2>
      <p className="small">
        Empreinte revue : <code>{contentSha256}</code>
      </p>
      <p className="small muted">
        Publication FICTIVE pour l’évaluation privée sur cette base de test jetable : jamais la production, jamais une diffusion publique.
        {supersedes ? ` Elle remplace l’édition visible ${routeVisibleEditionId} de cet itinéraire.` : " Aucun autre contenu n’est visible sur cet itinéraire."}
      </p>
      {!checksPass ? <p className="small">Les contrôles automatiques ne passent pas : la publication sera refusée.</p> : null}
      <label>
        <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} /> J’ai relu ce contenu exact (cette empreinte).
      </label>
      <label>
        <input type="checkbox" checked={mediaAck} onChange={(e) => setMediaAck(e.target.checked)} /> Les médias sont seulement disponibles pour l’évaluation privée ; aucun n’est
        approuvé par une personne.
      </label>
      <label>
        <input type="checkbox" checked={notProd} onChange={(e) => setNotProd(e.target.checked)} /> Ce n’est pas une publication en production.
      </label>
      {supersedes ? (
        <label>
          Séances déjà commencées sur l’édition remplacée
          <select value={policy} onChange={(e) => setPolicy(e.target.value as typeof policy)}>
            <option value="resume_allowed">peuvent être reprises</option>
            <option value="closed">sont closes (terminées en l’état)</option>
          </select>
        </label>
      ) : null}
      <label>
        Vos mots (enregistrés dans le journal)
        <textarea rows={3} maxLength={360} value={words} onChange={(e) => setWords(e.target.value)} />
      </label>
      <StepUpBlock idPrefix="pub-su" step={step} errors={stepErrors} disabled={busy} />
      <p>
        <button type="button" className="btn btn-primary" disabled={busy || !ready} onClick={() => void publish()}>
          Publier pour l’évaluation privée
        </button>
      </p>
      <div role="status" aria-live="polite">
        {message ? <p className="small">{message}</p> : null}
        <IssueList issues={issues} />
      </div>
    </section>
  );
}

export function WithdrawPanel({ actor, editionId, contentSha256 }: Common) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [policy, setPolicy] = useState<"resume_allowed" | "closed">("closed");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const step = useStepUp("wd-su");
  const [stepErrors, setStepErrors] = useState<FormError[]>([]);

  async function withdraw() {
    setBusy(true);
    const refused = await confirmFirst(step, setStepErrors);
    if (refused) {
      setBusy(false);
      return setMessage(refused);
    }
    const r = await pilotApi.post(`/editions/${editionId}/withdrawal`, actor, { reviewedSha256: contentSha256, resumePolicy: policy, reason: reason.trim() });
    setBusy(false);
    if (!r.ok) return setMessage(refusalFr(r));
    router.refresh();
  }

  return (
    <section className="card stack" aria-labelledby="wd-h">
      <h2 id="wd-h">Retirer cette édition</h2>
      <p className="small muted">Le retrait libère l’itinéraire. Le motif et la politique de reprise sont enregistrés dans le journal.</p>
      <label>
        Séances déjà commencées
        <select value={policy} onChange={(e) => setPolicy(e.target.value as typeof policy)}>
          <option value="closed">sont closes (terminées en l’état)</option>
          <option value="resume_allowed">peuvent être reprises</option>
        </select>
      </label>
      <label>
        Motif
        <textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <StepUpBlock idPrefix="wd-su" step={step} errors={stepErrors} disabled={busy} />
      <p>
        <button type="button" className="btn btn-secondary" disabled={busy || reason.trim() === ""} onClick={() => void withdraw()}>
          Retirer
        </button>
      </p>
      <div role="status" aria-live="polite">
        {message ? <p className="small">{message}</p> : null}
      </div>
    </section>
  );
}
