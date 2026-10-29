"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { postJson } from "@/components/forms/api";
import { ClientForm } from "@/components/forms/ClientForm";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { invitationCreatedResponse, PERMISSION_LABEL, type GrantPermission } from "@/shared/contracts/invitations";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";
import type { KidOption } from "./types";

type Sent = { email: string; delivered: boolean; tick: number } | null;

const EMAIL_CODES = new Set(["self_invitation", "already_member", "invitation_pending"]);

/**
 * « Inviter un adulte » (owner only; the server decides again). The invited adult will use
 * their OWN account with this address, verified; there is no shared password. Per child:
 * no access (the default, nothing pre-selected), read, or read + record. One
 * Idempotency-Key per form instance: a retry after a network error replays the same
 * invitation (and never sends a second e-mail); a success starts a new form.
 */
export function InviteForm({ householdId, kids }: { householdId: string; kids: KidOption[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [perms, setPerms] = useState<Record<string, GrantPermission | "none">>(() => Object.fromEntries(kids.map((k) => [k.id, "none"])));
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [sent, setSent] = useState<Sent>(null);
  const sentRef = useRef<HTMLDivElement>(null);
  const tick = sent?.tick ?? 0;
  useEffect(() => {
    if (tick > 0) sentRef.current?.focus();
  }, [tick]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setAttempt((a) => a + 1);
    const clean = email.trim().toLowerCase();
    if (!clean || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) {
      setErrors([{ field: "inv-email", message: "Saisissez l’adresse e-mail de la personne à inviter." }]);
      return;
    }
    setErrors([]);
    setBusy(true);
    const grants = Object.entries(perms)
      .filter(([, p]) => p !== "none")
      .map(([childId, permission]) => ({ childId, permission }));
    const r = await postJson(`/api/v1/households/${householdId}/invitations`, { email: clean, grants }, { "Idempotency-Key": key }, invitationCreatedResponse);
    setBusy(false);
    if (r.ok) {
      setSent((s) => ({ email: clean, delivered: r.data.emailDelivery !== "failed", tick: (s?.tick ?? 0) + 1 }));
      setEmail("");
      setPerms(Object.fromEntries(kids.map((k) => [k.id, "none"])));
      setKey(crypto.randomUUID());
      router.refresh();
      return;
    }
    if (r.status === 401) {
      window.location.assign("/connexion?etat=session-expiree");
      return;
    }
    const code = r.problem?.code;
    if (code && EMAIL_CODES.has(code)) setErrors([{ field: "inv-email", message: messageFor(code) }]);
    else if (code === "validation_failed" && r.problem?.errors?.some((x) => x.field === "email"))
      setErrors([{ field: "inv-email", message: "Cette adresse e-mail n’est pas valide." }]);
    else if (code === "not_found" || code === "child_archived")
      setErrors([{ field: "inv-email", message: "Un des profils choisis n’est plus disponible (archivé ou retiré). Rechargez la page puis réessayez." }]);
    else setErrors([{ field: "inv-email", message: r.network ? NETWORK_ERROR : messageFor(code) }]);
  }

  return (
    <section className="card stack" aria-labelledby="inv-h">
      <h2 id="inv-h">Inviter un adulte</h2>
      <p className="small muted">
        Un autre parent, un grand-parent ou une personne qui garde les enfants peut vous aider avec son propre compte. Vous choisissez les profils
        qu’elle peut voir : par défaut, aucun.
      </p>
      {sent ? (
        <div ref={sentRef} tabIndex={-1}>
          {sent.delivered ? (
            <Notice tone="sage" icon="checkCircle" role="status">
              <p>
                Invitation envoyée à <strong>{sent.email}</strong>. Elle est valable 7 jours et ne s’ouvre qu’avec cette adresse, confirmée.
              </p>
            </Notice>
          ) : (
            <Notice tone="ochre" icon="alert" role="alert">
              <p>
                L’invitation pour <strong>{sent.email}</strong> est créée, mais l’envoi de l’e-mail n’a pas été confirmé : il est peut-être parti, peut-être
                pas. Elle ne s’ouvre de toute façon qu’avec cette adresse, confirmée. Par prudence, annulez-la dans la liste des invitations, puis invitez de
                nouveau.
              </p>
            </Notice>
          )}
        </div>
      ) : null}
      <ClientForm className="stack" noValidate onSubmit={(e) => void onSubmit(e)}>
        <ErrorSummary id="inv-sum" errors={errors} attempt={attempt} />
        <TextField
          id="inv-email"
          label="Adresse e-mail de la personne"
          hint="Elle devra se connecter avec cette adresse, confirmée, pour accepter."
          type="email"
          inputMode="email"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldError(errors, "inv-email")}
          disabled={busy}
        />
        <div className="stack">
          <p className="legend">Profils confiés</p>
          <p className="hint">Aucun n’est confié par défaut. Choisissez pour chaque enfant.</p>
          {kids.length === 0 ? <p className="muted">Ce foyer n’a encore aucun profil d’enfant : vous pourrez confier des profils plus tard.</p> : null}
          {kids.map((k) => (
            <fieldset key={k.id} className="field grant-fieldset">
              <legend className="legend">
                {k.name} · {k.levelLabel}
              </legend>
              <div className="choices">
                {(["none", "read", "record"] as const).map((p) => (
                  <label className="choice" key={p}>
                    <input type="radio" name={`inv-${k.id}`} value={p} checked={perms[k.id] === p} disabled={busy} onChange={() => setPerms((c) => ({ ...c, [k.id]: p }))} />
                    <span>{p === "none" ? "Aucun accès" : PERMISSION_LABEL[p]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        <Notice tone="sage" icon="info" role="note">
          <p>
            Un aidant ne peut ni modifier les profils, ni changer un niveau, ni archiver, ni inviter. « Lire et enregistrer séances et
            observations » prépare l’enregistrement des séances, qui arrivera avec les séances du jour : pour l’instant, les deux accès permettent
            seulement de consulter le profil.
          </p>
        </Notice>
        <div className="row">
          <Button type="submit" loading={busy} loadingLabel="Envoi de l’invitation…">
            <Icon name="mail" />
            Envoyer l’invitation
          </Button>
        </div>
      </ClientForm>
    </section>
  );
}
