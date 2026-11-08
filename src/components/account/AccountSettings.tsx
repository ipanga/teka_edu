"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { outcomeUnknown, sendJson } from "@/components/forms/api";
import { ClientForm } from "@/components/forms/ClientForm";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { DISPLAY_NAME_MAX_CODE_POINTS, profileUpdatedResponse, type AccountView } from "@/shared/contracts/account";
import { messageFor, NETWORK_ERROR, UNKNOWN_OUTCOME } from "@/shared/i18n/fr";
import { loadAccount, type AccountLoad as Load } from "./load";
import { MfaSection } from "./MfaSection";
import { PasswordSection } from "./PasswordSection";
import { SessionsSection } from "./SessionsSection";

/**
 * /app/compte (Phase 3B.3). Every value comes from the account API, read by this page
 * (JSON checked against its expected shape): nothing secret is rendered by the server or
 * kept anywhere else. Works the same for an adult without any household and for staff
 * without a family. No polling: data is re-read only after an action of the adult.
 */
export function AccountSettings() {
  const [load, setLoad] = useState<Load | null>(null);
  const started = useRef(false);

  const reload = useCallback(async (): Promise<Load> => {
    const next = await loadAccount();
    setLoad(next);
    return next;
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void reload();
  }, [reload]);

  if (load === null) {
    return (
      <>
        <div className="page-head">
          <h1>Mon compte</h1>
        </div>
        <p role="status">Chargement de votre compte…</p>
      </>
    );
  }
  if (load.kind === "signed_out") return <SignedOutState />;
  if (load.kind === "mfa") return <SignedOutState mfa />;
  if (load.kind === "error") {
    return (
      <>
        <div className="page-head">
          <h1>Mon compte</h1>
        </div>
        <Notice tone="danger" icon="alert" role="alert">
          <p>{load.message}</p>
          <div className="row">
            <Button variant="secondary" onClick={() => void reload()}>
              Réessayer
            </Button>
          </div>
        </Notice>
      </>
    );
  }
  const { data } = load;
  const onSignedOut = () => setLoad({ kind: "signed_out" });
  return (
    <>
      <div className="page-head">
        <h1>Mon compte</h1>
        <nav className="subnav" aria-label="Sections du compte">
          <a href="#sec-profil">Profil</a>
          <a href="#sec-secu">Sécurité</a>
          <a href="#sec-dev">Appareils</a>
          <a href="#sec-data">Mes données</a>
        </nav>
      </div>
      <div className="stack-lg account-col">
        <ProfileSection account={data.account} reload={reload} onSignedOut={onSignedOut} />
        <section className="card stack" id="sec-secu" aria-labelledby="h-secu">
          <h2 id="h-secu">Sécurité</h2>
          <PasswordSection security={data.security} email={data.account.email} reload={reload} onSignedOut={onSignedOut} />
          <hr className="divider" />
          <MfaSection security={data.security} reload={reload} onSignedOut={onSignedOut} />
          <hr className="divider" />
          <RecoveryHelp staff={data.security.mfa.staffRoles.length > 0} enrolled={data.security.mfa.enrolled} />
        </section>
        <SessionsSection sessions={data.sessions} security={data.security} reload={reload} onSignedOut={onSignedOut} />
        <DataSection />
      </div>
    </>
  );
}

function SignedOutState({ mfa = false }: { mfa?: boolean }) {
  return (
    <div className="denied" role="alert">
      <span className="icon-wrap">
        <Icon name={mfa ? "shield" : "lock"} className="icon-lg" />
      </span>
      <h1 tabIndex={-1}>{mfa ? "Vérification en deux étapes demandée" : "Vous n’êtes plus connecté·e"}</h1>
      <p>{mfa ? messageFor("mfa_required") : "Cette session est fermée ou a expiré. Reconnectez-vous pour gérer votre compte."}</p>
      <a className="btn btn-primary" href="/connexion?etat=connexion-requise">
        Se connecter
      </a>
    </div>
  );
}

function codePoints(s: string): number {
  return Array.from(s).length;
}

