"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useRef, useState, type FormEvent } from "react";
import { sendJson, type ApiResult } from "@/components/forms/api";
import { ClientForm } from "@/components/forms/ClientForm";
import { useFocusOnReveal } from "@/components/forms/useFocusOnReveal";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { CHILD_NAME_MAX, childNameIssue, CURRENT_ACADEMIC_YEAR, ENGLISH_STEP_LABEL, ENGLISH_STEPS, LEVEL_LABEL, normalizeChildName, type EnglishStep, type Level } from "@/shared/contracts/children";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";
import { NAME_MESSAGES, START_MESSAGE, startDateIssue } from "./AddChildForm";

const YEAR = CURRENT_ACADEMIC_YEAR;

export type ManagedChild = {
  id: string;
  name: string;
  version: number;
  englishSupportStep: EnglishStep | null;
  archivedLabel: string | null;
  active: { level: Level; startDate: string | null; line: string; openedLabel: string } | null;
  previous: { id: string; line: string; closedLabel: string }[];
};

type Outcome = { kind: "saved"; text: string } | { kind: "conflict" } | null;

function errorMessage(r: Extract<ApiResult<unknown>, { ok: false }>): string {
  if (r.network) return NETWORK_ERROR;
  return messageFor(r.problem?.code);
}

/**
 * Owner-only profile management (the server decides again on every request: a read-only
 * caregiver gets 403, an unreadable child 404). Every change sends the version the page
 * was built from; a 409 version_conflict says the profile changed meanwhile and nothing
 * was overwritten. After a success the server-rendered page is refreshed.
 */
/** TEKA-V2-P07B: a V2 family manages the V2 class (in the garden's parent zone), never the V1 level. */
/** changeHref null: the class is managed by V2 but V2 is not available here (V1 fallback): shown, not changeable. */
export type V2ClassInfo = { label: string | null; changeHref: string | null };

export function ManageChild({ child, v2Class = null }: { child: ManagedChild; v2Class?: V2ClassInfo | null }) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [tick, setTick] = useState(0);
  const statusRef = useFocusOnReveal<HTMLDivElement>(outcome !== null && tick > 0);

  function done(r: ApiResult<unknown>, text: string, setErr: (m: string) => void): boolean {
    if (r.ok) {
      setOutcome({ kind: "saved", text });
      setTick((t) => t + 1);
      router.refresh();
      return true;
    }
    if (r.status === 401) {
      window.location.assign("/connexion?etat=session-expiree");
      return false;
    }
    if (r.problem?.code === "version_conflict") {
      setOutcome({ kind: "conflict" });
      setTick((t) => t + 1);
      return false;
    }
    setErr(errorMessage(r));
    return false;
  }

  const status =
    outcome?.kind === "saved" ? (
      <div ref={statusRef} tabIndex={-1}>
        <Notice tone="sage" icon="checkCircle" role="status">
          <p>{outcome.text}</p>
        </Notice>
      </div>
    ) : outcome?.kind === "conflict" ? (
      <div ref={statusRef} tabIndex={-1}>
        <Notice tone="ochre" icon="alert" role="alert">
          <p>
            <strong>Ce profil a été modifié par un autre adulte ou dans un autre onglet.</strong> Rien n’a été écrasé. Rechargez la page pour
            partir de la version actuelle.
          </p>
          <div className="row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>
              Recharger la page
            </button>
          </div>
        </Notice>
      </div>
    ) : null;

  if (child.archivedLabel) {
    return (
      <div className="stack-lg manage-col">
        {status}
        <RestoreBanner child={child} onDone={done} />
        <DeletionDeferred />
      </div>
    );
  }

  return (
    <div className="stack-lg manage-col">
      {status}
      <EditForm child={child} onDone={done} />
      {v2Class ? <V2ClassSection info={v2Class} /> : <EnrollmentSection child={child} onDone={done} />}
      <ArchiveSection child={child} onDone={done} />
      <DeletionDeferred />
    </div>
  );
}

function V2ClassSection({ info }: { info: V2ClassInfo }) {
  return (
    <section className="card stack" aria-labelledby="cls-h">
      <h2 id="cls-h">Classe</h2>
      <p>{info.label ? `Classe actuelle : ${info.label}, année 2026-2027.` : "La classe n’est pas encore choisie."}</p>
      <p className="muted">Les jeux déjà faits restent enregistrés : après un changement, la Progression montre la nouvelle classe et, à part, l’historique des classes précédentes.</p>
      {info.changeHref ? (
        <div className="row">
          <Link className="btn btn-secondary" href={info.changeHref}>
            {info.label ? "Changer de classe" : "Choisir la classe"}
          </Link>
        </div>
      ) : (
        <p className="muted">La classe est gérée par la nouvelle version de Teka ; elle ne se change pas ici.</p>
      )}
    </section>
  );
}

type DoneFn = (r: ApiResult<unknown>, text: string, setErr: (m: string) => void) => boolean;

