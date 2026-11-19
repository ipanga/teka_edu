"use client";

import { useState, type ReactNode } from "react";
import { StepUpFields } from "@/components/account/StepUp";
import { ClientForm } from "@/components/forms/ClientForm";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { Icon } from "@/components/ui/Icon";
import { decidedShape, madeVisibleShape, presentedShape, restoredShape, withdrawnShape } from "@/shared/contracts/editorial-ui";
import { REHEARSAL_PREFIX, scopeTextIssue, type ExecutionScope } from "@/shared/contracts/provenance";
import { DECISION_KIND_LABEL, DECISION_LABEL, editorialMessage, VISIBILITY_LABEL } from "@/shared/i18n/editorial-fr";
import { ActionFeedback } from "./ActionFeedback";
import { useEditorialAction } from "./action";
import { lessonRefs, LessonChoices, SelectField, TextArea } from "./fields";
import { useStepUp } from "./stepUp";

const FICTIF = "[FICTIF] ";
type LessonOption = { level: "PS" | "GS"; date: string; label: string };
/** The visible label the owner's words of this scope start with (prefilled, editable, kept verbatim). */
const labelOf = (scope: ExecutionScope) => (scope === "fictional_fixture" ? FICTIF : scope === "canonical_rehearsal" ? REHEARSAL_PREFIX : "");

/**
 * The explanation of the visible test-content marker next to a prefilled, editable owner's text
 * (Root finding D3-FIXTURE-PRODUCT-COPY: plain French, no database mechanics; the frozen SQL rule
 * behind it is documented in docs/phase3d/EDITORIAL_UI.md).
 */
function FixtureWordsHint() {
  return (
    <>
      Écrivez avec vos propres mots ; le texte est enregistré exactement tel quel (espaces et retours à la ligne compris). Ce mois est un contenu de test fictif : le texte
      commence donc par la mention visible « [FICTIF] » suivie d’une espace, déjà écrite ici, que vous pouvez lire et garder. Elle signale seulement un essai ; ce n’est pas une
      formule d’acceptation et rien d’autre n’est ajouté à vos mots.
    </>
  );
}

/**
 * Phase 3E: the rehearsal counterpart. The decision recorded here is a SIMULATED rehearsal
 * authorisation, never the genuine owner's acceptance; the label says so in the stored words.
 */
function RehearsalWordsHint() {
  return (
    <>
      Écrivez avec vos propres mots ; le texte est enregistré exactement tel quel. Ce mois est une répétition synthétique : le texte commence donc par la mention visible
      « [ESSAI SYNTHÉTIQUE] » suivie d’une espace, déjà écrite ici. Elle signale une autorisation SIMULÉE, jamais une acceptation réelle par la personne responsable du contenu.
    </>
  );
}

function wordsHint(scope: ExecutionScope): ReactNode {
  if (scope === "fictional_fixture") return <FixtureWordsHint />;
  if (scope === "canonical_rehearsal") return <RehearsalWordsHint />;
  return "Le texte est enregistré exactement tel quel. Un contenu réel ne contient ni « [FICTIF] » ni « [ESSAI SYNTHÉTIQUE] ».";
}

/**
 * Where an accepted, visible revision is published (data-derived from the presented revision's scope). Every
 * non-production scope keeps the Phase 3E local wording verbatim; only a canonical_production revision (migration
 * 0023, a database sealed for production) says it is published to the families of the production application.
 */
function placeOf(scope: ExecutionScope): { publish: string; families: string; done: string; production: string } {
  if (scope === "canonical_production") {
    return {
      publish: "en production",
      families: "de l’application de production",
      done: "en production",
      production: " Production : seule votre acceptation explicite, confirmée ici, rend ces leçons visibles des familles.",
    };
  }
  return { publish: "localement", families: "de cet environnement local (pas la production)", done: "localement", production: " Exécution en production : NON autorisée par cet enregistrement." };
}

function wordsErrors(field: string, words: string, scope: ExecutionScope): FormError[] {
  if (words.trim() === "") return [{ field, message: "Écrivez votre décision avec vos propres mots." }];
  if (scope === "fictional_fixture" && !words.startsWith(FICTIF)) return [{ field, message: "Contenu fictif : le texte doit commencer par « [FICTIF] » suivi d’une espace." }];
  const issue = scopeTextIssue(scope, words, true);
  if (issue) return [{ field, message: editorialMessage(issue) }];
  return [];
}

