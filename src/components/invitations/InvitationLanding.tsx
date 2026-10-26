"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { postJson, type ApiResult } from "@/components/forms/api";
import { SignOutButton } from "@/components/shell/SignOutButton";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { StateCard } from "@/components/ui/StateCard";
import { invitationAcceptResponse, invitationPreviewResponse } from "@/shared/contracts/invitations";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";
import { familyHref } from "@/shared/links";

type View =
  | { kind: "loading" }
  | { kind: "sign_in" }
  | { kind: "preview"; grants: { preferredName: string; permission: "read" | "record" }[]; expiresAt: string }
  | { kind: "joined"; householdId: string | null; replay: boolean; recovered?: boolean }
  | { kind: "uncertain" }
  | { kind: "set_aside" }
  | { kind: "refused"; code: string }
  | { kind: "network" }
  | { kind: "unreadable" };

/** The answer never arrived, came from something other than the server's decision
 * (network failure, gateway 5xx, an error status without a readable problem), or arrived
 * with a success status but no usable body (absent, interrupted, malformed, null, wrong
 * shape): the acceptance may have committed. */
const outcomeUnknown = (r: Extract<ApiResult<unknown>, { ok: false }>) =>
  r.network === true || r.unusable === true || r.status >= 500 || r.problem === null;

const DATE_FR = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Africa/Kinshasa" });

function viewOf(r: Extract<ApiResult<unknown>, { ok: false }>): View {
  if (r.unusable) return { kind: "unreadable" };
  if (r.network) return { kind: "network" };
  if (r.status === 401) return { kind: "sign_in" };
  return { kind: "refused", code: r.problem?.code ?? "internal_error" };
}

/**
 * The generic invitation page (/invitation). What it shows is DECIDED BY THE SERVER from
 * the signed-in adult and the token held in the private handoff cookie (POST
 * /api/v1/invitations/preview); no query parameter selects a state and the page itself
 * never sees the token. Until the intended adult is signed in with the invited address,
 * verified, it is generic: no child name or id, no household label, no grant detail.
 */