function EditForm({ child, onDone }: { child: ManagedChild; onDone: DoneFn }) {
  const [name, setName] = useState(child.name);
  const [step, setStep] = useState<EnglishStep | "">(child.englishSupportStep ?? "");
  const [start, setStart] = useState(child.active?.startDate ?? "");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setAttempt((a) => a + 1);
    const normalized = normalizeChildName(name);
    const errs: FormError[] = [];
    const issue = childNameIssue(normalized);
    if (issue) errs.push({ field: "edit-name", message: NAME_MESSAGES[issue] });
    const s = startDateIssue(start);
    if (s) errs.push({ field: "edit-start", message: s });
    setErrors(errs);
    if (errs.length > 0) return;
    setBusy(true);
    const body: Record<string, unknown> = { preferredName: normalized, englishSupportStep: step || null, expectedVersion: child.version };
    if (child.active) body.startDate = start || null;
    const r = await sendJson("PATCH", `/api/v1/children/${child.id}`, body);
    setBusy(false);
    onDone(r, "Modifications enregistrées.", (m) =>
      setErrors([
        {
          field: r.ok ? "edit-name" : r.problem?.code === "date_outside_year" ? "edit-start" : "edit-name",
          message: !r.ok && r.problem?.code === "invalid_name" ? NAME_MESSAGES.invalid_name : !r.ok && r.problem?.code === "date_outside_year" ? START_MESSAGE : m,
        },
      ]),
    );
  }

  return (
    <ClientForm className="card stack" noValidate onSubmit={(e) => void onSubmit(e)} aria-labelledby="edit-h">
      <ErrorSummary id="edit-sum" errors={errors} attempt={attempt} />
      <h2 id="edit-h">Informations du profil</h2>
      <TextField
        id="edit-name"
        label="Prénom d’usage ou surnom"
        hint="Visible seulement par les adultes autorisés de votre foyer. Pas de nom de famille."
        maxLength={CHILD_NAME_MAX * 2}
        autoComplete="off"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={fieldError(errors, "edit-name")}
        disabled={busy}
      />
      <div className="field">
        <label htmlFor="edit-step">Aide en anglais en ce moment (facultatif)</label>
        <span className="hint" id="edit-step-hint">
          Choisie d’après ce que vous observez, jamais d’après le calendrier.
        </span>
        <select className="select" id="edit-step" aria-describedby="edit-step-hint" value={step} disabled={busy} onChange={(e) => setStep(e.target.value as EnglishStep | "")}>
          <option value="">Pas encore définie</option>
          {ENGLISH_STEPS.map((s) => (
            <option key={s} value={s}>
              {ENGLISH_STEP_LABEL[s]}
            </option>
          ))}
        </select>
      </div>
      {child.active ? (
        <TextField
          id="edit-start"
          type="date"
          label="Date de début avec Teka (facultatif)"
          hint="Modifier la date de début ne déplace et n’efface rien. Les dates antérieures ne sont jamais des retards."
          min={YEAR.start}
          max={YEAR.end}
          value={start}
          onChange={(e) => setStart(e.target.value)}
          error={fieldError(errors, "edit-start")}
          disabled={busy}
        />
      ) : null}
      <div className="row">
        <Button type="submit" loading={busy} loadingLabel="Enregistrement…">
          Enregistrer
        </Button>
      </div>
    </ClientForm>
  );
}

