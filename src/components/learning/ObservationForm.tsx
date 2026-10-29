"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { ClientForm } from "@/components/forms/ClientForm";
import { useFocusOnReveal } from "@/components/forms/useFocusOnReveal";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import {
  codePoints,
  COMPREHENSION_VALUES,
  CONCEPT_VALUES,
  EVIDENCE_SCOPES,
  HELP_VALUES,
  NOTE_MAX_CODE_POINTS,
  normaliseNote,
  PRODUCTION_VALUES,
  type ObservationRecorded,
} from "@/shared/contracts/observation";
import { observationRecordedShape } from "@/shared/contracts/learning-responses";
import { DOMAIN_LABEL_FR, isStatDomain } from "@/shared/contracts/statistics";
import { addDaysIso, dayFr } from "@/shared/format-fr";
import { messageFor, UNKNOWN_OUTCOME } from "@/shared/i18n/fr";
import { COMPREHENSION_LABEL, CONCEPT_LABEL, EVIDENCE_LABEL, HELP_LABEL, PRODUCTION_LABEL } from "@/shared/i18n/learning-fr";
import { useAlive, useIntent } from "./intent";

export type CompetencyOption = { competencyId: string; objectiveFr: string; domain: string; languageGuard: boolean; contextGuard: boolean };

export type CorrectionTarget = CompetencyOption & {
  observationId: string;
  observedOn: string;
  kind: "lesson" | "spontaneous";
  sessionId: string | null;
  concept: (typeof CONCEPT_VALUES)[number];
  comprehension: (typeof COMPREHENSION_VALUES)[number];
  production: (typeof PRODUCTION_VALUES)[number];
  help: (typeof HELP_VALUES)[number];
  evidenceScope: (typeof EVIDENCE_SCOPES)[number];
  note: string | null;
};

type Values = {
  competencyId: string;
  observedOn: string;
  concept: (typeof CONCEPT_VALUES)[number];
  comprehension: (typeof COMPREHENSION_VALUES)[number];
  production: (typeof PRODUCTION_VALUES)[number];
  help: (typeof HELP_VALUES)[number];
  evidenceScope: (typeof EVIDENCE_SCOPES)[number];
  note: string;
};

/** The server's field and problem codes, attached to the field they concern. */
const CODE_FIELD: Record<string, keyof Values | "general"> = {
  all_not_observed: "concept",
  language_objective_needs_french_answer: "production",
  context_limited_needs_authentic_setting: "evidenceScope",
  observed_on_in_future: "observedOn",
  observed_on_out_of_window: "observedOn",
  competency_not_available: "competencyId",
  note_too_long: "note",
  note_invalid: "note",
  invalid_date: "observedOn",
  invalid_competency: "competencyId",
};
const FIELD_MESSAGES: Record<string, string> = {
  note_too_long: `La note dépasse ${NOTE_MAX_CODE_POINTS} caractères.`,
  note_invalid: "La note contient un caractère qui ne peut pas être enregistré.",
  invalid_date: "Choisissez une date valable.",
  invalid_competency: "Choisissez une compétence de la liste.",
};

/**
 * One short end-of-session (or spontaneous) observation, or a CORRECTION of an earlier record.
 * The four dimensions are independent and all start at « Non observé »; nothing is derived from
 * another. The guards are explained before sending and decided again by the server (any refusal
 * keeps every value and moves focus to the summary). A correction keeps its target's competency
 * and creates a NEW record; the original stays in the history. Observations are never required
 * to close a session, and closing never creates one.
 *
 * Unknown outcome (C4-UNKNOWN-OBSERVATION-KEY-DISCARD): the first request is FROZEN (key, path,
 * body; useIntent). The fields are locked until a definitive answer, so what is shown is what
 * was sent; « Renvoyer la même observation » re-sends that exact request (the server answers
 * the stored record if it committed: never a duplicate); « Vérifier l’historique » re-reads the
 * history WITHOUT releasing the intent. Only a validated success or refusal releases it.
 */
