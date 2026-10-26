"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { postJson, type ApiResult } from "@/components/forms/api";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { invitationCreatedResponse, PERMISSION_SHORT } from "@/shared/contracts/invitations";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";
import type { InvitationRowData } from "./types";

const PILL: Record<InvitationRowData["status"], [string, string]> = {
  pending: ["pill-info", "En attente"],
  accepted: ["pill-ok", "Acceptée"],
  revoked: ["pill-muted", "Annulée"],
  expired: ["pill-warn", "Expirée"],
};

type Outcome = { tone: "sage" | "ochre" | "danger"; text: string; tick: number } | null;

/**
 * The household's invitations (owner only): pending (cancel), accepted, revoked, expired
 * (resend = a NEW invitation for the same address and access; the old one stays expired).
 * States come from the server (an expired pending invitation is shown expired).
 */
export function InvitationList({ householdId, items }: { householdId: string; items: InvitationRowData[] }) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const tick = outcome?.tick ?? 0;
  useEffect(() => {
    if (tick > 0) statusRef.current?.focus();
  }, [tick]);
  const report = (tone: "sage" | "ochre" | "danger", text: string) => setOutcome((o) => ({ tone, text, tick: (o?.tick ?? 0) + 1 }));

  function handle(r: ApiResult<unknown>, success: string) {
    if (r.ok) {
      report("sage", success);
      router.refresh();
      return;
    }
    if (r.status === 401) {
      window.location.assign("/connexion?etat=session-expiree");
      return;
    }
    const code = r.problem?.code;
    if (code === "invitation_not_pending") {
      report("ochre", messageFor(code));
      router.refresh();
      return;
    }
    if (code === "child_archived" || code === "not_found") {
      report("danger", "Un des profils de cette invitation n’est plus disponible (archivé). Invitez de nouveau avec le formulaire ci-dessus.");
      return;
    }
    report("danger", r.network ? NETWORK_ERROR : messageFor(code));
  }

  return (
    <section className="card stack" aria-labelledby="invl-h">
      <h2 id="invl-h">Invitations</h2>
      {outcome ? (
        <div ref={statusRef} tabIndex={-1}>
          <Notice tone={outcome.tone} icon={outcome.tone === "sage" ? "checkCircle" : "alert"} role={outcome.tone === "sage" ? "status" : "alert"}>
            <p>{outcome.text}</p>
          </Notice>
        </div>
      ) : null}
      {items.length === 0 ? (
        <p className="muted">Aucune invitation pour l’instant.</p>
      ) : (
        <ul className="member-list">
          {items.map((i) => (
            <li key={i.id} className="member-row">
              <span className="member-avatar" aria-hidden="true">
                <Icon name="mail" />
              </span>
              <div>
                <strong>{i.email}</strong>
                <p className="small muted row">
                  <span className={`pill ${PILL[i.status][0]}`}>{PILL[i.status][1]}</span>
                  <span>{i.dateLabel}</span>
                </p>
                <div className="grant-list">
                  {i.grants.length > 0 ? (
                    i.grants.map((g) => (
                      <span key={g.childId} className="tag">
                        {g.name} · {PERMISSION_SHORT[g.permission]}
                      </span>
                    ))
                  ) : (
                    <span className="tag tag-outline">Aucun profil</span>
                  )}
                </div>
              </div>
              <div className="row">
                {i.status === "pending" ? <RevokeInvitation householdId={householdId} item={i} onDone={handle} /> : null}
                {i.status === "expired" ? <Resend householdId={householdId} item={i} onDone={handle} /> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type Done = (r: ApiResult<unknown>, success: string) => void;

function RevokeInvitation({ householdId, item, onDone }: { householdId: string; item: InvitationRowData; onDone: Done }) {
  const [busy, setBusy] = useState(false);
  return (
    <ConfirmDialog
      id={`rv-${item.id}`}
      openerLabel={
        <>
          Annuler l’invitation<span className="sr-only"> de {item.email}</span>
        </>
      }
      title={`Annuler l’invitation de ${item.email} ?`}
      confirmLabel="Annuler l’invitation"
      busyLabel="Annulation…"
      busy={busy}
      danger
      onConfirm={(close) => {
        setBusy(true);
        void postJson(`/api/v1/households/${householdId}/invitations/${item.id}/revoke`, {}).then((r) => {
          setBusy(false);
          close();
          onDone(r, `Invitation de ${item.email} annulée : le lien ne fonctionne plus.`);
        });
      }}
    >
      <p>Le lien envoyé ne fonctionnera plus. Aucun accès n’a été accordé. Vous pourrez inviter de nouveau cette adresse.</p>
    </ConfirmDialog>
  );
}

function Resend({ householdId, item, onDone }: { householdId: string; item: InvitationRowData; onDone: Done }) {
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => crypto.randomUUID());
  async function resend() {
    setBusy(true);
    const r = await postJson(
      `/api/v1/households/${householdId}/invitations`,
      { email: item.email, grants: item.grants.map((g) => ({ childId: g.childId, permission: g.permission })) },
      { "Idempotency-Key": key },
      invitationCreatedResponse,
    );
    setBusy(false);
    onDone(
      r,
      r.ok && r.data.emailDelivery === "failed"
        ? `Nouvelle invitation créée pour ${item.email}, mais l’envoi de l’e-mail n’a pas été confirmé : par prudence, annulez-la puis réessayez.`
        : `Nouvelle invitation envoyée à ${item.email} ; l’ancienne reste expirée.`,
    );
  }
  return (
    <button type="button" className="btn btn-secondary" onClick={() => void resend()} disabled={busy} aria-busy={busy || undefined}>
      {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="mail" />}
      {busy ? "Envoi…" : "Renvoyer"}
      <span className="sr-only"> une invitation à {item.email}</span>
    </button>
  );
}
