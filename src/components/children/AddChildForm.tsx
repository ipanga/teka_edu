"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { postJson } from "@/components/forms/api";
import { ClientForm } from "@/components/forms/ClientForm";
import { useFocusOnReveal } from "@/components/forms/useFocusOnReveal";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import {
  CHILD_NAME_MAX,
  childCreatedResponse,
  childNameIssue,
  CURRENT_ACADEMIC_YEAR,
  dayWithinYear,
  isCalendarDay,
  LEVEL_LABEL,
  normalizeChildName,
  type Level,
} from "@/shared/contracts/children";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";
import { familyHref } from "@/shared/links";

const YEAR = CURRENT_ACADEMIC_YEAR;

export const NAME_MESSAGES = {
  required: "Indiquez un prénom d’usage ou un surnom.",
  too_long: `Le prénom ne doit pas dépasser ${CHILD_NAME_MAX} caractères.`,
  invalid_name: "Pas d’adresse e-mail, ni de date ou de numéro (deux chiffres ou plus) dans le prénom ; au moins une lettre.",
} as const;
export const START_MESSAGE = "Choisissez une date de l’année scolaire 2026-2027, du 1er septembre 2026 au 2 juillet 2027, ou laissez vide.";

/** Client checks mirror the server contract (the server decides; this only helps typing). */
export function startDateIssue(value: string): string | null {
  if (!value) return null;
  return isCalendarDay(value) && dayWithinYear(value, YEAR) ? null : START_MESSAGE;
}

/**
 * POST /api/v1/households/{hid}/children. One Idempotency-Key per form instance: a retry
 * after a network error replays the same creation instead of creating a second profile.
 * The key lives in memory only; « Ajouter un autre enfant » starts a new form (new key).
 */
