"use client";

import { useRef, useState, type ReactNode } from "react";
import { outcomeUnknown, postJson, sendJson, type ApiResult } from "@/components/forms/api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorSummary, type FormError } from "@/components/ui/ErrorSummary";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { revokeResponse, type AccountSecurityView, type RevokeResult, type SessionView } from "@/shared/contracts/account";
import { messageFor } from "@/shared/i18n/fr";
import { dayFr } from "./format";
import { loadAccount } from "./load";
import { confirmIdentity, StepUpFields, stepUpFieldErrors, type StepUpMethod } from "./StepUp";

/** A valid proof of this session exists for at least another 15 seconds. */
function hasFreshProof(security: AccountSecurityView): boolean {
  const until = security.stepUp.validUntil;
  return until !== null && Date.parse(until) - Date.now() > 15_000;
}

/**
 * The adult's own active sessions (coarse browser and system labels, last activity day:
 * never a token, an IP address or a raw user agent). Each revocation needs a recent
 * confirmation of this session (password, or password + code), consumed by the action.
 */
export function SessionsSection({
  sessions,
  security,
  reload,
  onSignedOut,
}: {
  sessions: SessionView[];
  security: AccountSecurityView;
  reload: () => Promise<unknown>;
  onSignedOut: () => void;
}) {
  const [note, setNote] = useState<{ tone: "sage" | "ochre"; text: string } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const others = sessions.filter((s) => !s.current).length;
  const method = security.stepUp.required;
  const fresh = hasFreshProof(security);

  async function done(result: RevokeResult, scope: "one" | "current" | "others" | "all") {
    if (result.currentRevoked) {
      // This browser's session is gone: a full navigation drops every in-memory state.
      window.location.assign(scope === "all" ? "/connexion?etat=sessions-fermees" : "/connexion?etat=deconnecte");
      return;
    }
    await reload();
    setNote({
      tone: "sage",
      text:
        result.revoked === 0
          ? "Aucune autre session n’était ouverte."
          : `${result.revoked} session${result.revoked > 1 ? "s fermées" : " fermée"}.`,
    });
    headingRef.current?.focus();
  }

  async function unknown() {
    const check = await loadAccount();
    if (check.kind === "signed_out") return onSignedOut();
    await reload();
    setNote({ tone: "ochre", text: "La réponse n’est pas arrivée ou n’a pas pu être lue. La liste ci-dessous vient d’être relue : elle montre les sessions encore ouvertes." });
    headingRef.current?.focus();
  }

  const common = { method, fresh, onSignedOut, onUnknown: unknown };
  const current = sessions.filter((s) => s.current);
  const rest = sessions.filter((s) => !s.current);
  // The index is the position in the whole list (stable dialog ids, as before: rv-0, rv-1, …).
  const row = (s: SessionView) => {
    const i = sessions.indexOf(s);
    return (
      <li key={s.id} className="device-row">
        <span className="avatar avatar-xs" aria-hidden="true">
          <Icon name={s.os === "iOS" || s.os === "Android" ? "phone" : "device"} />
        </span>
        <div>
          <strong>
            {s.browser} · {s.os}
          </strong>
          {s.current ? (
            <>
              {" "}
              <span className="pill pill-ok">Cet appareil</span>
            </>
          ) : null}
          <p className="small muted">Dernière activité le {dayFr(s.lastActiveDay)}</p>
        </div>
        <RevokeAction
          id={`rv-${i}`}
          {...common}
          openerLabel={
            <>
              {s.current ? "Fermer cette session" : "Déconnecter"}
              <span className="sr-only">
                {" "}
                {s.browser} · {s.os}
              </span>
            </>
          }
          title={s.current ? "Fermer la session de cet appareil ?" : `Déconnecter ${s.browser} · ${s.os} ?`}
          confirmLabel={s.current ? "Fermer cette session" : "Déconnecter"}
          run={() => sendJson("DELETE", `/api/v1/account/sessions/${encodeURIComponent(s.id)}`, {}, {}, revokeResponse)}
          onDone={(r) => done(r, s.current ? "current" : "one")}
          onMissing={async () => {
            await reload();
            setNote({ tone: "ochre", text: "Cette session était déjà fermée. La liste vient d’être relue." });
          }}
        >
          <p>{s.current ? "Vous serez déconnecté·e de cet appareil." : "Ce navigateur devra se reconnecter avec le mot de passe."}</p>
        </RevokeAction>
      </li>
    );
  };
  return (
    <section className="card stack" id="sec-dev" aria-labelledby="h-dev">
      <div className="card-head">
        <h2 id="h-dev" ref={headingRef} tabIndex={-1}>
          Appareils et sessions
        </h2>
      </div>
      <p className="small muted">Les navigateurs où votre compte est connecté en ce moment. Les libellés sont approximatifs : ils viennent du navigateur.</p>
      {note ? (
        <Notice tone={note.tone} icon={note.tone === "sage" ? "checkCircle" : "alert"} role="status">
          <p>{note.text}</p>
        </Notice>
      ) : null}
      {/* TEKA-V2-P07D1 (owner order §6.5): this device first; the other devices behind a native disclosure (keyboard and
          screen-reader ready, no JavaScript needed to open it). Every sign-out action and its confirmation are unchanged. */}
      {current.length > 0 ? (
        <ul className="list-plain" aria-label="Session de cet appareil">
          {current.map(row)}
        </ul>
      ) : null}
      {rest.length > 0 ? (
        <details className="disclosure sessions-others">
          <summary>
            <span>
              Voir les autres appareils ({rest.length})
            </span>
            <Icon name="down" />
          </summary>
          <div className="disclosure-body">
            <ul className="list-plain" aria-label="Autres appareils connectés">
              {rest.map(row)}
            </ul>
          </div>
        </details>
      ) : null}
      <div className="row">
        {others > 0 ? (
          <RevokeAction
            id="rv-others"
            {...common}
            openerClassName="btn btn-secondary"
            openerLabel="Déconnecter les autres appareils"
            title="Déconnecter les autres appareils ?"
            confirmLabel="Déconnecter les autres"
            run={() => postJson("/api/v1/account/sessions/revoke-others", {}, {}, revokeResponse)}
            onDone={(r) => done(r, "others")}
          >
            <p>Les {others} autres sessions seront fermées. Cet appareil reste connecté.</p>
            <p className="small muted">Une vérification en deux étapes commencée ailleurs devra aussi être recommencée.</p>
          </RevokeAction>
        ) : null}
        <RevokeAction
          id="rv-all"
          {...common}
          openerClassName="btn btn-quiet"
          openerLabel="Déconnecter tous les appareils, y compris celui-ci"
          title="Déconnecter tous les appareils ?"
          confirmLabel="Tout déconnecter"
          danger
          run={() => postJson("/api/v1/account/sessions/revoke-all", {}, {}, revokeResponse)}
          onDone={(r) => done(r, "all")}
        >
          <p>Toutes vos sessions seront fermées, y compris celle-ci : vous devrez vous reconnecter.</p>
        </RevokeAction>
      </div>
    </section>
  );
}

