"use client";

import { useRef, useState, type FormEvent } from "react";
import { outcomeUnknown, postJson } from "@/components/forms/api";
import { ClientForm } from "@/components/forms/ClientForm";
import { OneTimeCodes } from "@/components/mfa/OneTimeCodes";
import { useSecretLifetime } from "@/components/mfa/secret-lifetime";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { Notice } from "@/components/ui/Notice";
import { recoveryCodesResponse, type AccountSecurityView } from "@/shared/contracts/account";
import { messageFor } from "@/shared/i18n/fr";
import { cleanTotp, dateTimeFr, ROLE_LABEL, timeFr, TOTP_FORMAT } from "./format";
import { confirmIdentity, StepUpFields, stepUpFieldErrors, TotpField } from "./StepUp";

type Regen =
  | { step: "closed" }
  | { step: "confirm" }
  | { step: "code" }
  | { step: "codes"; codes: string[] }
  // The codes shown were removed when the page was left (they were displayed).
  | { step: "cleared" }
  // New codes were created, but their answer arrived after the page was left: never shown.
  | { step: "not_shown" }
  | { step: "uncertain" };

/**
 * Enrolment (a fact about the adult) and this session's assurance (a fact about the
 * session) are shown separately. Parents cannot enrol yet (deferred); staff must. The
 * only factor operation here is the regeneration of recovery codes: a password_totp
 * step-up, then a FRESH code, then the new codes shown once, and only within the secret
 * lifetime they were requested in (a late answer never puts them on the page).
 */