export function InvitationLanding() {
  const started = useRef(false);
  const [view, setView] = useState<View>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [checkNote, setCheckNote] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void postJson("/api/v1/invitations/preview", {}, {}, invitationPreviewResponse).then((r) => {
      if (!r.ok) setView(viewOf(r));
      else if (r.data.status === "accepted") setView({ kind: "joined", householdId: null, replay: true });
      else setView({ kind: "preview", grants: r.data.grants, expiresAt: r.data.expiresAt });
    });
  }, []);

  // Each new state moves the keyboard focus to its heading.
  useEffect(() => {
    if (view.kind !== "loading") document.querySelector<HTMLElement>("main h1")?.focus();
  }, [view.kind]);

  async function accept() {
    setBusy(true);
    setActionError(null);
    const r = await postJson("/api/v1/invitations/accept", {}, {}, invitationAcceptResponse);
    if (r.ok) {
      setBusy(false);
      setView("replay" in r.data ? { kind: "joined", householdId: null, replay: true } : { kind: "joined", householdId: r.data.householdId, replay: false });
      return;
    }
    if (outcomeUnknown(r)) {
      // Never assume either outcome: ask the server again (preview, same private cookie).
      await recheck();
      return;
    }
    setBusy(false);
    setView(viewOf(r));
  }

  /**
   * After an acceptance whose answer was lost or unusable: the preview reads the
   * authoritative state with the handoff cookie (still pending, accepted with this
   * account, refused). If the cookie is already gone (the clearing Set-Cookie arrived, the
   * body did not) or the check itself fails or is unusable, nothing on this page can tell:
   * "uncertain", never success or failure. Accept is never re-sent automatically.
   */
  async function recheck() {
    setBusy(true);
    setCheckNote(null);
    const r = await postJson("/api/v1/invitations/preview", {}, {}, invitationPreviewResponse);
    setBusy(false);
    if (r.ok) {
      if (r.data.status === "accepted") {
        setView({ kind: "joined", householdId: null, replay: true, recovered: true });
        return;
      }
      setView({ kind: "preview", grants: r.data.grants, expiresAt: r.data.expiresAt });
      setActionError(
        "La réponse n’est pas arrivée, ou n’a pas pu être lue. Au dernier contrôle, l’invitation était encore en attente : vous pouvez réessayer, accepter de nouveau ne crée jamais de doublon.",
      );
    } else if (outcomeUnknown(r) || r.problem?.code === "invitation_invalid") {
      if (view.kind === "uncertain") setCheckNote("Toujours impossible de confirmer pour le moment.");
      setView({ kind: "uncertain" });
    } else {
      setView(viewOf(r));
    }
  }

  /** « Pas maintenant »: only forgets the handoff cookie of THIS browser (no database change). */
  async function setAside() {
    setBusy(true);
    setActionError(null);
    const r = await postJson("/api/v1/invitations/handoff/clear", {});
    setBusy(false);
    if (r.ok) {
      setView({ kind: "set_aside" });
      return;
    }
    // The clear may have been applied with its answer lost: never claim the cookie is kept.
    setActionError("Impossible de confirmer que ce navigateur a oublié l’invitation. Réessayez dans un instant.");
  }

  const home = (
    <Link className="btn btn-secondary" href="/">
      Accueil
    </Link>
  );

  switch (view.kind) {
    case "loading":
      return (
        <StateCard icon="mail" title="Invitation">
          <p role="status">Vérification de l’invitation…</p>
        </StateCard>
      );
    case "network":
      return (
        <StateCard
          kind="warn"
          icon="alert"
          title="Connexion impossible pour le moment"
          actions={
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Réessayer
            </button>
          }
        >
          <p>{NETWORK_ERROR}</p>
        </StateCard>
      );
    case "unreadable":
      return (
        <StateCard
          kind="warn"
          icon="alert"
          title="Invitation impossible à vérifier pour le moment"
          actions={
            <>
              <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
                Réessayer
              </button>
              {home}
            </>
          }
        >
          <p>La réponse du serveur n’a pas pu être lue. Réessayez dans un instant.</p>
          <p>Si le problème continue, ouvrez de nouveau le lien reçu par e-mail tant qu’il est valable.</p>
        </StateCard>
      );
    case "sign_in":
      return (
        <StateCard
          icon="mail"
          title="Vous avez reçu une invitation"
          actions={
            <>
              <Link className="btn btn-primary" href="/connexion?suite=invitation">
                Se connecter
              </Link>
              <Link className="btn btn-secondary" href="/inscription?suite=invitation">
                Créer un compte
              </Link>
            </>
          }
        >
          <p>Une personne vous invite à rejoindre son foyer sur Teka Edu, avec votre propre compte.</p>
          <p>
            Pour voir les détails et répondre, connectez-vous avec l’adresse e-mail qui a reçu l’invitation, ou créez un compte avec cette adresse.
            Aucun détail n’est affiché avant.
          </p>
        </StateCard>
      );
    case "preview": {
      const record = view.grants.some((g) => g.permission === "record");
      return (
        <StateCard
          icon="users"
          title="Invitation à rejoindre un foyer"
          actions={
            <>
              <Button onClick={() => void accept()} loading={busy} loadingLabel="Acceptation…">
                Accepter l’invitation
              </Button>
              <button type="button" className="btn btn-secondary" onClick={() => void setAside()} disabled={busy}>
                Pas maintenant
              </button>
            </>
          }
        >
          <p>Connecté·e avec l’adresse invitée, confirmée. Voici l’accès proposé :</p>
          <dl className="kv-table">
            <dt>Profils confiés</dt>
            <dd>
              {view.grants.length > 0
                ? view.grants.map((g) => `${g.preferredName} (${g.permission === "record" ? "lecture et saisie" : "lecture seule"})`).join(", ")
                : "Aucun pour l’instant"}
            </dd>
            <dt>Expire le</dt>
            <dd>{DATE_FR.format(new Date(view.expiresAt))}</dd>
          </dl>
          <p className="small muted">Vous n’aurez accès à aucun autre enfant du foyer. Le propriétaire du foyer pourra modifier ou retirer cet accès.</p>
          {record ? (
            <p className="small muted">
              « Lecture et saisie » prépare l’enregistrement des séances, qui arrivera avec les séances du jour : pour l’instant, vous pourrez consulter
              le profil.
            </p>
          ) : null}
          {actionError ? (
            <p className="field-error" role="alert">
              <Icon name="alert" />
              <span>{actionError}</span>
            </p>
          ) : null}
        </StateCard>
      );
    }
    case "joined":
      return (
        <StateCard
          icon="checkCircle"
          title={view.replay && !view.recovered ? "Vous avez déjà rejoint ce foyer" : "Vous avez rejoint le foyer"}
          actions={
            <Link className="btn btn-primary" href={familyHref("/app", view.householdId)}>
              Ouvrir mon espace
            </Link>
          }
        >
          <p>
            {view.recovered
              ? "La première réponse n’est pas arrivée intacte, mais le serveur confirme que cette invitation est acceptée avec votre compte. Rien n’a été créé en double."
              : view.replay
                ? "Cette invitation a déjà été acceptée avec votre compte ; rien de nouveau n’est créé."
                : "Votre compte fait maintenant partie de ce foyer, avec exactement l’accès proposé."}
          </p>
        </StateCard>
      );
    case "uncertain":
      return (
        <StateCard
          kind="warn"
          icon="alert"
          title="Acceptation non confirmée"
          actions={
            <>
              <Link className="btn btn-primary" href="/app">
                Ouvrir mon espace
              </Link>
              <Button variant="secondary" onClick={() => void recheck()} loading={busy} loadingLabel="Vérification…">
                Vérifier de nouveau
              </Button>
            </>
          }
        >
          <p>
            La réponse du serveur n’est pas arrivée, ou n’a pas pu être lue : l’invitation a peut-être été acceptée, ou pas. Cette page ne peut pas le
            savoir.
          </p>
          <p>
            Ouvrez votre espace : si l’acceptation a abouti, le foyer y apparaît. Sinon, ouvrez de nouveau le lien reçu par e-mail tant qu’il est valable ;
            accepter une seconde fois ne crée jamais de doublon.
          </p>
          <p className="small muted" role="status">
            {checkNote}
          </p>
        </StateCard>
      );
    case "set_aside":
      return (
        <StateCard
          icon="info"
          title="Invitation laissée de côté"
          actions={
            <>
              <Link className="btn btn-secondary" href="/app">
                Ouvrir mon espace
              </Link>
              {home}
            </>
          }
        >
          <p>Ce navigateur ne garde plus cette invitation. Ce choix ne refuse pas l’invitation et ne change rien dans le foyer.</p>
          <p>
            Pour y répondre plus tard, ouvrez de nouveau le lien reçu par e-mail tant qu’il est valable. Si elle a déjà été acceptée avec votre compte, le
            foyer apparaît dans votre espace.
          </p>
        </StateCard>
      );
    case "refused":
      return <Refused code={view.code} home={home} />;
  }
}