export function AddChildForm({ householdId, existingNames }: { householdId: string; existingNames: string[] }) {
  const [name, setName] = useState("");
  const [level, setLevel] = useState<Level | null>(null);
  const [start, setStart] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: string; name: string; level: Level } | null>(null);
  const [key, setKey] = useState(() => crypto.randomUUID());
  // Names known when the page was rendered, plus the profiles created from this form since.
  const [known, setKnown] = useState(existingNames);
  const headingRef = useFocusOnReveal<HTMLHeadingElement>(created !== null, true);

  const normalized = normalizeChildName(name);
  const duplicate = normalized.length > 0 && known.some((n) => n.toLocaleLowerCase("fr-FR") === normalized.toLocaleLowerCase("fr-FR"));

  function reset() {
    setName("");
    setLevel(null);
    setStart("");
    setErrors([]);
    setCreated(null);
    setKey(crypto.randomUUID());
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setAttempt((a) => a + 1);
    const errs: FormError[] = [];
    const issue = childNameIssue(normalized);
    if (issue) errs.push({ field: "add-name", message: NAME_MESSAGES[issue] });
    if (!level) errs.push({ field: "add-level-ps", message: "Choisissez Petite Section ou Grande Section." });
    const s = startDateIssue(start);
    if (s) errs.push({ field: "add-start", message: s });
    setErrors(errs);
    if (errs.length > 0 || !level) return;
    setBusy(true);
    const r = await postJson(
      `/api/v1/households/${householdId}/children`,
      { preferredName: normalized, level, academicYear: YEAR.id, startDate: start || null },
      { "Idempotency-Key": key },
      childCreatedResponse,
    );
    setBusy(false);
    if (r.ok) {
      setCreated({ id: r.data.child.id, name: normalized, level });
      setKnown((k) => [...k, normalized]);
      return;
    }
    if (r.status === 401) {
      window.location.assign("/connexion?etat=session-expiree");
      return;
    }
    const code = r.problem?.code;
    if (code === "invalid_name") setErrors([{ field: "add-name", message: NAME_MESSAGES.invalid_name }]);
    else if (code === "date_outside_year") setErrors([{ field: "add-start", message: START_MESSAGE }]);
    else if (code === "not_found") setErrors([{ field: "add-name", message: "Ce foyer n’est plus accessible depuis ce compte. Rechargez la page." }]);
    else setErrors([{ field: "add-name", message: r.network ? NETWORK_ERROR : messageFor(code) }]);
  }

  if (created) {
    return (
      <div className="card stack">
        <h2 ref={headingRef} tabIndex={-1}>
          Profil de {created.name} créé
        </h2>
        <p className="muted">
          {created.name} est inscrit·e en {LEVEL_LABEL[created.level]} pour l’année scolaire {YEAR.id}. Son profil a son propre identifiant :
          il reste distinct de tout autre profil, même au même prénom ou dans la même classe.
        </p>
        <div className="row">
          <Link className="btn btn-primary" href={familyHref(`/app/enfants/${created.id}`, householdId)}>
            Voir le profil
          </Link>
          <button type="button" className="btn btn-secondary" onClick={reset}>
            <Icon name="plus" />
            Ajouter un autre enfant
          </button>
          <Link className="btn btn-quiet" href={familyHref("/app", householdId)}>
            Retour à Mes enfants
          </Link>
        </div>
      </div>
    );
  }

  return (
    <ClientForm className="card stack" noValidate onSubmit={(e) => void onSubmit(e)}>
      <ErrorSummary id="add-sum" errors={errors} attempt={attempt} />
      <TextField
        id="add-name"
        label="Prénom d’usage ou surnom"
        hint="Visible seulement par les adultes autorisés de votre foyer. Pas de nom de famille."
        maxLength={CHILD_NAME_MAX * 2}
        autoComplete="off"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={fieldError(errors, "add-name")}
        disabled={busy}
      />
      {duplicate ? (
        <Notice tone="sage" role="status">
          <p>Un autre profil de votre foyer porte déjà ce prénom. Les deux resteront distincts : chacun a son identifiant et son propre suivi.</p>
        </Notice>
      ) : null}
      <fieldset className="field" aria-describedby={fieldError(errors, "add-level-ps") ? "add-level-err" : undefined}>
        <legend className="legend">Niveau</legend>
        <div className="choices">
          {(["PS", "GS"] as const).map((lv) => (
            <label className="choice" key={lv}>
              <input
                type="radio"
                id={`add-level-${lv.toLowerCase()}`}
                name="add-level"
                value={lv}
                checked={level === lv}
                onChange={() => setLevel(lv)}
                disabled={busy}
                aria-invalid={fieldError(errors, "add-level-ps") ? true : undefined}
              />
              <span>
                <span className={`lvl-mark ${lv === "GS" ? "lvl-gs" : "lvl-ps"}`} aria-hidden="true" />
                {LEVEL_LABEL[lv]}
              </span>
            </label>
          ))}
        </div>
        {fieldError(errors, "add-level-ps") ? (
          <p className="field-error" id="add-level-err">
            <Icon name="alert" />
            <span>{fieldError(errors, "add-level-ps")}</span>
          </p>
        ) : null}
      </fieldset>
      <div className="field">
        <label htmlFor="add-year">Année scolaire</label>
        <span className="hint" id="add-year-hint">
          Du 1er septembre 2026 au 2 juillet 2027.
        </span>
        <select className="select" id="add-year" aria-describedby="add-year-hint" disabled={busy} defaultValue={YEAR.id}>
          <option value={YEAR.id}>{YEAR.id}</option>
        </select>
      </div>
      <TextField
        id="add-start"
        type="date"
        label="Date de début avec Teka (facultatif)"
        hint="Choisie par vous. Les dates antérieures ne sont jamais des retards. Laissez vide si vous ne savez pas encore."
        min={YEAR.start}
        max={YEAR.end}
        value={start}
        onChange={(e) => setStart(e.target.value)}
        error={fieldError(errors, "add-start")}
        disabled={busy}
      />
      <Notice tone="sage" icon="shield" role="note">
        <p>
          Nous ne demandons ni nom de famille, ni date de naissance, ni photo. L’enfant reçoit un identifiant unique : deux enfants au même prénom
          ou dans la même classe restent distincts.
        </p>
      </Notice>
      <div className="row">
        <Button type="submit" size="lg" loading={busy} loadingLabel="Création du profil…">
          Créer le profil
        </Button>
        <Link className="btn btn-quiet" href={familyHref("/app", householdId)}>
          Annuler
        </Link>
      </div>
    </ClientForm>
  );
}
