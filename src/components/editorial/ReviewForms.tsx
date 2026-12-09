"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ClientForm } from "@/components/forms/ClientForm";
import { useAlive } from "@/components/learning/intent";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import {
  findingRecordedShape,
  findingResolvedShape,
  gateDeclaredShape,
  IMPORT_FILE_MAX_BYTES,
  importSizeHint,
  packageCreatedShape,
  parseImportFile,
  revisionImportedShape,
  transitionedShape,
  type ImportParse,
} from "@/shared/contracts/editorial-ui";
import { DECLARED_ATTRIBUTIONS } from "@/shared/contracts/editorial";
import { CLASS_LABEL_FR } from "@/shared/class-labels";
import { isGenuineScope, REHEARSAL_PREFIX, scopeTextIssue, type ExecutionScope } from "@/shared/contracts/provenance";
import {
  ATTRIBUTION_LABEL,
  CATEGORY_LABEL,
  editorialMessage,
  FIELD_CODE_LABEL,
  GATE_LABEL,
  monthFr,
  SELF_ATTESTATION_LIMIT,
  SEVERITY_LABEL,
  STATE_LABEL,
  TRANSITION_LABEL,
} from "@/shared/i18n/editorial-fr";
import { ActionFeedback } from "./ActionFeedback";
import { useEditorialAction } from "./action";
import { SelectField, TextArea } from "./fields";

const FICTIF = "[FICTIF] ";
/** The visible label a declaration of this scope starts with (prefilled, editable, kept verbatim). */
const labelOf = (scope: ExecutionScope) => (scope === "fictional_fixture" ? FICTIF : scope === "canonical_rehearsal" ? REHEARSAL_PREFIX : "");

/**
 * Phase 3E: who the declared work is attributed to. Genuine content (canonical_local, and
 * canonical_production since migration 0023) asks the
 * signed-in person to choose explicitly; fixture and rehearsal content are always recorded by the
 * server as a synthetic simulation, whatever is chosen, so no choice is offered there.
 */
function AttributionChoice({ id, scope, value, onChange, error }: { id: string; scope: ExecutionScope; value: string; onChange: (v: string) => void; error?: string }) {
  if (!isGenuineScope(scope)) {
    return <p className="small muted">Attribution enregistrée par le serveur : {ATTRIBUTION_LABEL.synthetic_simulation.toLowerCase()} (contenu de test ou de répétition).</p>;
  }
  return (
    <SelectField
      id={id}
      label="Attribution du travail"
      hint={SELF_ATTESTATION_LIMIT}
      value={value}
      onChange={onChange}
      placeholder="Choisissez…"
      options={DECLARED_ATTRIBUTIONS.map((v) => ({ value: v, label: ATTRIBUTION_LABEL[v] }))}
      error={error}
    />
  );
}

/** The scope rule of a free text, as a form error (the server re-checks it). */
function scopeError(field: string, scope: ExecutionScope, text: string, labelled: boolean): FormError[] {
  const issue = scopeTextIssue(scope, text, labelled);
  return issue ? [{ field, message: editorialMessage(issue) }] : [];
}

/* --------------------------------------------------------------------- create a month */
/** Pedagogical admin: create the monthly package (PS + GS together); SQL applies the month gating. */
export function CreatePackageForm({ month }: { month: string }) {
  const router = useRouter();
  const a = useEditorialAction(packageCreatedShape, { refreshOnSuccess: false });
  const id = `create-${month}`;
  return (
    <ClientForm
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void a.send("/api/v1/editorial/packages", { month, levels: ["PS", "GS"] }).then((r) => {
          if (r.kind === "ok") router.push(`/pedagogie/paquet/${r.data.packageId}`);
        });
      }}
    >
      <button type="submit" className="btn btn-primary" disabled={a.locked}>
        <Icon name="plus" />
        Créer le paquet de {monthFr(month)} (PS et GS)
      </button>
      <ActionFeedback
        id={`${id}-out`}
        state={a.state}
        frozen={a.frozen}
        onRetry={() => void a.retry().then((r) => r.kind === "ok" && router.push(`/pedagogie/paquet/${r.data.packageId}`))}
        success={(d) => <p>Paquet {d.packageId} créé. Ouverture…</p>}
        pending={<p>Demande gardée : créer le paquet de {monthFr(month)} pour la petite et la grande section.</p>}
      />
    </ClientForm>
  );
}

