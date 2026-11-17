"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { cleanTotp, timeFr, TOTP_FORMAT } from "@/components/account/format";
import { TotpField } from "@/components/account/StepUp";
import { outcomeUnknown, postJson, type ApiResult } from "@/components/forms/api";
import { ClientForm } from "@/components/forms/ClientForm";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { StateCard } from "@/components/ui/StateCard";
import {
  mfaCancelledResponse,
  mfaEnrolledResponse,
  mfaEnrollmentStartedResponse,
  mfaRecoveryResponse,
  mfaReplacementResponse,
  mfaSignedInResponse,
  mfaStateResponse,
  type MfaPurpose,
  type MfaStateView,
} from "@/shared/contracts/mfa";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";
import { RETURN_SUITES, type ReturnSuite } from "@/shared/links";
import { recoveryInputShape } from "@/shared/recovery-code-format";
import { RETURN_PARAM, safeReturnPath } from "@/shared/return-to";
import { OneTimeCodes } from "./OneTimeCodes";
import { useSecretLifetime, type SecretLifetime } from "./secret-lifetime";

/** One-time setup material: page memory only (never storage, URL, server prop or log). */
type SetupKey = { qrSvg: string; manualKey: string; restartsLeft: number };
type SetupPurpose = Exclude<MfaPurpose, "sign_in">;

type View =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "error"; message: string }
  | { kind: "code"; state: MfaStateView }
  | { kind: "lost"; state: MfaStateView }
  | { kind: "needs_authorization"; operatorPath: boolean }
  | { kind: "setup"; state: MfaStateView; key: SetupKey | null; info?: string }
  | { kind: "codes"; codes: string[]; replaced: boolean; staff: boolean }
  | { kind: "codes_cleared"; replaced: boolean; shown: boolean }
  | { kind: "uncertain_signin"; staff: boolean }
  | { kind: "uncertain_activation" }
  | { kind: "uncertain_recovery"; staff: boolean }
  | { kind: "locked" }
  | { kind: "cancelled"; confirmed: boolean };

/** Spaces every 4 characters: easier to read and copy by hand (applications ignore them). */
function grouped(key: string): string {
  return key.replace(/=+$/, "").replace(/(.{4})(?=.)/g, "$1 ");
}

const SETUP_TITLE: Record<SetupPurpose, string> = {
  enrollment: "Activer la vérification en deux étapes",
  recovery: "Enregistrer une nouvelle application",
  replacement: "Remplacer votre application d’authentification",
};

/**
 * The MFA step of sign-in (/connexion/deux-etapes). The adult is designated ONLY by the
 * limited challenge cookie (HttpOnly, Path=/api/v1/mfa, set by the password step): this
 * page never sees it. What it shows comes from POST /api/v1/mfa/state. Only « code » ends
 * with a session; enrolment and replacement never do: the adult signs in again afterwards.
 * Every answer is checked against its expected shape. A lost answer is never re-sent and its
 * outcome stays UNKNOWN: a state read made right after it may run while the first request
 * is still pending on the server, so it can show a positive change (a recovery challenge)
 * but never prove that nothing happened. Answers that carry one-time material are only
 * shown within the secret lifetime they were requested in (./secret-lifetime).
 */