function Refused({ code, home }: { code: string; home: React.ReactNode }) {
  switch (code) {
    case "email_unverified":
      return (
        <StateCard
          kind="warn"
          icon="mail"
          title="Vérifiez d’abord votre adresse"
          actions={
            <Link className="btn btn-secondary" href="/verification">
              Vérification de l’adresse
            </Link>
          }
        >
          <p>Une invitation ne s’ouvre qu’avec une adresse e-mail vérifiée. Ouvrez le lien de vérification reçu, puis revenez sur ce lien d’invitation.</p>
        </StateCard>
      );
    case "invitation_wrong_account":
      return (
        <StateCard kind="warn" icon="user" title="Cette invitation ne correspond pas à ce compte" actions={<SignOutButton variant="secondary" />}>
          <p>Vous êtes connecté·e avec un compte différent de celui qui a été invité. Une invitation ne s’accepte qu’avec l’adresse invitée, vérifiée.</p>
          <p>Déconnectez-vous, connectez-vous avec l’adresse invitée, puis ouvrez de nouveau le lien reçu par e-mail.</p>
        </StateCard>
      );
    case "invitation_expired":
      return (
        <StateCard kind="warn" icon="clock" title="Invitation expirée" actions={home}>
          <p>Les invitations sont valables 7 jours. Demandez à la personne qui vous a invité·e d’en envoyer une nouvelle.</p>
        </StateCard>
      );
    case "invitation_revoked":
      return (
        <StateCard kind="bad" icon="ban" title="Invitation annulée" actions={home}>
          <p>Cette invitation a été annulée. Aucun accès n’a été accordé.</p>
        </StateCard>
      );
    case "invitation_grants_stale":
      return (
        <StateCard kind="warn" icon="info" title="Invitation à renouveler" actions={home}>
          <p>{messageFor(code)}</p>
        </StateCard>
      );
    case "already_member":
      return (
        <StateCard
          icon="checkCircle"
          title="Vous faites déjà partie de ce foyer"
          actions={
            <Link className="btn btn-primary" href="/app">
              Ouvrir mon espace
            </Link>
          }
        >
          <p>Rien de nouveau n’a été créé.</p>
        </StateCard>
      );
    case "rate_limited":
      return (
        <StateCard kind="warn" icon="clock" title="Trop de tentatives">
          <p>{messageFor(code)}</p>
        </StateCard>
      );
    case "invitation_invalid":
    case "invitation_used":
      return (
        <StateCard kind="bad" icon="ban" title="Lien d’invitation non valable" actions={home}>
          <p>Ce lien est incomplet, déjà utilisé ou n’existe pas.</p>
        </StateCard>
      );
    default:
      return (
        <StateCard kind="bad" icon="alert" title="L’invitation ne peut pas être ouverte" actions={home}>
          <p>{messageFor(code)}</p>
          <Notice tone="sage" role="note">
            <p>Si le problème continue, ouvrez de nouveau le lien reçu par e-mail.</p>
          </Notice>
        </StateCard>
      );
  }
}