function ProfileSection({ account, reload, onSignedOut }: { account: AccountView; reload: () => Promise<Load>; onSignedOut: () => void }) {
  const [name, setName] = useState(account.displayName ?? "");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "sage" | "ochre" | "danger"; text: string } | null>(null);
  const [conflict, setConflict] = useState(false);

  async function save(displayName: string | null) {
    setBusy(true);
    setNotice(null);
    const r = await sendJson("PATCH", "/api/v1/account", { displayName, expectedVersion: account.profileVersion }, {}, profileUpdatedResponse);
    if (r.ok) {
      setConflict(false);
      setName(r.data.displayName ?? "");
      await reload();
      setBusy(false);
      setNotice({ tone: "sage", text: r.data.displayName ? "Nom enregistré." : "Nom retiré." });
      return;
    }
    setBusy(false);
    if (r.status === 401) return onSignedOut();
    if (outcomeUnknown(r)) {
      setNotice({ tone: "ochre", text: `${r.network ? NETWORK_ERROR : UNKNOWN_OUTCOME} Rechargez le profil pour voir le nom enregistré.` });
      setConflict(true);
      return;
    }
    const code = r.problem?.code;
    if (code === "version_conflict") {
      setConflict(true);
      setNotice({ tone: "ochre", text: "Votre profil a été modifié entre-temps, dans un autre onglet ou sur un autre appareil. Rien n’a été écrasé : rechargez le profil, puis recommencez si besoin." });
      return;
    }
    if (code === "validation_failed") {
      setErrors([{ field: "acc-name", message: "Ce nom ne peut pas être utilisé : 1 à 40 caractères, sans retour à la ligne ni caractère invisible." }]);
      setAttempt((a) => a + 1);
      return;
    }
    setNotice({ tone: "danger", text: messageFor(code) });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = name.normalize("NFC").trim();
    const errs: FormError[] = [];
    if (!clean) errs.push({ field: "acc-name", message: "Saisissez un nom, ou utilisez « Retirer le nom »." });
    else if (codePoints(clean) > DISPLAY_NAME_MAX_CODE_POINTS) errs.push({ field: "acc-name", message: `${DISPLAY_NAME_MAX_CODE_POINTS} caractères au maximum.` });
    setErrors(errs);
    setAttempt((a) => a + 1);
    if (errs.length) return;
    void save(clean);
  }

  async function reloadProfile() {
    setBusy(true);
    const next = await reload();
    setBusy(false);
    if (next.kind === "ok") {
      setName(next.data.account.displayName ?? "");
      setConflict(false);
      setErrors([]);
      setNotice({ tone: "sage", text: "Profil rechargé : voici la version enregistrée." });
    }
  }

  return (
    <section className="card stack" id="sec-profil" aria-labelledby="h-prof">
      <h2 id="h-prof">Profil</h2>
      <dl className="kv-table">
        <dt>Adresse e-mail</dt>
        <dd>
          {account.email} <span className="pill pill-ok">vérifiée</span>
        </dd>
        <dt>Nom affiché</dt>
        <dd>{account.displayName ?? <span className="muted">Aucun</span>}</dd>
      </dl>
      <p className="small muted">Changer d’adresse e-mail n’est pas encore possible.</p>
      <ClientForm className="stack" noValidate onSubmit={onSubmit}>
        <ErrorSummary id="acc-name-sum" errors={errors} attempt={attempt} />
        <TextField
          id="acc-name"
          label="Nom affiché (facultatif)"
          hint="Un prénom ou un surnom, 40 caractères au plus. Pour l’instant, il n’apparaît que sur cette page."
          autoComplete="nickname"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fieldError(errors, "acc-name")}
          disabled={busy}
        />
        {notice ? (
          <Notice tone={notice.tone} icon={notice.tone === "sage" ? "checkCircle" : "alert"} role={notice.tone === "danger" ? "alert" : "status"}>
            <p>{notice.text}</p>
          </Notice>
        ) : null}
        <div className="row">
          <Button type="submit" loading={busy} loadingLabel="Enregistrement…" disabled={conflict}>
            Enregistrer le nom
          </Button>
          {account.displayName !== null ? (
            <Button variant="quiet" onClick={() => void save(null)} disabled={busy || conflict}>
              Retirer le nom
            </Button>
          ) : null}
          {conflict ? (
            <Button variant="secondary" onClick={() => void reloadProfile()} disabled={busy}>
              <Icon name="refresh" />
              Recharger le profil
            </Button>
          ) : null}
        </div>
      </ClientForm>
    </section>
  );
}

function RecoveryHelp({ staff, enrolled }: { staff: boolean; enrolled: boolean }) {
  return (
    <div className="stack">
      <h3>Récupérer l’accès au compte</h3>
      <ul className="list-dots small">
        <li>
          Mot de passe oublié : <Link href="/mot-de-passe-oublie">demandez un lien à usage unique</Link> pour le réinitialiser. Après une
          réinitialisation réussie, toutes vos sessions sont fermées.
        </li>
        {staff ? (
          <>
            <li>
              Téléphone perdu : à la connexion, un code de récupération actuel (25 caractères) vous permet d’enregistrer vous-même une nouvelle
              application, puis de vous reconnecter avec elle. Il n’ouvre pas de session à lui seul.
            </li>
            <li>
              Un ancien code à 10 caractères n’est plus accepté pour un compte de l’équipe Teka : tant que votre application fonctionne, générez de
              nouveaux codes ci-dessus.
            </li>
            <li>Téléphone et codes de récupération perdus : l’accès ne peut pas être rétabli depuis ce site (ni par le mot de passe seul, ni par e-mail, ni par l’équipe).</li>
          </>
        ) : enrolled ? (
          <>
            <li>
              Téléphone perdu, avec la vérification en deux étapes : à la connexion, un code de récupération vous permet d’enregistrer une nouvelle
              application, puis de vous reconnecter avec elle. Il n’ouvre pas de session à lui seul.
            </li>
            <li>Téléphone et codes de récupération perdus : l’accès ne peut pas être rétabli depuis ce site (ni par le mot de passe seul, ni par e-mail, ni par l’équipe).</li>
          </>
        ) : null}
        <li>Personne, pas même l’équipe Teka, ne choisit votre mot de passe ou vos codes à votre place.</li>
      </ul>
    </div>
  );
}

function DataSection() {
  return (
    <section className="card stack" id="sec-data" aria-labelledby="h-data">
      <h2 id="h-data">Mes données</h2>
      <p>
        L’export de vos données, la suppression du compte, le changement d’adresse e-mail et le transfert de la propriété d’un foyer arriveront plus
        tard : leurs règles de conservation et de confidentialité doivent d’abord être validées.
      </p>
      <p className="small muted">Aucune de ces actions n’est disponible pour le moment.</p>
    </section>
  );
}