/* ------------------------------------------------------------------- import a revision */
export function ImportRevisionForm({
  packageId,
  expectedLatestRevisionNo,
  expected,
  availableNow,
  latestState,
  scope,
}: {
  packageId: string;
  expectedLatestRevisionNo: number;
  expected: { PS: number; GS: number };
  /** Lessons of this package a NEW session can start now (effective availability, not pointer history). */
  availableNow: number;
  latestState: string | null;
  /** Phase 3E: the execution scope of this database (decides the provenance rule shown). */
  scope: ExecutionScope;
}) {
  const router = useRouter();
  const a = useEditorialAction(revisionImportedShape, { refreshOnSuccess: false });
  // The file shown, its parse and its read state always belong to the SAME selection (Root
  // finding D3-IMPORT-FILE-READ-RACE): each selection gets a new generation; a read that
  // completes for an older selection, after unmount, or once an import was sent is ignored.
  const [chosen, setChosen] = useState<{ name: string; parsed: ImportParse | null; reading: boolean; readFailed: boolean } | null>(null);
  const generation = useRef(0);
  const alive = useAlive();
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const locked = a.locked;
  const next = expectedLatestRevisionNo + 1;
  const parsed = chosen?.parsed ?? null;

  async function onFile(f: File | undefined) {
    // No new selection while an import request is in flight or its outcome is unknown (the input is
    // disabled then too): the frozen request and its preview never change.
    if (locked) return;
    const gen = ++generation.current;
    setErrors([]);
    a.reset();
    if (!f) {
      setChosen(null);
      return;
    }
    // The byte bound is checked BEFORE reading.
    if (f.size > IMPORT_FILE_MAX_BYTES) {
      setChosen({ name: f.name, parsed: { ok: false, reason: "too_large", issues: [] }, reading: false, readFailed: false });
      return;
    }
    setChosen({ name: f.name, parsed: null, reading: true, readFailed: false });
    let text: string;
    try {
      text = await f.text();
    } catch {
      if (alive.current && gen === generation.current) setChosen({ name: f.name, parsed: null, reading: false, readFailed: true });
      return;
    }
    if (!alive.current || gen !== generation.current) return; // a newer selection (or the page) took over
    setChosen({ name: f.name, parsed: parseImportFile(text), reading: false, readFailed: false });
  }

  function submit() {
    setAttempt((n) => n + 1);
    if (!parsed || !parsed.ok || chosen?.reading) {
      setErrors([{ field: "import-file", message: "Choisissez un fichier JSON de paquet valable." }]);
      return;
    }
    setErrors([]);
    void a.send(`/api/v1/editorial/packages/${packageId}/revisions`, { expectedLatestRevisionNo, ...parsed.file }).then((r) => {
      if (r.kind === "ok" && alive.current) router.push(`/pedagogie/revision/${r.data.packageRevisionId}`);
    });
  }

  return (
    <ClientForm
      className="stack"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <ErrorSummary id="import-sum" errors={errors} attempt={attempt} />
      <div className="notice notice-ochre" role="note">
        <Icon name="alert" />
        <div className="notice-body">
          <p>
            <strong>Avant d’importer :</strong> la nouvelle révision n°{next} remplace la précédente pour tout le circuit.
          </p>
          <ul className="list-dots small">
            <li>
              {availableNow > 0
                ? `${availableNow} leçon(s) de ce mois sont disponibles maintenant pour de nouvelles séances : dès l’import, AUCUNE NOUVELLE séance ne pourra démarrer sur ces leçons (les familles verront « en préparation ») jusqu’à la décision sur la nouvelle révision.`
                : "Dès l’import, seules les leçons de la nouvelle révision pourront être acceptées puis publiées ; aucune nouvelle séance ne démarre sur une révision remplacée."}
            </li>
            <li>Les séances déjà commencées par les familles gardent leur leçon d’origine : leur historique figé ne change pas.</li>
            <li>Une décision antérieure ne s’applique pas à la nouvelle révision. Les remarques encore ouvertes restent ouvertes jusqu’à leur traitement explicite.</li>
          </ul>
        </div>
      </div>
      <div className="field">
        <label htmlFor="import-file">Fichier JSON du paquet (leçons et illustrations)</label>
        <span className="hint" id="import-file-hint">
          Fichier JSON contenant la liste des leçons et la liste des illustrations du mois (64 leçons et 8 illustrations au plus), {importSizeHint(IMPORT_FILE_MAX_BYTES)}.{" "}
          {scope === "fictional_fixture"
            ? "Contenu FICTIF uniquement dans cet environnement."
            : scope === "canonical_rehearsal"
              ? "Répétition synthétique : titres et illustrations portent la mention « [ESSAI SYNTHÉTIQUE] », jamais « [FICTIF] »."
              : "Contenu réel : aucune mention « [FICTIF] » ou « [ESSAI SYNTHÉTIQUE] »."}{" "}
          Rien n’est envoyé avant « Importer ».
        </span>
        <input
          id="import-file"
          className="input"
          type="file"
          accept="application/json,.json"
          disabled={locked}
          aria-describedby="import-file-hint"
          aria-invalid={fieldError(errors, "import-file") ? true : undefined}
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
      </div>
      {chosen?.reading ? (
        <p className="small muted" role="status">
          Lecture du fichier « {chosen.name} »…
        </p>
      ) : null}
      {chosen?.readFailed ? (
        <div className="notice notice-danger" role="alert">
          <Icon name="alert" />
          <div className="notice-body">
            <p>Le fichier « {chosen.name} » n’a pas pu être lu par le navigateur. Rien n’a été envoyé : choisissez de nouveau le fichier.</p>
          </div>
        </div>
      ) : null}
      {parsed && !parsed.ok ? (
        <div className="notice notice-danger" role="alert">
          <Icon name="alert" />
          <div className="notice-body">
            <p>
              {parsed.reason === "too_large"
                ? "Ce fichier dépasse la taille autorisée. Rien n’a été envoyé."
                : parsed.reason === "not_json"
                  ? "Ce fichier n’est pas un JSON lisible. Rien n’a été envoyé."
                  : `Ce fichier ne respecte pas le contrat d’import (${parsed.issues.length} problème(s) affiché(s), 20 au plus). Rien n’a été envoyé.`}
            </p>
            {parsed.issues.length > 0 ? (
              <ul className="list-dots small">
                {parsed.issues.map((i, n) => (
                  <li key={`${i.path}:${n}`}>
                    <code className="hash">{i.path || "(racine)"}</code> : {FIELD_CODE_LABEL[i.code] ?? i.code}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
      {parsed && parsed.ok ? (
        <section className="card card-flat stack" aria-labelledby="import-preview-h">
          <h3 id="import-preview-h">Contenu du fichier « {chosen?.name} »</h3>
          <dl className="kv-table">
            <dt>{CLASS_LABEL_FR.PS}</dt>
            <dd>
              {parsed.summary.PS} leçon(s) sur {expected.PS} créneau(x) éligibles {parsed.summary.PS === expected.PS ? "" : "— incomplet : le contrôle technique échouera"}
            </dd>
            <dt>{CLASS_LABEL_FR.GS}</dt>
            <dd>
              {parsed.summary.GS} leçon(s) sur {expected.GS} créneau(x) éligibles {parsed.summary.GS === expected.GS ? "" : "— incomplet : le contrôle technique échouera"}
            </dd>
            <dt>Illustrations</dt>
            <dd>
              {parsed.summary.assets} fichier(s), environ {Math.ceil(parsed.summary.assetBytes / 1024)} Kio ; {parsed.summary.illustrated} leçon(s) illustrée(s)
            </dd>
          </dl>
          <p className="small muted">Le serveur revérifie tout : contrat, créneaux réels du calendrier, compétences prévues, décodage complet de chaque image.</p>
        </section>
      ) : null}
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={locked || !!chosen?.reading || !parsed?.ok}>
          Importer comme révision n°{next}
        </button>
        {latestState ? <span className="small muted">Révision actuelle : {STATE_LABEL[latestState as keyof typeof STATE_LABEL] ?? latestState}</span> : null}
      </div>
      <ActionFeedback
        id="import-out"
        state={a.state}
        frozen={a.frozen}
        onRetry={() => void a.retry().then((r) => r.kind === "ok" && router.push(`/pedagogie/revision/${r.data.packageRevisionId}`))}
        success={(d) => (
          <p>
            Révision n°{d.revisionNo} importée ({d.lessonCount} leçons, {d.assetCount} illustration(s)) ; contrôle technique {d.technicalGate ? "réussi" : "échoué"}. Ouverture…
          </p>
        )}
        pending={
          <p>
            Demande gardée : importer le fichier « {chosen?.name} » comme révision n°{next} du paquet {packageId}.
          </p>
        }
      />
    </ClientForm>
  );
}

/* ----------------------------------------------------------------------- transitions */
export type TransitionAction = keyof typeof TRANSITION_LABEL;

export function TransitionForm({ revisionId, manifestSha256, actions }: { revisionId: string; manifestSha256: string; actions: TransitionAction[] }) {
  const a = useEditorialAction(transitionedShape);
  const [note, setNote] = useState("");
  const [chosen, setChosen] = useState<TransitionAction | null>(null);
  const locked = a.locked;
  if (actions.length === 0) return null;
  return (
    <ClientForm
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const action = e.nativeEvent.submitter?.getAttribute("value") as TransitionAction | null;
        if (!action) return;
        setChosen(action);
        void a.send(`/api/v1/editorial/revisions/${revisionId}/transitions`, { manifestSha256, action, note: note.trim() === "" ? null : note });
      }}
    >
      <TextArea id={`tr-note-${revisionId}`} label="Note jointe (facultative)" hint="Elle est enregistrée telle quelle dans l’historique du circuit." value={note} onChange={setNote} disabled={locked} rows={2} maxLength={1000} />
      <div className="row">
        {actions.map((x) => (
          <button key={x} type="submit" name="action" value={x} className={x === "request_changes" ? "btn btn-secondary" : "btn btn-primary"} disabled={locked}>
            {TRANSITION_LABEL[x]}
          </button>
        ))}
      </div>
      <ActionFeedback
        id={`tr-out-${revisionId}`}
        state={a.state}
        frozen={a.frozen}
        onRetry={() => void a.retry()}
        success={(d) => <p>Étape enregistrée : {STATE_LABEL[d.state]}.</p>}
        pending={chosen ? <p>Demande gardée : « {TRANSITION_LABEL[chosen]} » sur cette révision.</p> : null}
      />
    </ClientForm>
  );
}

/* --------------------------------------------------------------------------- findings */
export function FindingForm({
  revisionId,
  manifestSha256,
  lessons,
  scope,
  initialLesson,
}: {
  revisionId: string;
  manifestSha256: string;
  lessons: { level: "PS" | "GS"; date: string; label: string; activities: number }[];
  scope: ExecutionScope;
  /** Admin UX: the lesson the page is about (`LEVEL:DATE`), safe derived context only; never a severity, text or attribution. */
  initialLesson?: string;
}) {
  const a = useEditorialAction(findingRecordedShape);
  const [severity, setSeverity] = useState("");
  const [category, setCategory] = useState("");
  const [lesson, setLesson] = useState(initialLesson && lessons.some((l) => `${l.level}:${l.date}` === initialLesson) ? initialLesson : "");
  const [activity, setActivity] = useState("");
  const [body, setBody] = useState("");
  const [attribution, setAttribution] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const locked = a.locked;
  const chosen = lessons.find((l) => `${l.level}:${l.date}` === lesson);
  const p = `fd-${revisionId}`;
  function submit() {
    setAttempt((n) => n + 1);
    const errs: FormError[] = [];
    if (!severity) errs.push({ field: `${p}-sev`, message: "Choisissez la gravité." });
    if (!category) errs.push({ field: `${p}-cat`, message: "Choisissez le type de remarque." });
    if (body.trim() === "") errs.push({ field: `${p}-body`, message: "Décrivez la remarque." });
    else errs.push(...scopeError(`${p}-body`, scope, body, false));
    if (isGenuineScope(scope) && !attribution) errs.push({ field: `${p}-attr`, message: editorialMessage("attribution_required") });
    setErrors(errs);
    if (errs.length > 0) return;
    void a
      .send(`/api/v1/editorial/revisions/${revisionId}/findings`, {
        manifestSha256,
        severity,
        category,
        level: chosen?.level ?? null,
        date: chosen?.date ?? null,
        activityIndex: chosen && activity ? Number(activity) : null,
        body,
        ...(isGenuineScope(scope) ? { attribution } : {}),
      })
      .then((r) => {
        if (r.kind === "ok") {
          setBody("");
          setActivity("");
        }
      });
  }
  return (
    <ClientForm
      className="stack"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <ErrorSummary id={`${p}-sum`} errors={errors} attempt={attempt} />
      <fieldset className="stack plain-fieldset" disabled={locked}>
        <div className="grid-2">
          <SelectField
            id={`${p}-sev`}
            label="Gravité"
            value={severity}
            onChange={setSeverity}
            placeholder="Choisissez…"
            options={Object.entries(SEVERITY_LABEL).map(([value, label]) => ({ value, label }))}
            error={fieldError(errors, `${p}-sev`)}
            hint="Une remarque bloquante empêche « prêt pour la décision » et l’acceptation tant qu’elle n’est pas traitée."
          />
          <SelectField
            id={`${p}-cat`}
            label="Type"
            value={category}
            onChange={setCategory}
            placeholder="Choisissez…"
            options={Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label }))}
            error={fieldError(errors, `${p}-cat`)}
          />
          <SelectField
            id={`${p}-lesson`}
            label="Leçon concernée (facultatif)"
            value={lesson}
            onChange={(v) => {
              setLesson(v);
              setActivity("");
            }}
            placeholder="Tout le paquet"
            options={lessons.map((l) => ({ value: `${l.level}:${l.date}`, label: l.label }))}
          />
          <SelectField
            id={`${p}-act`}
            label="Activité (facultatif)"
            value={activity}
            onChange={setActivity}
            placeholder={chosen ? "Toute la leçon" : "Choisissez d’abord une leçon"}
            options={chosen ? Array.from({ length: chosen.activities }, (_, i) => ({ value: String(i + 1), label: `Activité ${i + 1}` })) : []}
            disabled={!chosen}
          />
        </div>
        <TextArea id={`${p}-body`} label="Remarque" hint="Enregistrée telle quelle, attribuée à votre rôle, liée à cette révision exacte." value={body} onChange={setBody} error={fieldError(errors, `${p}-body`)} maxLength={2000} />
        <AttributionChoice id={`${p}-attr`} scope={scope} value={attribution} onChange={setAttribution} error={fieldError(errors, `${p}-attr`)} />
      </fieldset>
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={locked}>
          Enregistrer la remarque
        </button>
      </div>
      <ActionFeedback
        id={`${p}-out`}
        state={a.state}
        frozen={a.frozen}
        onRetry={() => void a.retry()}
        success={() => <p>Remarque enregistrée sur cette révision.</p>}
        pending={<p>Demande gardée : enregistrer la remarque saisie (le formulaire est verrouillé tant que le résultat n’est pas connu).</p>}
      />
    </ClientForm>
  );
}

export function ResolveFindingForm({ findingId, superseded, laterRevisions }: { findingId: string; superseded: boolean; laterRevisions: { id: string; no: number }[] }) {
  const a = useEditorialAction(findingResolvedShape);
  const [resolution, setResolution] = useState("");
  const [note, setNote] = useState("");
  const [rev, setRev] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const locked = a.locked;
  const p = `rs-${findingId}`;
  const needRev = superseded && resolution === "resolved";
  function submit() {
    setAttempt((n) => n + 1);
    const errs: FormError[] = [];
    if (!resolution) errs.push({ field: `${p}-res`, message: "Choisissez le traitement." });
    if (note.trim() === "") errs.push({ field: `${p}-note`, message: "Expliquez le traitement." });
    if (needRev && !rev) errs.push({ field: `${p}-rev`, message: "Indiquez la révision qui apporte la correction." });
    setErrors(errs);
    if (errs.length > 0) return;
    void a.send(`/api/v1/editorial/findings/${findingId}/resolution`, { resolution, note, resolvedInPackageRevisionId: rev || null });
  }
  return (
    <details className="disclosure">
      <summary>
        Traiter cette remarque
        <Icon name="down" />
      </summary>
      <ClientForm
        className="stack disclosure-body"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <ErrorSummary id={`${p}-sum`} errors={errors} attempt={attempt} />
        <fieldset className="stack plain-fieldset" disabled={locked}>
          <SelectField
            id={`${p}-res`}
            label="Traitement"
            value={resolution}
            onChange={setResolution}
            placeholder="Choisissez…"
            options={[
              { value: "resolved", label: "Corrigée" },
              { value: "wont_fix", label: "Sans suite (justifiée)" },
            ]}
            error={fieldError(errors, `${p}-res`)}
          />
          {laterRevisions.length > 0 ? (
            <SelectField
              id={`${p}-rev`}
              label={needRev ? "Révision qui apporte la correction" : "Révision qui apporte la correction (facultatif)"}
              hint={superseded ? "Cette remarque date d’une révision remplacée : une correction se rattache à une révision plus récente." : undefined}
              value={rev}
              onChange={setRev}
              placeholder="Aucune"
              options={laterRevisions.map((r) => ({ value: r.id, label: `Révision n°${r.no}` }))}
              error={fieldError(errors, `${p}-rev`)}
            />
          ) : null}
          <TextArea id={`${p}-note`} label="Explication" value={note} onChange={setNote} error={fieldError(errors, `${p}-note`)} rows={2} maxLength={1000} />
        </fieldset>
        <div className="row">
          <button type="submit" className="btn btn-secondary" disabled={locked}>
            Enregistrer le traitement
          </button>
        </div>
        <ActionFeedback
          id={`${p}-out`}
          state={a.state}
          frozen={a.frozen}
          onRetry={() => void a.retry()}
          success={() => <p>Traitement enregistré.</p>}
          pending={<p>Demande gardée : enregistrer ce traitement de la remarque.</p>}
        />
      </ClientForm>
    </details>
  );
}

/* ------------------------------------------------------------------- gate declaration */
/**
 * A gate declaration. Fixture content (Phase 3D, unchanged): it cites external evidence by its
 * SHA-256 and a reference. Canonical-shaped content (rehearsal and genuine, Native05b): nobody types
 * a hash; the declarer describes the work actually done and may name an external reference (shown as
 * unverified), and the server stores and hashes the review document itself.
 */
export function GateForm({ revisionId, manifestSha256, scope }: { revisionId: string; manifestSha256: string; scope: ExecutionScope }) {
  const a = useEditorialAction(gateDeclaredShape);
  const fixture = scope === "fictional_fixture";
  const label = labelOf(scope);
  const [gate, setGate] = useState("");
  const [outcome, setOutcome] = useState("");
  const [evidenceSha, setEvidenceSha] = useState("");
  const [reference, setReference] = useState("");
  const [work, setWork] = useState("");
  const [declaration, setDeclaration] = useState(label);
  const [attribution, setAttribution] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const locked = a.locked;
  const p = `gt-${revisionId}`;
  function submit() {
    setAttempt((n) => n + 1);
    const errs: FormError[] = [];
    if (!gate) errs.push({ field: `${p}-gate`, message: "Choisissez le contrôle." });
    if (!outcome) errs.push({ field: `${p}-out`, message: "Choisissez le résultat." });
    if (fixture) {
      if (!/^[0-9a-f]{64}$/.test(evidenceSha)) errs.push({ field: `${p}-sha`, message: "Saisissez l’empreinte SHA-256 de la preuve (64 caractères 0-9, a-f)." });
      if (reference.trim() === "") errs.push({ field: `${p}-ref`, message: "Indiquez la référence de la preuve." });
      else errs.push(...scopeError(`${p}-ref`, scope, reference, false));
    } else {
      if (work.trim() === "") errs.push({ field: `${p}-work`, message: "Décrivez le travail de contrôle effectué." });
      else errs.push(...scopeError(`${p}-work`, scope, work, false));
      if (reference.trim() !== "") errs.push(...scopeError(`${p}-ref`, scope, reference, false));
    }
    if (declaration.trim() === "") errs.push({ field: `${p}-decl`, message: "Rédigez la déclaration." });
    else if (fixture && !declaration.startsWith(FICTIF)) errs.push({ field: `${p}-decl`, message: "Contenu fictif : la déclaration commence par « [FICTIF] » suivi d’une espace." });
    else errs.push(...scopeError(`${p}-decl`, scope, declaration, true));
    if (isGenuineScope(scope) && !attribution) errs.push({ field: `${p}-attr`, message: editorialMessage("attribution_required") });
    setErrors(errs);
    if (errs.length > 0) return;
    void a.send(
      `/api/v1/editorial/revisions/${revisionId}/gates`,
      fixture
        ? { manifestSha256, gate, outcome, evidenceSha256: evidenceSha, evidenceReference: reference, declaration }
        : {
            manifestSha256,
            gate,
            outcome,
            declaration,
            work,
            externalReference: reference.trim() === "" ? null : reference,
            ...(isGenuineScope(scope) ? { attribution } : {}),
          },
    );
  }
  return (
    <ClientForm
      className="stack"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <ErrorSummary id={`${p}-sum`} errors={errors} attempt={attempt} />
      <p className="small muted">
        {fixture
          ? "Une déclaration est enregistrée au nom de votre compte et de votre rôle, appuyée sur une preuve externe citée (son empreinte et sa référence ; ses octets ne sont pas vérifiés par le serveur), avec l’attribution de ce travail."
          : "Une déclaration est enregistrée au nom de votre compte et de votre rôle, avec l’attribution de ce travail. Le serveur conserve un compte rendu immuable (votre description du travail, la révision exacte et les remarques du moment) et calcule lui-même son empreinte : vous n’avez aucune empreinte à saisir."}{" "}
        Ce n’est jamais une preuve logicielle de la qualité pédagogique, ni une validation par une autre personne.
      </p>
      <fieldset className="stack plain-fieldset" disabled={locked}>
        <div className="grid-2">
          <SelectField
            id={`${p}-gate`}
            label="Contrôle"
            value={gate}
            onChange={setGate}
            placeholder="Choisissez…"
            options={(["pedagogical", "linguistic", "media"] as const).map((g) => ({ value: g, label: GATE_LABEL[g] }))}
            error={fieldError(errors, `${p}-gate`)}
          />
          <SelectField
            id={`${p}-out`}
            label="Résultat"
            value={outcome}
            onChange={setOutcome}
            placeholder="Choisissez…"
            options={[
              { value: "pass", label: "Réussi" },
              { value: "fail", label: "Échoué" },
            ]}
            error={fieldError(errors, `${p}-out`)}
          />
        </div>
        {fixture ? (
          <>
            <TextField
              id={`${p}-sha`}
              label="Empreinte SHA-256 de la preuve"
              value={evidenceSha}
              onChange={(e) => setEvidenceSha(e.target.value.trim().toLowerCase())}
              spellCheck={false}
              autoComplete="off"
              maxLength={64}
              error={fieldError(errors, `${p}-sha`)}
            />
            <TextField id={`${p}-ref`} label="Référence de la preuve" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={300} error={fieldError(errors, `${p}-ref`)} />
          </>
        ) : (
          <>
            <TextArea
              id={`${p}-work`}
              label="Travail de contrôle effectué"
              hint="Ce qui a été relu ou vérifié, et comment (par exemple : les 44 guides, la langue des consignes, les illustrations). Enregistré tel quel dans le compte rendu."
              value={work}
              onChange={setWork}
              error={fieldError(errors, `${p}-work`)}
              rows={4}
              maxLength={4000}
            />
            <TextField
              id={`${p}-ref`}
              label="Référence externe (facultative, non vérifiée)"
              hint="Par exemple le nom d’un rapport de supervision. Le serveur ne vérifie pas ce document : il conserve seulement ce que vous indiquez."
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              maxLength={300}
              error={fieldError(errors, `${p}-ref`)}
            />
          </>
        )}
        <TextArea
          id={`${p}-decl`}
          label="Déclaration"
          hint={
            fixture
              ? "Ce mois est un contenu de test fictif : la déclaration commence par la mention visible « [FICTIF] » suivie d’une espace, déjà écrite ici. Gardez-la au début ; votre texte est enregistré tel quel."
              : scope === "canonical_rehearsal"
                ? "Ce mois est une répétition synthétique : la déclaration commence par la mention visible « [ESSAI SYNTHÉTIQUE] » suivie d’une espace, déjà écrite ici. Gardez-la au début ; votre texte est enregistré tel quel."
                : "Votre texte est enregistré tel quel. Un contenu réel ne contient ni « [FICTIF] » ni « [ESSAI SYNTHÉTIQUE] »."
          }
          value={declaration}
          onChange={setDeclaration}
          error={fieldError(errors, `${p}-decl`)}
          rows={3}
          maxLength={1000}
        />
        <AttributionChoice id={`${p}-attr`} scope={scope} value={attribution} onChange={setAttribution} error={fieldError(errors, `${p}-attr`)} />
      </fieldset>
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={locked}>
          Enregistrer la déclaration
        </button>
      </div>
      <ActionFeedback
        id={`${p}-res`}
        state={a.state}
        frozen={a.frozen}
        onRetry={() => void a.retry()}
        success={(d) => (
          <p>
            Déclaration enregistrée : contrôle {GATE_LABEL[d.gate].toLowerCase()} {d.outcome === "pass" ? "réussi" : "échoué"}.
          </p>
        )}
        pending={<p>Demande gardée : enregistrer cette déclaration de contrôle.</p>}
      />
    </ClientForm>
  );
}
