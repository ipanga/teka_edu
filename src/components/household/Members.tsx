"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { sendJson, type ApiResult } from "@/components/forms/api";
import { ClientForm } from "@/components/forms/ClientForm";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { PERMISSION_SHORT, type GrantPermission } from "@/shared/contracts/invitations";
import { MEMBER_VERSION_CONFLICT, messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";
import type { KidOption, MemberRowData } from "./types";

type Outcome = { tone: "sage" | "ochre" | "danger"; text: string; tick: number } | null;

function failure(r: Extract<ApiResult<unknown>, { ok: false }>): string {
  if (r.network) return NETWORK_ERROR;
  if (r.problem?.code === "version_conflict") return MEMBER_VERSION_CONFLICT;
  return messageFor(r.problem?.code);
}

/**
 * « Adultes du foyer ». The server decides what each viewer gets (masked addresses and
 * only their own grants for a caregiver; addresses, versions and every grant for the
 * owner) and decides again on every change: the owner edits a caregiver's access per child
 * (none / read / read + record) or removes a caregiver; a caregiver can leave. Every
 * change sends the membership version the page was built from (409: nothing overwritten).
 */
export function Members({ householdId, isOwner, members, kids }: { householdId: string; isOwner: boolean; members: MemberRowData[]; kids: KidOption[] }) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const tick = outcome?.tick ?? 0;
  // Every new outcome (success, conflict, error) is focused and announced.
  useEffect(() => {
    if (tick > 0) statusRef.current?.focus();
  }, [tick]);
  const report = (tone: "sage" | "ochre" | "danger", text: string) => setOutcome((o) => ({ tone, text, tick: (o?.tick ?? 0) + 1 }));

  function handle(r: ApiResult<unknown>, success: string): boolean {
    if (r.ok) {
      report("sage", success);
      router.refresh();
      return true;
    }
    if (r.status === 401) {
      window.location.assign("/connexion?etat=session-expiree");
      return false;
    }
    report(r.problem?.code === "version_conflict" ? "ochre" : "danger", failure(r));
    return false;
  }

  return (
    <section className="card stack" aria-labelledby="mem-h">
      <h2 id="mem-h">Adultes du foyer</h2>
      <p className="small muted">Chaque adulte utilise son propre compte. Un aidant ne voit que les profils confiés explicitement ; par défaut, aucun.</p>
      {outcome ? (
        <div ref={statusRef} tabIndex={-1}>
          <Notice tone={outcome.tone} icon={outcome.tone === "sage" ? "checkCircle" : "alert"} role={outcome.tone === "sage" ? "status" : "alert"}>
            <p>{outcome.text}</p>
            {outcome.tone === "ochre" ? (
              <div className="row">
                <button type="button" className="btn btn-secondary" onClick={() => window.location.reload()}>
                  Recharger la page
                </button>
              </div>
            ) : null}
          </Notice>
        </div>
      ) : null}
      <ul className="member-list">
        {members.map((m) => (
          <li key={m.membershipId} className="member-row">
            <span className="member-avatar" aria-hidden="true">
              <Icon name="user" />
            </span>
            <div>
              <strong>
                {m.email}
                {m.isMe ? " (vous)" : ""}
              </strong>
              <p className="small muted">{m.role === "owner" ? "Propriétaire du foyer : tous les profils" : `Aidant·e depuis le ${m.sinceLabel}`}</p>
              {m.role === "caregiver" && m.grants !== null ? (
                <div className="grant-list">
                  {m.grants.length > 0 ? (
                    m.grants.map((g) => (
                      <span key={g.childId} className="tag">
                        {g.name} · {PERMISSION_SHORT[g.permission]}
                      </span>
                    ))
                  ) : (
                    <span className="tag tag-outline">Aucun profil confié</span>
                  )}
                </div>
              ) : null}
            </div>
            <div className="row">
              {isOwner && m.role === "caregiver" && m.version !== null ? (
                <>
                  <GrantsEditor householdId={householdId} member={m} kids={kids} onDone={handle} />
                  <RemoveMember householdId={householdId} member={m} onDone={handle} />
                </>
              ) : null}
              {!isOwner && m.isMe ? <LeaveHousehold householdId={householdId} onFailure={(r) => handle(r, "")} /> : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Done = (r: ApiResult<unknown>, success: string) => boolean;

function GrantsEditor({ householdId, member, kids, onDone }: { householdId: string; member: MemberRowData; kids: KidOption[]; onDone: Done }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const current = new Map((member.grants ?? []).map((g) => [g.childId, g.permission]));
  // Active children, plus an archived child only when this adult still has access to it
  // (so that saving never drops an existing access silently).
  const shown = kids.filter((k) => !k.archived || current.has(k.id));
  const initial = () => Object.fromEntries(shown.map((k) => [k.id, current.get(k.id) ?? "none"])) as Record<string, GrantPermission | "none">;
  const [choice, setChoice] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const grants = Object.entries(choice)
      .filter(([, p]) => p !== "none")
      .map(([childId, permission]) => ({ childId, permission }));
    const r = await sendJson("PUT", `/api/v1/households/${householdId}/members/${member.membershipId}/grants`, { grants, expectedVersion: member.version });
    setBusy(false);
    if (r.ok) {
      dialogRef.current?.close();
      onDone(r, `Accès de ${member.email} mis à jour. Le changement compte dès sa prochaine action.`);
      return;
    }
    if (r.status === 401 || r.problem?.code === "version_conflict") {
      dialogRef.current?.close();
      onDone(r, "");
      return;
    }
    setError(failure(r));
  }

  const id = `gr-${member.membershipId}`;
  return (
    <>
      <button
        ref={openerRef}
        type="button"
        className="btn btn-secondary"
        onClick={() => {
          setChoice(initial());
          setError(null);
          dialogRef.current?.showModal();
        }}
      >
        <Icon name="key" />
        Modifier les accès<span className="sr-only"> de {member.email}</span>
      </button>
      <dialog ref={dialogRef} className="dialog dialog-wide" aria-labelledby={`${id}-title`} onClose={() => openerRef.current?.focus()}>
        <ClientForm className="dialog-body" noValidate onSubmit={(e) => void onSubmit(e)}>
          <h2 id={`${id}-title`} tabIndex={-1} autoFocus>
            Accès de {member.email}
          </h2>
          {error ? (
            <p className="field-error" role="alert">
              <Icon name="alert" />
              <span>{error}</span>
            </p>
          ) : null}
          {shown.length === 0 ? <p className="muted">Ce foyer n’a encore aucun profil d’enfant.</p> : null}
          {shown.map((k) => (
            <fieldset key={k.id} className="field grant-fieldset">
              <legend className="legend">
                {k.name} · {k.levelLabel}
                {k.archived ? " (profil archivé)" : ""}
              </legend>
              <div className="choices">
                {(["none", "read", "record"] as const).map((p) => (
                  <label className="choice" key={p}>
                    <input
                      type="radio"
                      name={`${id}-${k.id}`}
                      value={p}
                      checked={choice[k.id] === p}
                      disabled={busy || (k.archived && p !== "none" && current.get(k.id) !== p)}
                      onChange={() => setChoice((c) => ({ ...c, [k.id]: p }))}
                    />
                    <span>{p === "none" ? "Aucun accès" : p === "read" ? "Lecture" : "Lecture et saisie"}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <p className="small muted">
            Retirer un accès prend effet à la prochaine action de cette personne. « Lecture et saisie » prépare l’enregistrement des séances et des
            observations, qui arrivera avec les séances du jour : pour l’instant, les deux accès permettent de consulter le profil.
          </p>
          <div className="dialog-actions">
            <button type="button" className="btn btn-quiet" onClick={() => dialogRef.current?.close()} disabled={busy}>
              Annuler
            </button>
            <Button type="submit" loading={busy} loadingLabel="Enregistrement…">
              Enregistrer les accès
            </Button>
          </div>
        </ClientForm>
      </dialog>
    </>
  );
}

function RemoveMember({ householdId, member, onDone }: { householdId: string; member: MemberRowData; onDone: Done }) {
  const [busy, setBusy] = useState(false);
  return (
    <ConfirmDialog
      id={`rm-${member.membershipId}`}
      openerLabel={
        <>
          Retirer<span className="sr-only"> {member.email} du foyer</span>
        </>
      }
      title={`Retirer ${member.email} du foyer ?`}
      confirmLabel="Retirer"
      busyLabel="Retrait…"
      busy={busy}
      danger
      onConfirm={(close) => {
        setBusy(true);
        void sendJson("DELETE", `/api/v1/households/${householdId}/members/${member.membershipId}`, { expectedVersion: member.version }).then((r) => {
          setBusy(false);
          close();
          onDone(r, `${member.email} ne fait plus partie du foyer. Ses accès sont retirés.`);
        });
      }}
    >
      <ul className="list-dots">
        <li>Ses accès sont retirés immédiatement, dès sa prochaine action.</li>
        <li>Son compte n’est pas supprimé ; vous pourrez l’inviter de nouveau.</li>
      </ul>
    </ConfirmDialog>
  );
}

function LeaveHousehold({ householdId, onFailure }: { householdId: string; onFailure: (r: ApiResult<unknown>) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <ConfirmDialog
      id="leave"
      openerClassName="btn btn-secondary"
      openerLabel={
        <>
          <Icon name="logout" />
          Quitter ce foyer
        </>
      }
      title="Quitter ce foyer ?"
      confirmLabel="Quitter le foyer"
      busyLabel="Départ…"
      busy={busy}
      danger
      onConfirm={(close) => {
        setBusy(true);
        void sendJson("POST", `/api/v1/households/${householdId}/members/me/leave`, {}).then((r) => {
          if (r.ok) {
            // Full navigation: nothing of this household stays in memory.
            window.location.assign("/app");
            return;
          }
          setBusy(false);
          close();
          onFailure(r);
        });
      }}
    >
      <p>Vous ne verrez plus les profils qui vous étaient confiés dans ce foyer. Le propriétaire pourra vous inviter de nouveau.</p>
    </ConfirmDialog>
  );
}