export function MfaFlow({ suite, retour = null }: { suite: ReturnSuite | null; retour?: string | null }) {
  const [view, setView] = useState<View>({ kind: "loading" });
  const started = useRef(false);
  // Workstream A: validated again in the browser (pure, same rules as the server).
  const back = suite ? null : safeReturnPath(retour);
  const signInHref = suite ? `/connexion?suite=${suite}` : back ? `/connexion?${RETURN_PARAM}=${encodeURIComponent(back)}` : "/connexion";

  // Setup key, QR and recovery codes leave memory when the page is left or hidden; a
  // pending answer requested before that is never shown afterwards.
  const life = useSecretLifetime(() =>
    setView((v) => (v.kind === "setup" && v.key ? { ...v, key: null } : v.kind === "codes" ? { kind: "codes_cleared", replaced: v.replaced, shown: true } : v)),
  );

  const readState = useCallback(async (): Promise<ApiResult<MfaStateView>> => postJson("/api/v1/mfa/state", {}, {}, mfaStateResponse), []);

  const show = useCallback((s: MfaStateView, info?: string) => {
    setView(s.purpose === "sign_in" ? { kind: "code", state: s } : { kind: "setup", state: s, key: null, info });
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void readState().then((r) => {
      if (r.ok) show(r.data);
      else if (r.status === 410) setView({ kind: "invalid" });
      else setView({ kind: "error", message: r.network ? NETWORK_ERROR : "La vérification n’a pas pu être lue. Réessayez dans un instant." });
    });
  }, [readState, show]);

  // Each new screen moves the keyboard focus to its heading.
  useEffect(() => {
    if (view.kind !== "loading") document.querySelector<HTMLElement>("main h1")?.focus();
  }, [view.kind]);

  function signedIn(staff: boolean) {
    // Full navigation: the server resolves the new session; nothing of this page survives. REPLACE (Workstream A):
    // this one-time step leaves the history, so Back never lands on a spent verification page that looks like a
    // new sign-in request.
    window.location.replace(suite ? RETURN_SUITES[suite] : (back ?? (staff ? "/app/compte" : "/app")));
  }

  function finish(replaced: boolean) {
    const etat = replaced ? "deux-etapes-remplacee" : "deux-etapes-activee";
    window.location.assign(`/connexion?etat=${etat}${suite ? `&suite=${suite}` : ""}`);
  }

  async function cancel() {
    life.end();
    const r = await postJson("/api/v1/mfa/cancel", {}, {}, mfaCancelledResponse);
    setView({ kind: "cancelled", confirmed: r.ok });
  }

  const again = (
    <Link className="btn btn-primary" href={signInHref}>
      Se reconnecter
    </Link>
  );

  switch (view.kind) {
    case "loading":
      return (
        <StateCard icon="shield" title="Vérification en deux étapes">
          <p role="status">Préparation de la vérification…</p>
        </StateCard>
      );
    case "invalid":
      return (
        <StateCard kind="warn" icon="clock" title="Vérification expirée" actions={again}>
          <p>{messageFor("mfa_challenge_invalid")}</p>
          <p className="small muted">Pour votre sécurité, cette étape ne dure que quelques minutes et ne sert qu’une fois.</p>
        </StateCard>
      );
    case "error":
      return (
        <StateCard
          kind="warn"
          icon="alert"
          title="Vérification indisponible pour le moment"
          actions={
            <>
              <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
                Réessayer
              </button>
              <Link className="btn btn-secondary" href={signInHref}>
                Se reconnecter
              </Link>
            </>
          }
        >
          <p>{view.message}</p>
        </StateCard>
      );
    case "locked":
      return (
        <StateCard kind="bad" icon="lock" title="Vérification bloquée" actions={again}>
          <p>{messageFor("mfa_locked")}</p>
          <p>Patientez, puis reconnectez-vous avec votre mot de passe. Si vous n’êtes pas à l’origine de ces essais, changez votre mot de passe.</p>
        </StateCard>
      );
    case "uncertain_signin":
      return (
        <StateCard kind="warn" icon="alert" title="Connexion non confirmée" actions={again}>
          <p>La réponse n’est pas arrivée ou n’a pas pu être lue : nous ne savons pas si la connexion a abouti. Le même code ne peut pas resservir.</p>
          <p>Reconnectez-vous avec votre mot de passe, puis avec un nouveau code de l’application : si le code affiché est celui que vous venez d’utiliser, attendez le suivant.</p>
        </StateCard>
      );
    case "uncertain_activation":
      return (
        <StateCard kind="warn" icon="alert" title="Activation non confirmée" actions={again}>
          <p>
            La réponse n’est pas arrivée ou n’a pas pu être lue : nous ne savons pas si l’activation a abouti. Si elle a abouti, vos codes de
            récupération n’ont pas pu être affichés. Cette page a oublié la clé.
          </p>
          <p>
            Gardez ce compte dans votre application d’authentification et reconnectez-vous avec votre mot de passe. Si un code vous est demandé, saisissez
            un nouveau code de cette application, puis générez aussitôt de nouveaux codes de récupération dans « Mon compte ». Si la page vous propose
            d’enregistrer une application, recommencez l’enregistrement.
          </p>
        </StateCard>
      );
    case "uncertain_recovery":
      return (
        <StateCard kind="warn" icon="alert" title="Code de récupération non confirmé" actions={again}>
          <p>
            La réponse n’est pas arrivée ou n’a pas pu être lue : nous ne savons pas si ce code de récupération a été accepté. S’il l’a été, il ne
            pourra plus resservir.
          </p>
          <p>
            Reconnectez-vous avec votre mot de passe. Si vous devez encore utiliser un code de récupération, prenez-en un autre que celui-ci.
            {view.staff ? " Pour un compte de l’équipe Teka, seul un code de récupération actuel (25 caractères) est accepté." : ""}
          </p>
        </StateCard>
      );
    case "needs_authorization":
      // Reached by a staff account whose stored codes are of the OLD format (or unreadable),
      // or by the fixture-only operator route without an authorisation. The fictional
      // operator texts are shown only when the SERVER derived that path for this adult.
      return view.operatorPath ? (
        <StateCard kind="warn" icon="shield" title="Autorisation nécessaire" actions={again}>
          <p>{messageFor("mfa_replacement_requires_authorization")}</p>
          <ul className="list-dots small">
            <li>Environnement de test fictif : ici seulement, un opérateur de test peut autoriser le remplacement pour une durée limitée.</li>
            <li>Personne ne vous demandera votre mot de passe ni un code.</li>
            <li>Une fois l’autorisation donnée, reconnectez-vous : vous pourrez alors enregistrer une nouvelle application, puis vous reconnecter avec elle.</li>
          </ul>
        </StateCard>
      ) : (
        <StateCard kind="warn" icon="shield" title="Remplacement impossible ainsi" actions={again}>
          <p>{messageFor("mfa_replacement_requires_authorization")}</p>
          <ul className="list-dots small">
            <li>Si votre application fonctionne encore : connectez-vous avec elle, puis générez de nouveaux codes de récupération dans « Mon compte ».</li>
            <li>Si vous avez un code de récupération actuel (25 caractères), reconnectez-vous et utilisez-le.</li>
            <li>
              Sans application ni code de récupération valable, l’accès ne peut pas être rétabli depuis ce site. Ce blocage est volontaire : ni le mot de
              passe seul, ni un e-mail, ni l’équipe ne peuvent le contourner.
            </li>
          </ul>
        </StateCard>
      );
    case "cancelled":
      return (
        <StateCard icon="info" title="Vérification abandonnée" actions={again}>
          <p>Vous avez abandonné cette étape de vérification. Cette page a oublié la clé et les codes.</p>
          {view.confirmed ? null : <p className="small muted">Si l’abandon n’a pas été reçu, la demande expire d’elle-même en quelques minutes.</p>}
        </StateCard>
      );
    case "codes_cleared":
      return (
        <StateCard kind="warn" icon="key" title={view.replaced ? "Nouvelle application enregistrée" : "Vérification en deux étapes activée"} actions={again}>
          <p>
            {view.shown
              ? "Vos codes de récupération ne sont plus affichés : cette page les a oubliés quand elle a été quittée."
              : "Vos codes de récupération n’ont pas été affichés : la page avait été quittée avant leur arrivée."}
          </p>
          <p>Reconnectez-vous avec votre mot de passe puis un nouveau code. Si vous n’avez pas conservé ces codes, générez-en de nouveaux dans « Mon compte ».</p>
        </StateCard>
      );
    case "codes":
      return (
        <div className="mfa-col">
          <div className="card stack">
            <h1 tabIndex={-1}>{view.replaced ? "Nouvelle application enregistrée" : "Vérification en deux étapes activée"}</h1>
            <Notice tone="sage" icon="checkCircle" role="status">
              <p>Cette étape n’ouvre pas de session : vous vous reconnecterez juste après, avec un nouveau code.</p>
            </Notice>
            <OneTimeCodes
              id="mfa-codes"
              staff={view.staff}
              codes={view.codes}
              title="Vos codes de récupération"
              intro="Dernière étape avant de vous reconnecter."
              doneLabel="Terminer et me reconnecter"
              onDone={() => finish(view.replaced)}
            />
          </div>
        </div>
      );
    case "code":
      return <CodeStep state={view.state} signInHref={signInHref} onSignedIn={() => signedIn(view.state.staff)} setView={setView} readState={readState} show={show} onCancel={cancel} />;
    case "lost":
      return <LostStep state={view.state} setView={setView} show={show} signInHref={signInHref} />;
    case "setup":
      return <SetupStep view={view} setView={setView} life={life} onCancel={cancel} />;
  }
}