function RevokeAction({
  id,
  openerLabel,
  openerClassName = "btn btn-quiet btn-sm",
  title,
  confirmLabel,
  danger = false,
  children,
  method,
  fresh,
  run,
  onDone,
  onMissing,
  onSignedOut,
  onUnknown,
}: {
  id: string;
  openerLabel: ReactNode;
  openerClassName?: string;
  title: string;
  confirmLabel: string;
  danger?: boolean;
  children: ReactNode;
  method: StepUpMethod;
  fresh: boolean;
  run: () => Promise<ApiResult<RevokeResult>>;
  onDone: (r: RevokeResult) => Promise<void>;
  onMissing?: () => Promise<void>;
  onSignedOut: () => void;
  onUnknown: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [forceStepUp, setForceStepUp] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const needStepUp = forceStepUp || !fresh;

  function fail(errs: FormError[]) {
    setErrors(errs);
    setAttempt((a) => a + 1);
  }

  async function confirm(close: () => void) {
    setError(null);
    if (needStepUp) {
      const errs = stepUpFieldErrors(id, method, password, code);
      fail(errs);
      if (errs.length) return;
    } else setErrors([]);
    const pw = password;
    const totp = code;
    setPassword("");
    setCode("");
    setBusy(true);
    if (needStepUp) {
      const proof = await confirmIdentity(method, pw, totp);
      if (!proof.ok) {
        setBusy(false);
        if (proof.signedOut) {
          close();
          return onSignedOut();
        }
        if (proof.field) return fail([{ field: `${id}-pw`, message: proof.message }]);
        setError(proof.message);
        return;
      }
    }
    const r = await run();
    if (r.ok) {
      setForceStepUp(false);
      close();
      await onDone(r.data);
      setBusy(false);
      return;
    }
    if (outcomeUnknown(r)) {
      close();
      await onUnknown();
      setBusy(false);
      return;
    }
    setBusy(false);
    const c = r.problem?.code;
    if (r.status === 401) {
      close();
      return onSignedOut();
    }
    if (c === "step_up_required") {
      setForceStepUp(true);
      setError("Confirmez votre identité pour continuer.");
      return;
    }
    if (r.status === 404 && onMissing) {
      close();
      await onMissing();
      return;
    }
    setError(messageFor(c));
  }

  return (
    <ConfirmDialog
      id={id}
      openerLabel={openerLabel}
      openerClassName={openerClassName}
      title={title}
      confirmLabel={confirmLabel}
      busyLabel="Déconnexion…"
      busy={busy}
      danger={danger}
      onConfirm={(close) => void confirm(close)}
      onClosed={() => {
        setPassword("");
        setCode("");
        setErrors([]);
        setError(null);
      }}
    >
      {children}
      {needStepUp ? (
        <>
          <ErrorSummary id={`${id}-sum`} errors={errors} attempt={attempt} />
          <StepUpFields idPrefix={id} method={method} password={password} onPassword={setPassword} code={code} onCode={setCode} errors={errors} disabled={busy} />
        </>
      ) : (
        <p className="small muted">Votre identité a été confirmée il y a peu : cette confirmation servira pour cette action.</p>
      )}
      {error ? (
        <p className="field-error" role="alert">
          <Icon name="alert" />
          <span>{error}</span>
        </p>
      ) : null}
    </ConfirmDialog>
  );
}