/** The failed identity confirmation of the last attempt (shown next to its fields), if any. */
function confirmError(state: { kind: string; message?: string }): string | null {
  return state.kind === "confirm_failed" ? (state.message ?? null) : null;
}

/**
 * The identity confirmation of a sensitive action. It is part of ONE guarded attempt run by
 * useEditorialAction (confirmation, then the editorial request): the whole form is locked from the
 * first click until the attempt resolves, and the fields are cleared as soon as they are read.
 * A frozen request whose outcome is unknown is re-sent exactly, with no new confirmation.
 */
function StepUpBlock({ idPrefix, step, errors, disabled, error }: { idPrefix: string; step: ReturnType<typeof useStepUp>; errors: FormError[]; disabled: boolean; error: string | null }) {
  return (
    <div className="stack ed-stepup">
      <p className="small">
        Action sensible : confirmez votre identité juste avant l’envoi (mot de passe et nouveau code de l’application). Cette confirmation vaut 10 minutes, pour une seule action ; le
        mot de passe et le code sont effacés de la page dès l’envoi.
      </p>
      <StepUpFields idPrefix={idPrefix} method="password_totp" password={step.password} onPassword={step.setPassword} code={step.code} onCode={step.setCode} errors={errors} disabled={disabled} />
      {error ? (
        <p className="field-error" role="alert">
          <Icon name="alert" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------------- presentation */
export function PresentButton({ revisionId, manifestSha256, again }: { revisionId: string; manifestSha256: string; again: boolean }) {
  const a = useEditorialAction(presentedShape);
  return (
    <div className="stack">
      <button
        type="button"
        className="btn btn-primary"
        disabled={a.locked}
        onClick={() => void a.send(`/api/v1/editorial/revisions/${revisionId}/presentations`, { manifestSha256 })}
      >
        {again ? "Ouvrir une nouvelle présentation (dossier à jour)" : "Ouvrir la présentation pour décision"}
      </button>
      <ActionFeedback
        id={`pr-out-${revisionId}`}
        state={a.state}
        frozen={a.frozen}
        onRetry={() => void a.retry()}
        success={() => <p>Présentation ouverte : le dossier exact ci-dessous est celui auquel votre décision sera liée.</p>}
        pending={<p>Demande gardée : ouvrir la présentation de cette révision.</p>}
      />
    </div>
  );
}

/* ----------------------------------------------------------------------------- decision */
export function DecisionForm({
  presentationId,
  manifestSha256,
  revisionNo,
  scope: executionScope,
  lessons,
  staleHint,
}: {
  presentationId: string;
  manifestSha256: string;
  revisionNo: number;
  /** Phase 3E: the execution scope of the presented revision (data-derived). */
  scope: ExecutionScope;
  lessons: LessonOption[];
  staleHint: boolean;
}) {
  const a = useEditorialAction(decidedShape);
  const step = useStepUp("dec-su");
  const [decision, setDecision] = useState("");
  // Admin remediation (owner directive §5.2 step 6): local visibility is a SEPARATE, explicit choice. No default:
  // an acceptance is never published to families because a pre-selected option was left as it was.
  const [visibility, setVisibility] = useState("");
  const [scope, setScope] = useState<Set<string>>(new Set());
  const [words, setWords] = useState(labelOf(executionScope));
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const locked = a.locked;
  const vis = decision === "rejected" ? "hidden" : visibility;
  const where = placeOf(executionScope);

  async function submit() {
    if (locked) return;
    setAttempt((n) => n + 1);
    const errs: FormError[] = [];
    if (!decision) errs.push({ field: "dec-choice", message: "Choisissez explicitement votre décision." });
    if (decision === "accepted_subset" && scope.size === 0) errs.push({ field: "dec-scope", message: "Cochez les leçons acceptées." });
    if (decision && decision !== "rejected" && vis !== "family_app" && vis !== "hidden")
      errs.push({ field: "dec-vis", message: "Choisissez explicitement la visibilité pour les familles." });
    errs.push(...wordsErrors("dec-words", words, executionScope), ...step.errors());
    setErrors(errs);
    if (errs.length > 0) return;
    // The intended request is complete here, before the identity confirmation starts.
    await a.send(
      `/api/v1/editorial/presentations/${presentationId}/decision`,
      { manifestSha256, decision, acceptedScope: decision === "accepted_subset" ? lessonRefs(scope) : null, visibility: vis, ownerWords: words },
      step.confirm,
    );
  }

  return (
    <ClientForm
      className="stack"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <ErrorSummary id="dec-sum" errors={errors} attempt={attempt} />
      {staleHint ? (
        <div className="notice notice-ochre" role="note">
          <Icon name="alert" />
          <div className="notice-body">
            <p>Des éléments ont été enregistrés après cette présentation : le serveur refusera une décision sur un dossier dépassé. Ouvrez d’abord une nouvelle présentation.</p>
          </div>
        </div>
      ) : null}
      <fieldset className="stack plain-fieldset" disabled={locked}>
        <SelectField
          id="dec-choice"
          label="Votre décision"
          hint="Aucune décision n’est déduite de votre texte : c’est ce choix qui compte."
          value={decision}
          onChange={setDecision}
          placeholder="Choisissez…"
          options={(["accepted", "accepted_subset", "rejected"] as const).map((v) => ({ value: v, label: DECISION_LABEL[v] }))}
          error={fieldError(errors, "dec-choice")}
        />
        {decision === "accepted_subset" ? (
          <LessonChoices id="dec-scope" legend="Leçons acceptées" lessons={lessons} chosen={scope} onChange={setScope} disabled={locked} error={fieldError(errors, "dec-scope")} />
        ) : null}
        <SelectField
          id="dec-vis"
          label="Visibilité pour les familles"
          hint={
            decision === "rejected"
              ? "Un refus n’est jamais visible des familles."
              : `Choix séparé de la décision, sans valeur par défaut. « Masquée » : rien n’est montré aux familles ; vous pourrez la rendre visible plus tard (vos propres mots et une nouvelle confirmation d’identité). « Visible » : cette même action confirmée accepte ET publie ${where.publish} les leçons dans l’application des familles.`
          }
          value={vis}
          onChange={setVisibility}
          disabled={decision === "rejected"}
          placeholder={decision === "rejected" ? undefined : "Choisissez…"}
          options={(["hidden", "family_app"] as const).map((v) => ({ value: v, label: VISIBILITY_LABEL[v] }))}
          error={fieldError(errors, "dec-vis")}
        />
        {decision && decision !== "rejected" && vis === "family_app" ? (
          <div className="notice notice-ochre" role="note" id="dec-vis-effect">
            <Icon name="info" />
            <div className="notice-body">
              <p className="small">Visible : à l’enregistrement, les leçons acceptées deviennent disponibles pour les familles {where.families}.</p>
            </div>
          </div>
        ) : null}
        <TextArea id="dec-words" label="Votre décision, avec vos propres mots" hint={wordsHint(executionScope)} value={words} onChange={setWords} error={fieldError(errors, "dec-words")} rows={4} maxLength={2000} />
        <p className="small">
          Cette décision sera liée par le serveur à la révision n°{revisionNo}, à son manifeste exact et à la présentation affichée ci-dessus. Vous n’avez aucune empreinte à
          saisir.{where.production}
          {executionScope === "canonical_rehearsal" ? " Répétition : la décision enregistrée sera une autorisation SIMULÉE, jamais une acceptation réelle." : ""}
        </p>
        <p className="small muted">
          Un refus n’oblige pas à déclarer avoir tout relu : écrivez simplement ce que vous avez constaté. Cocher des leçons « lues » dans la liste ne prouve pas une relecture et n’est
          pas enregistré.
        </p>
        <StepUpBlock idPrefix="dec-su" step={step} errors={errors} disabled={locked} error={confirmError(a.state)} />
      </fieldset>
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={locked}>
          Enregistrer ma décision
        </button>
      </div>
      <ActionFeedback
        id="dec-out"
        state={a.state}
        frozen={a.frozen}
        onRetry={() => void a.retry()}
        success={(d) => (
          <p>
            Décision enregistrée : {DECISION_LABEL[d.decision]} ({DECISION_KIND_LABEL[d.decisionKind]}) ; {VISIBILITY_LABEL[d.visibility].toLowerCase()} ; {d.publishedLessons} leçon(s) publiée(s)
            {where.done}.
          </p>
        )}
        pending={<PendingWords body={a.pendingBody()} />}
      />
    </ClientForm>
  );
}

/** The exact frozen request of a decision / visibility change, shown verbatim (never the form's current text). */
function PendingWords({ body }: { body: unknown }): ReactNode {
  const b = body as { decision?: keyof typeof DECISION_LABEL; visibility?: keyof typeof VISIBILITY_LABEL; ownerWords?: string; acceptedScope?: unknown[] | null } | null;
  if (!b) return null;
  return (
    <div className="stack">
      <p>Demande gardée telle quelle :</p>
      <dl className="kv-table">
        {b.decision ? (
          <>
            <dt>Décision</dt>
            <dd>
              {DECISION_LABEL[b.decision]}
              {b.acceptedScope ? ` (${b.acceptedScope.length} leçon(s))` : ""}
            </dd>
          </>
        ) : null}
        {b.visibility ? (
          <>
            <dt>Visibilité</dt>
            <dd>{VISIBILITY_LABEL[b.visibility]}</dd>
          </>
        ) : null}
        <dt>Vos mots</dt>
        <dd className="ed-words">{b.ownerWords}</dd>
      </dl>
    </div>
  );
}

/* ------------------------------------------------------------------ hidden -> visible */
export function VisibilityForm({ revisionId, manifestSha256, scope }: { revisionId: string; manifestSha256: string; scope: ExecutionScope }) {
  const a = useEditorialAction(madeVisibleShape);
  const step = useStepUp("vis-su");
  const [words, setWords] = useState(labelOf(scope));
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const locked = a.locked;
  async function submit() {
    if (locked) return;
    setAttempt((n) => n + 1);
    const errs = [...wordsErrors("vis-words", words, scope), ...step.errors()];
    setErrors(errs);
    if (errs.length > 0) return;
    await a.send(`/api/v1/editorial/revisions/${revisionId}/visibility`, { manifestSha256, ownerWords: words }, step.confirm);
  }
  return (
    <ClientForm
      className="stack"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <ErrorSummary id="vis-sum" errors={errors} attempt={attempt} />
      <fieldset className="stack plain-fieldset" disabled={locked}>
        <TextArea id="vis-words" label="Votre accord pour rendre visible, avec vos propres mots" hint={wordsHint(scope)} value={words} onChange={setWords} error={fieldError(errors, "vis-words")} rows={3} maxLength={2000} />
        <StepUpBlock idPrefix="vis-su" step={step} errors={errors} disabled={locked} error={confirmError(a.state)} />
      </fieldset>
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={locked}>
          Rendre visible dans l’application des familles
        </button>
      </div>
      <ActionFeedback
        id="vis-out"
        state={a.state}
        frozen={a.frozen}
        onRetry={() => void a.retry()}
        success={(d) => (
          <p>
            Révision rendue visible : {d.publishedLessons} leçon(s) publiée(s) {placeOf(scope).done}.
          </p>
        )}
        pending={<PendingWords body={a.pendingBody()} />}
      />
    </ClientForm>
  );
}

/* --------------------------------------------------------------- safety withdrawal / restore */
function ScopeChoice({ idPrefix, scopeAll, setScopeAll, lessons, chosen, setChosen, disabled, error, allLabel, someLabel }: {
  idPrefix: string;
  scopeAll: boolean;
  setScopeAll: (v: boolean) => void;
  lessons: LessonOption[];
  chosen: Set<string>;
  setChosen: (s: Set<string>) => void;
  disabled: boolean;
  error?: string;
  allLabel: string;
  someLabel: string;
}) {
  return (
    <>
      <fieldset className="stack">
        <legend className="legend">Portée</legend>
        <div className="choices">
          <label className="choice">
            <input type="radio" name={`${idPrefix}-scope`} checked={scopeAll} onChange={() => setScopeAll(true)} disabled={disabled} />
            <span>{allLabel}</span>
          </label>
          <label className="choice">
            <input type="radio" name={`${idPrefix}-scope`} checked={!scopeAll} onChange={() => setScopeAll(false)} disabled={disabled} />
            <span>{someLabel}</span>
          </label>
        </div>
      </fieldset>
      {!scopeAll ? <LessonChoices id={`${idPrefix}-lessons`} legend="Leçons concernées" lessons={lessons} chosen={chosen} onChange={setChosen} disabled={disabled} error={error} /> : null}
    </>
  );
}

export function WithdrawForm({ revisionId, manifestSha256, published }: { revisionId: string; manifestSha256: string; published: LessonOption[] }) {
  const a = useEditorialAction(withdrawnShape);
  const step = useStepUp("wd-su");
  const [scopeAll, setScopeAll] = useState(true);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const locked = a.locked;
  async function submit() {
    if (locked) return;
    setAttempt((n) => n + 1);
    const errs: FormError[] = [];
    if (!scopeAll && chosen.size === 0) errs.push({ field: "wd-lessons", message: "Cochez au moins une leçon publiée." });
    if (reason.trim() === "") errs.push({ field: "wd-reason", message: "Indiquez la raison du retrait." });
    errs.push(...step.errors());
    setErrors(errs);
    if (errs.length > 0) return;
    await a.send(`/api/v1/editorial/revisions/${revisionId}/withdrawals`, { manifestSha256, lessons: scopeAll ? null : lessonRefs(chosen), reason }, step.confirm);
  }
  return (
    <ClientForm
      className="stack"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <ErrorSummary id="wd-sum" errors={errors} attempt={attempt} />
      <p className="small">
        Un retrait de sécurité empêche immédiatement toute NOUVELLE séance sur ces leçons. Les séances déjà commencées gardent leur leçon d’origine. Le retrait est enregistré avec sa
        raison et peut être levé par la personne responsable du contenu.
      </p>
      <fieldset className="stack plain-fieldset" disabled={locked}>
        <ScopeChoice
          idPrefix="wd"
          scopeAll={scopeAll}
          setScopeAll={setScopeAll}
          lessons={published}
          chosen={chosen}
          setChosen={setChosen}
          disabled={locked}
          error={fieldError(errors, "wd-lessons")}
          allLabel={`Toutes les leçons publiées par cette révision (${published.length})`}
          someLabel="Seulement certaines leçons"
        />
        <TextArea id="wd-reason" label="Raison du retrait" value={reason} onChange={setReason} error={fieldError(errors, "wd-reason")} rows={2} maxLength={1000} />
        <StepUpBlock idPrefix="wd-su" step={step} errors={errors} disabled={locked} error={confirmError(a.state)} />
      </fieldset>
      <div className="row">
        <button type="submit" className="btn btn-danger" disabled={locked}>
          Retirer par sécurité
        </button>
      </div>
      <ActionFeedback
        id="wd-out"
        state={a.state}
        frozen={a.frozen}
        onRetry={() => void a.retry()}
        success={(d) => <p>{d.withdrawnLessons} leçon(s) retirée(s). Les séances déjà commencées ne changent pas.</p>}
        pending={<p>Demande gardée : retrait de sécurité {scopeAll ? "de toutes les leçons publiées" : "des leçons cochées"}, avec la raison saisie.</p>}
      />
    </ClientForm>
  );
}

export function RestoreForm({ revisionId, manifestSha256, withdrawn }: { revisionId: string; manifestSha256: string; withdrawn: LessonOption[] }) {
  const a = useEditorialAction(restoredShape);
  const step = useStepUp("rt-su");
  const [scopeAll, setScopeAll] = useState(true);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const locked = a.locked;
  async function submit() {
    if (locked) return;
    setAttempt((n) => n + 1);
    const errs: FormError[] = [];
    if (!scopeAll && chosen.size === 0) errs.push({ field: "rt-lessons", message: "Cochez au moins une leçon retirée." });
    errs.push(...step.errors());
    setErrors(errs);
    if (errs.length > 0) return;
    await a.send(`/api/v1/editorial/revisions/${revisionId}/restorations`, { manifestSha256, lessons: scopeAll ? null : lessonRefs(chosen) }, step.confirm);
  }
  return (
    <ClientForm
      className="stack"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <ErrorSummary id="rt-sum" errors={errors} attempt={attempt} />
      <p className="small">Rétablir n’est possible que pour la dernière révision, acceptée et visible : les leçons redeviennent disponibles pour de nouvelles séances.</p>
      <fieldset className="stack plain-fieldset" disabled={locked}>
        <ScopeChoice
          idPrefix="rt"
          scopeAll={scopeAll}
          setScopeAll={setScopeAll}
          lessons={withdrawn}
          chosen={chosen}
          setChosen={setChosen}
          disabled={locked}
          error={fieldError(errors, "rt-lessons")}
          allLabel={`Toutes les leçons retirées (${withdrawn.length})`}
          someLabel="Seulement certaines leçons"
        />
        <StepUpBlock idPrefix="rt-su" step={step} errors={errors} disabled={locked} error={confirmError(a.state)} />
      </fieldset>
      <div className="row">
        <button type="submit" className="btn btn-secondary" disabled={locked}>
          Rétablir
        </button>
      </div>
      <ActionFeedback
        id="rt-out"
        state={a.state}
        frozen={a.frozen}
        onRetry={() => void a.retry()}
        success={(d) => <p>{d.restoredLessons} leçon(s) rétablie(s).</p>}
        pending={<p>Demande gardée : rétablir {scopeAll ? "toutes les leçons retirées" : "les leçons cochées"}.</p>}
      />
    </ClientForm>
  );
}