type SetView = (v: View) => void;

function MfaCard({ title, children, foot }: { title: string; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="mfa-col">
      <div className="card stack">
        <h1 tabIndex={-1}>{title}</h1>
        {children}
      </div>
      {foot}
    </div>
  );
}

function CodeStep({
  state,
  signInHref,
  onSignedIn,
  setView,
  readState,
  show,
  onCancel,
}: {
  state: MfaStateView;
  signInHref: string;
  onSignedIn: () => void;
  setView: SetView;
  readState: () => Promise<ApiResult<MfaStateView>>;
  show: (s: MfaStateView, info?: string) => void;
  onCancel: () => Promise<void>;
}) {
  const [code, setCode] = useState("");
  const [rec, setRec] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  function fail(field: string, message: string) {
    setErrors([{ field, message }]);
    setAttempt((a) => a + 1);
  }

  function refused(r: Extract<ApiResult<unknown>, { ok: false }>, field: string): void {
    const c = r.problem?.code;
    if (r.status === 410) return setView({ kind: "invalid" });
    if (c === "mfa_locked") return setView({ kind: "locked" });
    if (c === "mfa_replacement_requires_authorization") return setView({ kind: "needs_authorization", operatorPath: state.operatorPath });
    fail(field, messageFor(c));
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    const v = cleanTotp(code);
    setCode("");
    if (!TOTP_FORMAT.test(v)) return fail("mfa-code", "Saisissez le code à 6 chiffres affiché par votre application.");
    setBusy(true);
    const r = await postJson("/api/v1/mfa/totp", { code: v }, {}, mfaSignedInResponse);
    if (r.ok) return onSignedIn();
    setBusy(false);
    if (outcomeUnknown(r)) return setView({ kind: "uncertain_signin", staff: state.staff });
    refused(r, "mfa-code");
  }

  async function submitRecovery(e: FormEvent) {
    e.preventDefault();
    // Sent as typed (NFKC, spaces removed): the server normalises it again and picks the
    // verifier from the STORED codes, never from this shape pre-check.
    const v = rec.normalize("NFKC").replace(/\s+/g, "");
    setRec("");
    if (recoveryInputShape(v) === null)
      return fail("mfa-rec", "Saisissez un code de récupération : 25 caractères par groupes de 5 (majuscules ou minuscules), ou 10 caractères pour un ancien code.");
    setBusy(true);
    const r = await postJson("/api/v1/mfa/recovery", { code: v }, {}, mfaRecoveryResponse);
    if (r.ok) {
      // A NEW challenge cookie (recovery or replacement) has replaced the sign-in one.
      const s = await readState();
      setBusy(false);
      if (s.ok) {
        const left = r.data.remainingRecoveryCodes;
        return show(s.data, `Code de récupération accepté (il vous en reste ${left}). Enregistrez maintenant une nouvelle application : vos codes actuels seront remplacés.`);
      }
      return setView(s.status === 410 ? { kind: "invalid" } : { kind: "error", message: "La suite de la vérification n’a pas pu être lue. Réessayez dans un instant." });
    }
    if (outcomeUnknown(r)) {
      // The outcome stays unknown. A fresh read can only show a POSITIVE change: this
      // browser already holds the recovery challenge. A sign-in or vanished challenge proves
      // nothing (the request may still be pending on the server, or have committed with its
      // answer lost): no "not used" and no invitation to send the same code again.
      const s = await readState();
      setBusy(false);
      if (s.ok && s.data.purpose !== "sign_in")
        return show(s.data, "La réponse n’a pas pu être lue, mais la vérification en est maintenant à l’enregistrement d’une nouvelle application : votre code de récupération a donc été accepté.");
      return setView({ kind: "uncertain_recovery", staff: state.staff });
    }
    setBusy(false);
    refused(r, "mfa-rec");
  }

  return (
    <MfaCard
      title="Vérification en deux étapes"
      foot={
        <p className="small form-foot">
          <button type="button" className="link-btn" onClick={() => void onCancel()} disabled={busy}>
            Annuler et revenir à la connexion
          </button>
        </p>
      }
    >
      <p>Saisissez le code à 6 chiffres de votre application d’authentification.</p>
      <ErrorSummary id="mfa-sum" errors={errors} attempt={attempt} />
      <ClientForm className="stack" noValidate onSubmit={(e) => void submitCode(e)}>
        <TotpField
          id="mfa-code"
          label="Code"
          hint={`Renouvelé toutes les 30 secondes. Cette étape expire à ${timeFr(state.expiresAt)}.`}
          value={code}
          onChange={setCode}
          error={fieldError(errors, "mfa-code")}
          disabled={busy}
        />
        <Button type="submit" size="lg" loading={busy} loadingLabel="Vérification…">
          Valider
        </Button>
      </ClientForm>
      <details className="disclosure">
        <summary>
          Utiliser un code de récupération
          <Icon name="down" />
        </summary>
        <ClientForm className="stack disclosure-body" noValidate onSubmit={(e) => void submitRecovery(e)}>
          <p className="small">
            Un code de récupération sert une seule fois. Il ne vous connecte pas : il vous permet d’enregistrer une nouvelle application, puis de vous
            reconnecter avec elle.
            {state.staff ? " Pour un compte de l’équipe Teka, seul un code de récupération actuel (25 caractères) le permet ; un ancien code à 10 caractères n’est plus accepté." : ""}
          </p>
          <TextField
            id="mfa-rec"
            label="Code de récupération"
            hint="25 caractères par groupes de 5, tirets facultatifs (ou 10 caractères pour un ancien code)."
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="none"
            value={rec}
            onChange={(e) => setRec(e.target.value)}
            error={fieldError(errors, "mfa-rec")}
            disabled={busy}
          />
          <div className="row">
            <Button type="submit" variant="secondary" loading={busy} loadingLabel="Vérification…">
              Utiliser ce code
            </Button>
          </div>
        </ClientForm>
      </details>
      <p className="small">
        <button type="button" className="link-btn" onClick={() => setView({ kind: "lost", state })} disabled={busy}>
          Je n’ai plus mon application ni mes codes
        </button>
      </p>
      <p className="small muted">
        La session ne s’ouvre qu’une fois le code validé. <Link href={signInHref}>Recommencer la connexion</Link>
      </p>
    </MfaCard>
  );
}

