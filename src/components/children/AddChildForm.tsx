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
import { CLASS_LABEL_FR, classListFr } from "@/shared/class-labels";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";
import type { PilotEnrollmentOfferWire } from "@/shared/contracts/v2/pilot-transport";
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
/** TEKA-V2-P07B: the three classes of a V2 family. */
type Grade = "PS" | "MS" | "GS";
const GRADE_LABEL: Readonly<Record<Grade, string>> = CLASS_LABEL_FR;
/**
 * The V1 profile still needs its legacy V1 level (V1 knows PS and GS only). For a V2 family it is a technical
 * placeholder that is never shown: the V2 class is the child's class everywhere (docs/v2-phase07b/README.md, TD-1).
 */
const LEGACY_V1_LEVEL: Record<Grade, Level> = { PS: "PS", MS: "PS", GS: "GS" };

export function AddChildForm({ householdId, existingNames, v2Offer = null }: { householdId: string; existingNames: string[]; v2Offer?: PilotEnrollmentOfferWire | null }) {
  const v2 = v2Offer !== null;
  const grades: readonly Grade[] = v2 ? (["PS", "MS", "GS"] as const).filter((g) => v2Offer.gradeCodes.includes(g)) : (["PS", "GS"] as const);
  const [name, setName] = useState("");
  const [level, setLevel] = useState<Grade | null>(null);
  const [classIssue, setClassIssue] = useState(false);
  const [start, setStart] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: string; name: string; level: Grade } | null>(null);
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
    setClassIssue(false);
    setKey(crypto.randomUUID());
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setAttempt((a) => a + 1);
    const errs: FormError[] = [];
    const issue = childNameIssue(normalized);
    if (issue) errs.push({ field: "add-name", message: NAME_MESSAGES[issue] });
    if (!level) errs.push({ field: "add-level-ps", message: v2 ? `Choisissez la classe : ${classListFr(grades, "ou")}.` : `Choisissez ${classListFr(["PS", "GS"], "ou")}.` });
    const s = startDateIssue(start);
    if (s) errs.push({ field: "add-start", message: s });
    setErrors(errs);
    if (errs.length > 0 || !level) return;
    setBusy(true);
    const r = await postJson(
      `/api/v1/households/${householdId}/children`,
      { preferredName: normalized, level: LEGACY_V1_LEVEL[level], academicYear: YEAR.id, startDate: start || null },
      { "Idempotency-Key": key },
      childCreatedResponse,
    );
    if (r.ok && v2Offer) {
      // The V2 class of the new child (same owner, same household). Refused or lost: the profile exists, and its
      // dashboard asks for the class (« Classe de l'enfant »), so nothing is half-hidden.
      const e = await postJson(`/api/v2/foundation/children/${r.data.child.id}/enrollment`, {
        gradeCode: level,
        academicYear: v2Offer.academicYear,
        calendar: v2Offer.calendar,
        startDate: start || null,
      });
      setClassIssue(!e.ok);
    }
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
          {v2 && classIssue
            ? `Le profil de ${created.name} est créé, mais sa classe n’a pas pu être enregistrée. Ouvrez son écran de jeu pour la choisir.`
            : `${created.name} est inscrit·e en ${v2 ? GRADE_LABEL[created.level] : LEVEL_LABEL[created.level as Level]} pour l’année scolaire ${YEAR.id}.`}{" "}
          Son profil a son propre identifiant : il reste distinct de tout autre profil, même au même prénom ou dans la même classe.
        </p>
        <div className="row">
          {v2 ? (
            <Link className="btn btn-primary" href={familyHref(`/app/pilote/${created.id}`, householdId)}>
              <Icon name="play" />
              {classIssue ? "Choisir la classe" : `Jouer avec ${created.name}`}
            </Link>
          ) : (
            <Link className="btn btn-primary" href={familyHref(`/app/enfants/${created.id}`, householdId)}>
              Voir le profil
            </Link>
          )}
          <button type="button" className="btn btn-secondary" onClick={reset}>
            <Icon name="plus" />
            Ajouter un autre enfant
          </button>
          <Link className="btn btn-quiet" href={familyHref(v2 ? "/app/enfants" : "/app", householdId)}>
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
        <legend className="legend">{v2 ? "Classe à l’école" : "Niveau"}</legend>
        <div className="choices">
          {grades.map((lv) => (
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
                <span className={`lvl-mark ${lv === "GS" ? "lvl-gs" : lv === "MS" ? "lvl-ms" : "lvl-ps"}`} aria-hidden="true" />
                {v2 ? GRADE_LABEL[lv] : LEVEL_LABEL[lv as Level]}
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
        <Link className="btn btn-quiet" href={familyHref(v2 ? "/app/enfants" : "/app", householdId)}>
          Annuler
        </Link>
      </div>
    </ClientForm>
  );
}