function EnrollmentSection({ child, onDone }: { child: ManagedChild; onDone: DoneFn }) {
  const other: Level = child.active?.level === "GS" ? "PS" : "GS";
  const [level, setLevel] = useState<Level>(other);
  const [start, setStart] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setAttempt((a) => a + 1);
    const s = startDateIssue(start);
    if (s) {
      setErrors([{ field: "enr-start", message: s }]);
      return;
    }
    if (child.active?.level === level) {
      setErrors([{ field: `enr-level-${level.toLowerCase()}`, message: messageFor("same_level") }]);
      return;
    }
    setErrors([]);
    setBusy(true);
    const r = await sendJson("POST", `/api/v1/children/${child.id}/enrollments`, {
      level,
      academicYear: YEAR.id,
      startDate: start || null,
      expectedVersion: child.version,
    });
    setBusy(false);
    if (onDone(r, `Niveau changé : ${LEVEL_LABEL[level]}. L’inscription précédente est conservée dans l’historique.`, (m) => setErrors([{ field: "enr-start", message: m }]))) {
      setStart("");
    }
  }

  return (
    <section className="card stack" aria-labelledby="enr-h">
      <h2 id="enr-h">Niveau et année scolaire</h2>
      <dl className="kv-table">
        <dt>Inscription actuelle</dt>
        <dd>{child.active ? `${child.active.line} (depuis le ${child.active.openedLabel})` : "Aucune"}</dd>
        {child.previous.map((p) => (
          <Fragment key={p.id}>
            <dt>Inscription close</dt>
            <dd>
              {p.line}, close le {p.closedLabel} — historique conservé
            </dd>
          </Fragment>
        ))}
      </dl>
      <p className="muted small">Changer de niveau crée une nouvelle inscription. L’ancienne est close et reste dans l’historique.</p>
      <ClientForm className="stack" noValidate onSubmit={(e) => void onSubmit(e)}>
        <ErrorSummary id="enr-sum" errors={errors} attempt={attempt} />
        <fieldset className="field">
          <legend className="legend">Nouveau niveau</legend>
          <div className="choices">
            {(["PS", "GS"] as const).map((lv) => (
              <label className="choice" key={lv}>
                <input
                  type="radio"
                  id={`enr-level-${lv.toLowerCase()}`}
                  name="enr-level"
                  value={lv}
                  checked={level === lv}
                  onChange={() => setLevel(lv)}
                  disabled={busy || child.active?.level === lv}
                />
                <span>
                  <span className={`lvl-mark ${lv === "GS" ? "lvl-gs" : "lvl-ps"}`} aria-hidden="true" />
                  {LEVEL_LABEL[lv]}
                  {child.active?.level === lv ? <span className="sr-only"> (niveau actuel)</span> : null}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <TextField
          id="enr-start"
          type="date"
          label="Date de début de la nouvelle inscription (facultatif)"
          min={YEAR.start}
          max={YEAR.end}
          value={start}
          onChange={(e) => setStart(e.target.value)}
          error={fieldError(errors, "enr-start")}
          disabled={busy}
        />
        <div className="row">
          <Button type="submit" variant="secondary" loading={busy} loadingLabel="Changement…">
            Changer de niveau
          </Button>
        </div>
      </ClientForm>
    </section>
  );
}

function ArchiveSection({ child, onDone }: { child: ManagedChild; onDone: DoneFn }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function archive() {
    setBusy(true);
    setError(null);
    const r = await sendJson("POST", `/api/v1/children/${child.id}/archive`, { expectedVersion: child.version });
    setBusy(false);
    dialogRef.current?.close();
    onDone(r, `Profil de ${child.name} archivé. Vous pouvez le restaurer à tout moment.`, setError);
  }

  return (
    <section className="card stack" aria-labelledby="arc-h">
      <h2 id="arc-h">Archiver le profil</h2>
      <p className="muted">Pour un enfant qui n’utilise plus Teka pour l’instant. Réversible : rien n’est supprimé, l’historique est conservé en lecture seule.</p>
      {error ? (
        <p className="field-error" role="alert">
          <Icon name="alert" />
          <span>{error}</span>
        </p>
      ) : null}
      <div className="row">
        <button ref={openerRef} type="button" className="btn btn-secondary" onClick={() => dialogRef.current?.showModal()}>
          <Icon name="archive" />
          Archiver
        </button>
      </div>
      <dialog ref={dialogRef} className="dialog" aria-labelledby="arc-dlg-title" onClose={() => openerRef.current?.focus()}>
        <div className="dialog-body">
          <h2 id="arc-dlg-title" tabIndex={-1} autoFocus>
            Archiver le profil de {child.name} ?
          </h2>
          <ul className="list-dots">
            <li>Le profil passe en lecture seule et quitte la liste « Mes enfants ».</li>
            <li>Son historique est conservé.</li>
            <li>Vous pourrez le restaurer à tout moment.</li>
          </ul>
          <div className="dialog-actions">
            <button type="button" className="btn btn-quiet" onClick={() => dialogRef.current?.close()} disabled={busy}>
              Annuler
            </button>
            <Button onClick={() => void archive()} loading={busy} loadingLabel="Archivage…">
              Archiver
            </Button>
          </div>
        </div>
      </dialog>
    </section>
  );
}

function RestoreBanner({ child, onDone }: { child: ManagedChild; onDone: DoneFn }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function restore() {
    setBusy(true);
    setError(null);
    const r = await sendJson("POST", `/api/v1/children/${child.id}/restore`, { expectedVersion: child.version });
    setBusy(false);
    onDone(r, `Profil de ${child.name} restauré.`, setError);
  }
  return (
    <div className="banner" role="status">
      <p>
        <strong>Profil archivé le {child.archivedLabel}.</strong> Il est en lecture seule et n’apparaît plus dans « Mes enfants ». Son historique
        est conservé.
      </p>
      <Button onClick={() => void restore()} loading={busy} loadingLabel="Restauration…">
        Restaurer le profil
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

/** Deletion is a different action from archiving; its privacy policy is not decided yet. */
function DeletionDeferred() {
  return (
    <section className="card stack danger-zone" aria-labelledby="del-h">
      <h2 id="del-h">Supprimer définitivement les données de cet enfant</h2>
      <p>
        La suppression définitive (avec export préalable et délai de 7 jours) dépend d’une politique de conservation des données qui n’est pas
        encore validée. Elle n’est pas disponible dans cette version : rien ne peut être supprimé par erreur. L’archivage, lui, est réversible.
      </p>
    </section>
  );
}