export function ObservationForm({
  childId,
  today,
  competencies,
  suggested,
  sessionId,
  correction,
  onSaved,
  onCancel,
  onVerify,
  verifyHref,
}: {
  childId: string;
  today: string;
  competencies: CompetencyOption[];
  suggested: string[];
  sessionId: string | null;
  correction?: CorrectionTarget;
  onSaved?: (saved: ObservationRecorded) => void;
  onCancel?: () => void;
  /** Re-reads the history shown on the same page (the intent is kept). Default: a fresh server render of this page. */
  onVerify?: () => void;
  /** Or: the page holding the history, opened in a new tab (this form and its intent stay). */
  verifyHref?: string;
}) {
  const router = useRouter();
  const alive = useAlive();
  const { send, unknown } = useIntent(observationRecordedShape);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const f = (name: string) => `obs-${uid}-${name}`;
  const initial: Values = correction
    ? { competencyId: correction.competencyId, observedOn: today, concept: correction.concept, comprehension: correction.comprehension, production: correction.production, help: correction.help, evidenceScope: correction.evidenceScope, note: correction.note ?? "" }
    : { competencyId: "", observedOn: today, concept: "not_observed", comprehension: "not_observed", production: "not_observed", help: "not_observed", evidenceScope: "home", note: "" };
  const [v, setV] = useState<Values>(initial);
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ kind: "saved"; on: string; replayed: boolean } | { kind: "uncertain" } | { kind: "refused"; text: string } | null>(null);
  const stateRef = useFocusOnReveal<HTMLDivElement>(state !== null);
  const comp: CompetencyOption | undefined = correction ?? competencies.find((c) => c.competencyId === v.competencyId);
  const set = <K extends keyof Values>(k: K, value: Values[K]) => setV((x) => ({ ...x, [k]: value }));
  const notePoints = codePoints(v.note);
  const minDay = addDaysIso(today, -14);

  function localErrors(): FormError[] {
    const out: FormError[] = [];
    if (!comp) out.push({ field: f("competencyId"), message: "Choisissez la compétence observée." });
    if (!(v.observedOn >= minDay && v.observedOn <= today)) out.push({ field: f("observedOn"), message: `Choisissez un jour entre le ${dayFr(minDay)} et aujourd’hui.` });
    if (v.concept === "not_observed" && v.comprehension === "not_observed" && v.production === "not_observed" && v.help === "not_observed") out.push({ field: f("concept"), message: messageFor("all_not_observed") });
    if (comp?.languageGuard && v.concept === "demonstrated" && v.production !== "words" && v.production !== "sentence") out.push({ field: f("production"), message: messageFor("language_objective_needs_french_answer") });
    if (comp?.contextGuard && v.concept === "demonstrated" && v.evidenceScope !== "authentic") out.push({ field: f("evidenceScope"), message: messageFor("context_limited_needs_authentic_setting") });
    if (notePoints > NOTE_MAX_CODE_POINTS) out.push({ field: f("note"), message: FIELD_MESSAGES.note_too_long! });
    return out;
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setAttempt((a) => a + 1);
    // A retry of an unconfirmed intent re-sends the frozen request (already validated).
    if (!unknown) {
      setState(null);
      const local = localErrors();
      setErrors(local);
      if (local.length > 0) return;
    }
    setBusy(true);
    const body = {
      competencyId: comp!.competencyId,
      observedOn: v.observedOn,
      kind: correction ? correction.kind : sessionId ? "lesson" : "spontaneous",
      sessionId: correction ? correction.sessionId : sessionId,
      concept: v.concept,
      comprehension: v.comprehension,
      production: v.production,
      help: v.help,
      evidenceScope: v.evidenceScope,
      note: normaliseNote(v.note),
      ...(correction ? { supersedesObservationId: correction.observationId } : {}),
    };
    const r = await send(`/api/v1/children/${childId}/observations`, body);
    if (!alive.current) return;
    setBusy(false);
    if (r.kind === "ok") {
      setState({ kind: "saved", on: r.data.observedOn, replayed: r.data.replayed === true });
      if (!correction) setV(initial);
      if (onSaved) onSaved(r.data);
      else router.refresh();
      return;
    }
    if (r.kind === "expired") {
      window.location.assign("/connexion?etat=session-expiree");
      return;
    }
    if (r.kind === "uncertain") {
      setState({ kind: "uncertain" });
      return;
    }
    setState(null);
    const fieldErrs = (r.problem.errors ?? []).map((x) => ({ field: f(CODE_FIELD[x.code] ?? CODE_FIELD[x.field] ?? "general"), message: FIELD_MESSAGES[x.code] ?? messageFor(x.code) }));
    const code = r.problem.code;
    const target = code ? CODE_FIELD[code] : undefined;
    const mapped = code && target ? [{ field: f(target), message: messageFor(code) }] : [];
    const all = [...fieldErrs, ...mapped].filter((x) => !x.field.endsWith("-general"));
    if (all.length > 0) setErrors(all);
    else setState({ kind: "refused", text: messageFor(code) });
  }

  const guardHints = (
    <>
      {comp?.languageGuard ? <p className="hint">Objectif de langage : « Démontré » demande une réponse en français (mots ou phrase).</p> : null}
      {comp?.contextGuard ? <p className="hint">Objectif lié au contexte : à la maison, c’est une préparation ; « Démontré » demande un cadre authentique.</p> : null}
    </>
  );
  const sel = <K extends "concept" | "comprehension" | "production" | "help">(k: K, label: string, values: readonly Values[K][], labels: Record<string, string>) => (
    <div className="field dim-sel">
      <label htmlFor={f(k)}>{label}</label>
      <select id={f(k)} className="select" value={v[k]} onChange={(e) => set(k, e.target.value as Values[K])} aria-invalid={fieldError(errors, f(k)) ? true : undefined}>
        {values.map((x) => (
          <option key={x} value={x}>
            {labels[x]}
          </option>
        ))}
      </select>
      {fieldError(errors, f(k)) ? <span className="field-error">{fieldError(errors, f(k))}</span> : null}
    </div>
  );
  const groups = new Map<string, CompetencyOption[]>();
  for (const c of competencies) if (!suggested.includes(c.competencyId)) groups.set(c.domain, [...(groups.get(c.domain) ?? []), c]);
  const suggestedOptions = competencies.filter((c) => suggested.includes(c.competencyId));

  return (
    <ClientForm className="obs-card" onSubmit={(e) => void submit(e)} noValidate aria-labelledby={f("title")}>
      <h3 id={f("title")}>{correction ? `Corriger l’observation du ${dayFr(correction.observedOn)}` : "Noter une observation"}</h3>
      <p className="small muted">
        {correction
          ? "La correction crée un nouvel enregistrement ; l’observation d’origine reste dans l’historique, marquée « remplacée »."
          : "Tout est « Non observé » par défaut. Notez seulement ce que vous avez vu : chaque dimension est indépendante."}
      </p>
      <ErrorSummary id={f("errors")} errors={errors} attempt={attempt} />
      <fieldset className="plain-fieldset stack" disabled={unknown || busy} aria-describedby={unknown ? f("locked") : undefined}>
      {correction ? (
        <p>
          <strong>{correction.objectiveFr}</strong> <span className="small muted">({correction.competencyId})</span>
        </p>
      ) : (
        <div className="field">
          <label htmlFor={f("competencyId")}>Compétence observée</label>
          <select id={f("competencyId")} className="select" value={v.competencyId} onChange={(e) => set("competencyId", e.target.value)} aria-invalid={fieldError(errors, f("competencyId")) ? true : undefined}>
            <option value="">Choisir…</option>
            {suggestedOptions.length > 0 ? (
              <optgroup label="Travaillées dans cette leçon">
                {suggestedOptions.map((c) => (
                  <option key={c.competencyId} value={c.competencyId}>
                    {c.objectiveFr}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {[...groups.entries()].map(([d, cs]) => (
              <optgroup key={d} label={isStatDomain(d) ? DOMAIN_LABEL_FR[d] : d}>
                {cs.map((c) => (
                  <option key={c.competencyId} value={c.competencyId}>
                    {c.objectiveFr}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <span className="hint">Toutes les compétences du niveau actuel ({competencies.length}) : une observation spontanée peut porter sur n’importe laquelle.</span>
          {fieldError(errors, f("competencyId")) ? <span className="field-error">{fieldError(errors, f("competencyId"))}</span> : null}
        </div>
      )}
      {guardHints}
      <div className="dims">
        {sel("concept", "La notion", CONCEPT_VALUES, CONCEPT_LABEL)}
        {sel("comprehension", "Compréhension du français", COMPREHENSION_VALUES, COMPREHENSION_LABEL)}
        {sel("production", "Expression en français", PRODUCTION_VALUES, PRODUCTION_LABEL)}
        {sel("help", "Seul ou avec aide", HELP_VALUES, HELP_LABEL)}
      </div>
      <fieldset className="field" aria-describedby={fieldError(errors, f("evidenceScope")) ? f("evidenceScope-err") : undefined}>
        <legend className="legend">Où l’avez-vous observé ?</legend>
        <div className="choices" id={f("evidenceScope")} tabIndex={-1}>
          {EVIDENCE_SCOPES.map((s) => (
            <label className="choice" key={s}>
              <input type="radio" name={f("evidenceScope")} value={s} checked={v.evidenceScope === s} onChange={() => set("evidenceScope", s)} />
              <span>{EVIDENCE_LABEL[s]}</span>
            </label>
          ))}
        </div>
        {fieldError(errors, f("evidenceScope")) ? (
          <span id={f("evidenceScope-err")} className="field-error">
            {fieldError(errors, f("evidenceScope"))}
          </span>
        ) : null}
      </fieldset>
      <div className="field">
        <label htmlFor={f("observedOn")}>Jour observé</label>
        <input id={f("observedOn")} className="input" type="date" min={minDay} max={today} value={v.observedOn} onChange={(e) => set("observedOn", e.target.value)} aria-invalid={fieldError(errors, f("observedOn")) ? true : undefined} />
        <span className="hint">Jusqu’à 14 jours en arrière ; jamais dans le futur.{correction ? " Une correction peut porter une date antérieure à celle de l’observation corrigée." : ""}</span>
        {fieldError(errors, f("observedOn")) ? <span className="field-error">{fieldError(errors, f("observedOn"))}</span> : null}
      </div>
      <div className="field">
        <label htmlFor={f("note")}>Note (facultative, privée)</label>
        <textarea id={f("note")} className="textarea" value={v.note} onChange={(e) => set("note", e.target.value)} aria-describedby={f("note-count")} aria-invalid={fieldError(errors, f("note")) ? true : undefined} />
        <span id={f("note-count")} className="hint">
          {notePoints} / {NOTE_MAX_CODE_POINTS} caractères
        </span>
        {fieldError(errors, f("note")) ? <span className="field-error">{fieldError(errors, f("note"))}</span> : null}
      </div>
      </fieldset>
      {state ? (
        <div ref={stateRef} tabIndex={-1}>
          {state.kind === "saved" ? (
            <Notice tone="sage" icon="checkCircle" role="status">
              <p>
                {correction ? "Correction enregistrée" : "Observation enregistrée"} pour le {dayFr(state.on)}.{state.replayed ? " Elle avait déjà été reçue : aucun doublon n’a été créé." : ""}
              </p>
            </Notice>
          ) : state.kind === "uncertain" ? (
            <Notice tone="ochre" icon="alert" role="alert">
              <p>{UNKNOWN_OUTCOME}</p>
              <p id={f("locked")} className="small">
                Les champs restent verrouillés tant que la réponse n’est pas confirmée. Renvoyer la même observation ne peut pas créer de doublon : si elle a déjà été enregistrée, Teka le confirmera.
              </p>
              <div className="row">
                <Button variant="secondary" className="btn-sm" loading={busy} loadingLabel="Envoi…" onClick={() => void submit()}>
                  Renvoyer la même observation
                </Button>
                {verifyHref && !onVerify ? (
                  <a className="btn btn-quiet btn-sm" href={verifyHref} target="_blank" rel="noopener">
                    Vérifier l’historique (nouvel onglet)
                  </a>
                ) : (
                  <Button variant="quiet" className="btn-sm" onClick={onVerify ?? (() => router.refresh())}>
                    Vérifier l’historique
                  </Button>
                )}
              </div>
            </Notice>
          ) : (
            <Notice tone="ochre" icon="alert" role="alert">
              <p>{state.text}</p>
            </Notice>
          )}
        </div>
      ) : null}
      <div className="row form-actions">
        <Button type="submit" loading={busy && !unknown} loadingLabel="Enregistrement…" disabled={unknown}>
          <Icon name="checkCircle" />
          {correction ? "Enregistrer la correction" : "Enregistrer l’observation"}
        </Button>
        {onCancel && !unknown ? (
          <Button variant="quiet" onClick={onCancel}>
            Annuler
          </Button>
        ) : null}
      </div>
    </ClientForm>
  );
}