export function MfaSection({ security, reload, onSignedOut }: { security: AccountSecurityView; reload: () => Promise<unknown>; onSignedOut: () => void }) {
  const { mfa, session } = security;
  const staff = mfa.staffRoles.length > 0;
  const [regen, setRegen] = useState<Regen>({ step: "closed" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const openerRef = useRef<HTMLButtonElement>(null);

  // New codes are dropped from memory when the page is left or hidden for navigation.
  const life = useSecretLifetime(() => setRegen((r) => (r.step === "codes" ? { step: "cleared" } : r)));

  function fail(errs: FormError[]) {
    setErrors(errs);
    setAttempt((a) => a + 1);
  }

  function close() {
    setRegen({ step: "closed" });
    setPassword("");
    setCode("");
    setErrors([]);
    setNote(null);
    requestAnimationFrame(() => openerRef.current?.focus());
  }

  async function onConfirm(e: FormEvent) {
    e.preventDefault();
    setNote(null);
    const errs = stepUpFieldErrors("rc", "password_totp", password, code);
    fail(errs);
    if (errs.length) return;
    const pw = password;
    const totp = code;
    setPassword("");
    setCode("");
    setBusy(true);
    const proof = await confirmIdentity("password_totp", pw, totp);
    setBusy(false);
    if (proof.ok) {
      setErrors([]);
      setRegen({ step: "code" });
      return;
    }
    if (proof.signedOut) return onSignedOut();
    if (proof.field) return fail([{ field: "rc-pw", message: proof.message }]);
    setNote(proof.message);
  }

  async function onRegenerate(e: FormEvent) {
    e.preventDefault();
    setNote(null);
    const totp = cleanTotp(code);
    if (!TOTP_FORMAT.test(totp)) return fail([{ field: "rc-new", message: "Saisissez le nouveau code à 6 chiffres de votre application." }]);
    setErrors([]);
    setCode("");
    setBusy(true);
    const token = life.begin();
    const r = await postJson("/api/v1/account/mfa/recovery-codes", { totpCode: totp }, {}, recoveryCodesResponse);
    setBusy(false);
    if (r.ok) {
      // Committed. Codes requested before the page was left or shown again are never shown.
      setRegen(life.current(token) ? { step: "codes", codes: r.data.recoveryCodes } : { step: "not_shown" });
      if (!life.current(token)) void reload();
      return;
    }
    if (outcomeUnknown(r)) {
      // New codes may exist (the old ones then no longer work) without having been shown.
      setRegen({ step: "uncertain" });
      await reload();
      return;
    }
    const c = r.problem?.code;
    if (r.status === 401 && c !== "mfa_code_invalid") return onSignedOut();
    if (c === "mfa_code_invalid") return fail([{ field: "rc-new", message: messageFor(c) }]);
    if (c === "step_up_required") {
      setRegen({ step: "confirm" });
      setNote("La confirmation de votre identité a expiré ou a déjà servi. Confirmez de nouveau.");
      return;
    }
    setNote(messageFor(c));
  }

  const regenerating = regen.step !== "closed";
  return (
    <div className="stack">
      <h3 id="h-mfa">Vérification en deux étapes</h3>
      <dl className="kv-table">
        <dt>Pour ce compte</dt>
        <dd>
          {mfa.enrolled ? (
            <>
              <span className="pill pill-ok">Activée</span> Application d’authentification et codes de récupération.
            </>
          ) : staff ? (
            <span className="pill pill-warn">À activer à la prochaine connexion</span>
          ) : (
            "Pas encore proposée pour les comptes parents."
          )}
        </dd>
        <dt>Cette session</dt>
        <dd>{session.assurance === "password_totp" ? "Ouverte avec le mot de passe et un code de l’application." : "Ouverte avec le mot de passe seul."}</dd>
        <dt>Fin de la session</dt>
        <dd>
          {session.lifetime === "staff_absolute"
            ? `Au plus tard le ${dateTimeFr(session.expiresAt)}, 8 heures après la connexion ; plus tôt après 30 minutes sans activité.`
            : `Le ${dateTimeFr(session.expiresAt)}, prolongée tant que vous utilisez Teka Edu.`}
        </dd>
        {mfa.enrolled && mfa.recoveryCodesRemaining !== null ? (
          <>
            <dt>Codes de récupération</dt>
            <dd>
              {mfa.recoveryCodesRemaining} restant{mfa.recoveryCodesRemaining > 1 ? "s" : ""}
            </dd>
          </>
        ) : null}
        {security.stepUp.validUntil ? (
          <>
            <dt>Identité confirmée</dt>
            <dd>Jusqu’à {timeFr(security.stepUp.validUntil)}, pour une action sensible de cette session.</dd>
          </>
        ) : null}
        {staff ? (
          <>
            <dt>Rôle</dt>
            <dd>{mfa.staffRoles.map((r) => ROLE_LABEL[r]).join(", ")}</dd>
          </>
        ) : null}
      </dl>
      {mfa.required ? (
        <p className="small muted">
          {staff
            ? "Obligatoire tant que ce compte a un rôle d’administration : elle ne peut pas être désactivée ici. Les fonctions d’administration ne sont pas encore disponibles."
            : "Elle est demandée à chaque connexion de ce compte."}
        </p>
      ) : (
        <p className="small muted">Elle sera proposée aux parents plus tard. Elle est déjà obligatoire pour les comptes de l’équipe Teka.</p>
      )}
      {mfa.enrolled && mfa.recoveryCodesRemaining !== null && mfa.recoveryCodesRemaining <= 3 && !regenerating ? (
        <Notice tone="ochre" icon="key" role="note">
          <p>Il vous reste peu de codes de récupération. Générez-en de nouveaux : les anciens ne fonctionneront plus.</p>
        </Notice>
      ) : null}

      {mfa.enrolled && session.assurance === "password_totp" && !regenerating ? (
        <div className="row">
          <button ref={openerRef} type="button" className="btn btn-secondary" onClick={() => setRegen({ step: "confirm" })}>
            Générer de nouveaux codes de récupération
          </button>
        </div>
      ) : null}

      {regen.step === "confirm" ? (
        <ClientForm className="card card-sage stack" noValidate onSubmit={(e) => void onConfirm(e)} aria-labelledby="h-rc">
          <h4 id="h-rc" className="legend">
            Nouveaux codes de récupération : étape 1 sur 2
          </h4>
          <p className="small">Les nouveaux codes remplaceront tous les anciens, qui ne fonctionneront plus.</p>
          <ErrorSummary id="rc-sum" errors={errors} attempt={attempt} />
          <StepUpFields idPrefix="rc" method="password_totp" password={password} onPassword={setPassword} code={code} onCode={setCode} errors={errors} disabled={busy} />
          {note ? (
            <p className="field-error" role="alert">
              {note}
            </p>
          ) : null}
          <div className="row">
            <Button type="submit" loading={busy} loadingLabel="Vérification…">
              Continuer
            </Button>
            <Button variant="quiet" onClick={close} disabled={busy}>
              Annuler
            </Button>
          </div>
        </ClientForm>
      ) : null}

      {regen.step === "code" ? (
        <ClientForm className="card card-sage stack" noValidate onSubmit={(e) => void onRegenerate(e)} aria-labelledby="h-rc2">
          <h4 id="h-rc2" className="legend">
            Nouveaux codes de récupération : étape 2 sur 2
          </h4>
          <p className="small">
            Saisissez un nouveau code de l’application, différent de celui que vous venez d’utiliser : si besoin, attendez qu’il change (toutes les 30
            secondes).
          </p>
          <ErrorSummary id="rc2-sum" errors={errors} attempt={attempt} />
          <TotpField id="rc-new" label="Nouveau code de l’application" value={code} onChange={setCode} error={fieldError(errors, "rc-new")} disabled={busy} />
          {note ? (
            <p className="field-error" role="alert">
              {note}
            </p>
          ) : null}
          <div className="row">
            <Button type="submit" loading={busy} loadingLabel="Génération…">
              Générer les codes
            </Button>
            <Button variant="quiet" onClick={close} disabled={busy}>
              Annuler
            </Button>
          </div>
        </ClientForm>
      ) : null}

      {regen.step === "codes" ? (
        <div className="card card-sage">
          <OneTimeCodes
            id="rc-codes"
            codes={regen.codes}
            staff={staff}
            title="Vos nouveaux codes de récupération"
            intro="Les anciens codes ne fonctionnent plus."
            doneLabel="Terminer"
            onDone={() => {
              close();
              void reload();
            }}
          />
        </div>
      ) : null}

      {regen.step === "cleared" || regen.step === "not_shown" ? (
        <Notice tone="ochre" icon="key" role="status">
          <p>
            {regen.step === "cleared"
              ? "Les nouveaux codes de récupération ont été retirés de cette page quand elle a été quittée. Ce sont eux qui fonctionnent désormais : si vous ne les avez pas conservés, générez-en de nouveaux."
              : "De nouveaux codes de récupération ont été créés, mais ils n’ont pas été affichés : la page avait été quittée avant leur arrivée. Vos anciens codes ne fonctionnent plus ; générez-en de nouveaux pour obtenir des codes que vous aurez vus."}
          </p>
          <div className="row">
            <Button variant="secondary" onClick={close}>
              Compris
            </Button>
          </div>
        </Notice>
      ) : null}

      {regen.step === "uncertain" ? (
        <Notice tone="ochre" icon="alert" role="alert">
          <p>
            La réponse n’est pas arrivée ou n’a pas pu être lue : de nouveaux codes ont peut-être été créés. Si c’est le cas, vos anciens codes ne
            fonctionnent plus et les nouveaux n’ont pas pu être affichés.
          </p>
          <p>Recommencez la génération pour obtenir des codes que vous aurez vus ; une nouvelle confirmation sera demandée.</p>
          <div className="row">
            <Button variant="secondary" onClick={close}>
              Compris
            </Button>
          </div>
        </Notice>
      ) : null}
    </div>
  );
}