function LostStep({ state, setView, show, signInHref }: { state: MfaStateView; setView: SetView; show: (s: MfaStateView, info?: string) => void; signInHref: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function replace() {
    setBusy(true);
    setError(null);
    const r = await postJson("/api/v1/mfa/replacement/start", {}, {}, mfaReplacementResponse);
    if (r.ok) {
      const s = await postJson("/api/v1/mfa/state", {}, {}, mfaStateResponse);
      setBusy(false);
      if (s.ok) return show(s.data, "Remplacement autorisé. Enregistrez maintenant votre nouvelle application.");
      return setView(s.status === 410 ? { kind: "invalid" } : { kind: "error", message: "La suite de la vérification n’a pas pu être lue. Réessayez dans un instant." });
    }
    setBusy(false);
    if (r.status === 410) return setView({ kind: "invalid" });
    if (r.problem?.code === "mfa_replacement_requires_authorization") return setView({ kind: "needs_authorization", operatorPath: state.operatorPath });
    setError(outcomeUnknown(r) ? "La réponse n’a pas pu être lue. Reconnectez-vous puis réessayez." : messageFor(r.problem?.code));
  }

  if (!state.operatorPath) {
    // The intentional all-factor-loss lockout (owner policy): no replacement button and no
    // promise of any human verification. The server refuses every such route anyway.
    return (
      <MfaCard title="Application et codes perdus">
        <p>Sans votre application ni un code de récupération valable, l’accès à ce compte ne peut pas être rétabli depuis ce site.</p>
        <ul className="list-dots small">
          <li>Ce blocage est volontaire : ni le mot de passe seul, ni un e-mail, ni l’équipe Teka ne peuvent remplacer la vérification en deux étapes.</li>
          <li>Si vous retrouvez votre application ou un code de récupération, revenez en arrière ou reconnectez-vous et utilisez-le.</li>
          <li>Personne ne vous demandera votre mot de passe ni un code.</li>
        </ul>
        <div className="row">
          <Button variant="quiet" onClick={() => setView({ kind: "code", state })}>
            Retour
          </Button>
        </div>
        <p className="small muted">
          <Link href={signInHref}>Recommencer la connexion</Link>
        </p>
      </MfaCard>
    );
  }

  return (
    <MfaCard title="Application et codes perdus">
      <p>Sans votre application ni un code de récupération, la vérification ne peut pas être faite ici.</p>
      <ul className="list-dots small">
        <li>Environnement de test fictif : ici seulement, un opérateur de test peut autoriser le remplacement pour une durée limitée.</li>
        <li>Personne ne vous demandera votre mot de passe ni un code.</li>
        <li>Vous enregistrez alors une nouvelle application, puis vous vous reconnectez.</li>
      </ul>
      <p className="small">Si l’autorisation a déjà été donnée, continuez :</p>
      {error ? (
        <p className="field-error" role="alert">
          <Icon name="alert" />
          <span>{error}</span>
        </p>
      ) : null}
      <div className="row">
        <Button onClick={() => void replace()} loading={busy} loadingLabel="Vérification…">
          Remplacer mon application
        </Button>
        <Button variant="quiet" onClick={() => setView({ kind: "code", state })} disabled={busy}>
          Retour
        </Button>
      </div>
      <p className="small muted">
        <Link href={signInHref}>Recommencer la connexion</Link>
      </p>
    </MfaCard>
  );
}

function SetupStep({
  view,
  setView,
  life,
  onCancel,
}: {
  view: Extract<View, { kind: "setup" }>;
  setView: SetView;
  life: SecretLifetime;
  onCancel: () => Promise<void>;
}) {
  const { state, key } = view;
  const purpose = state.purpose as SetupPurpose;
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const keyHeading = useRef<HTMLHeadingElement>(null);

  function fail(message: string) {
    setErrors([{ field: "mfa-first", message }]);
    setAttempt((a) => a + 1);
  }

  async function start() {
    setBusy(true);
    setNote(null);
    setErrors([]);
    const token = life.begin();
    const r = await postJson("/api/v1/mfa/enrollment/start", {}, {}, mfaEnrollmentStartedResponse);
    setBusy(false);
    if (!life.current(token)) {
      // The page was left or shown again meanwhile: this key is never shown.
      setView({ ...view, key: null, info: undefined });
      if (r.ok || outcomeUnknown(r)) setNote("La clé demandée n’a pas été affichée, car la page a été quittée entre-temps. Demandez une nouvelle clé : seule la dernière affichée fonctionnera.");
      return;
    }
    if (r.ok) {
      setView({ ...view, key: { qrSvg: r.data.qrSvg, manualKey: r.data.manualKey, restartsLeft: r.data.restartsLeft }, info: undefined });
      requestAnimationFrame(() => keyHeading.current?.focus());
      return;
    }
    // Any previous key is no longer reliable once a new one was requested.
    setView({ ...view, key: null });
    if (r.status === 410) return setView({ kind: "invalid" });
    if (outcomeUnknown(r)) return setNote("La clé n’a pas pu être affichée. Demandez une nouvelle clé : seule la dernière affichée fonctionnera.");
    setNote(messageFor(r.problem?.code));
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    const v = cleanTotp(code);
    setCode("");
    setNote(null);
    if (!TOTP_FORMAT.test(v)) return fail("Saisissez le code à 6 chiffres affiché par votre application.");
    setBusy(true);
    const token = life.begin();
    const r = await postJson("/api/v1/mfa/enrollment/verify", { code: v }, {}, mfaEnrolledResponse);
    setBusy(false);
    if (r.ok) {
      const replaced = r.data.status === "replaced";
      // Activated. Codes requested before the page was left or shown again are never shown.
      if (!life.current(token)) return setView({ kind: "codes_cleared", replaced, shown: false });
      // The key and QR are dropped now; only the one-time codes remain, until acknowledged.
      setView({ kind: "codes", codes: r.data.recoveryCodes, replaced, staff: state.staff });
      return;
    }
    if (outcomeUnknown(r)) {
      // Unknown, and it stays so: a state read now may run while this request is still
      // pending on the server, so a challenge still waiting for its first code does NOT
      // prove that nothing was activated. The key is dropped (it may now be active).
      return setView({ kind: "uncertain_activation" });
    }
    const c = r.problem?.code;
    if (r.status === 410) return setView({ kind: "invalid" });
    if (c === "mfa_locked") return setView({ kind: "locked" });
    if (c === "mfa_not_enrolled") {
      setView({ ...view, key: null });
      return setNote("Cette clé n’est plus valable. Demandez une nouvelle clé.");
    }
    fail(messageFor(c));
  }

  const intro =
    purpose === "enrollment"
      ? "Ce compte a un rôle d’administration : la vérification en deux étapes est obligatoire. Elle ajoute, après le mot de passe, un code à 6 chiffres affiché par une application d’authentification de votre téléphone."
      : purpose === "replacement"
        ? "Enregistrez votre nouvelle application d’authentification. L’ancienne et vos anciens codes de récupération cesseront de fonctionner."
        : "Enregistrez une nouvelle application d’authentification. L’ancienne et vos anciens codes de récupération cesseront de fonctionner.";

  return (
    <MfaCard
      title={SETUP_TITLE[purpose]}
      foot={
        <p className="small form-foot">
          <button type="button" className="link-btn" onClick={() => void onCancel()} disabled={busy}>
            Annuler : rien ne sera activé
          </button>
        </p>
      }
    >
      {view.info ? (
        <Notice tone="sage" icon="checkCircle" role="status">
          <p>{view.info}</p>
        </Notice>
      ) : null}
      <p>{intro}</p>
      <ol className="steps-nav" aria-label="Étapes">
        <li aria-current={key ? undefined : "step"}>Clé</li>
        <li aria-current={key ? "step" : undefined}>Premier code</li>
        <li>Codes de récupération</li>
      </ol>
      <p className="small muted">
        Cette étape n’ouvre pas de session : à la fin, vous vous reconnecterez avec un nouveau code. Elle expire à {timeFr(state.expiresAt)}.
      </p>
      {note ? (
        <p className="field-error" role="alert">
          <Icon name="alert" />
          <span>{note}</span>
        </p>
      ) : null}
      {key ? (
        <>
          <section className="stack" aria-labelledby="mfa-key-h">
            <h2 id="mfa-key-h" ref={keyHeading} tabIndex={-1}>
              1. Ajoutez la clé dans votre application
            </h2>
            <p className="small">Scannez ce QR code avec l’application, ou saisissez la clé à la main. Elle n’est affichée que sur cette page.</p>
            <div className="qr-box">
              <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(key.qrSvg)}`} alt="QR code de configuration de l’application d’authentification" width={232} height={232} />
            </div>
            <div className="stack">
              <p className="small">
                <strong>Clé à saisir à la main</strong> (type : basée sur le temps, 6 chiffres, 30 secondes ; compte : Teka Edu)
              </p>
              <p className="secret-text" id="mfa-manual-key">
                {grouped(key.manualKey)}
              </p>
            </div>
          </section>
          <ClientForm className="stack" noValidate onSubmit={(e) => void verify(e)} aria-labelledby="mfa-first-h">
            <h2 id="mfa-first-h">2. Saisissez le premier code</h2>
            <ErrorSummary id="mfa-first-sum" errors={errors} attempt={attempt} />
            <TotpField id="mfa-first" label="Code affiché par l’application" value={code} onChange={setCode} error={fieldError(errors, "mfa-first")} disabled={busy} />
            <div className="row">
              <Button type="submit" loading={busy} loadingLabel="Vérification…">
                Vérifier et activer
              </Button>
            </div>
          </ClientForm>
          {key.restartsLeft > 0 ? (
            <p className="small">
              Problème avec cette clé ?{" "}
              <button type="button" className="link-btn" onClick={() => void start()} disabled={busy}>
                Afficher une nouvelle clé
              </button>{" "}
              (l’actuelle ne fonctionnera plus ; encore {key.restartsLeft} possible{key.restartsLeft > 1 ? "s" : ""}).
            </p>
          ) : null}
        </>
      ) : (
        <div className="stack">
          {state.step === "verify" ? (
            <p>Une clé a déjà été affichée pour cette demande, mais elle n’est plus visible : elle ne s’affiche qu’une fois. Demandez une nouvelle clé ; l’ancienne ne fonctionnera plus.</p>
          ) : (
            <p className="small">Installez d’abord une application d’authentification (TOTP) sur votre téléphone, puis affichez la clé.</p>
          )}
          <div className="row">
            <Button onClick={() => void start()} loading={busy} loadingLabel="Préparation…">
              {state.step === "verify" ? "Afficher une nouvelle clé" : "Afficher la clé de configuration"}
            </Button>
          </div>
        </div>
      )}
    </MfaCard>
  );
}
