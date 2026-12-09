"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { postJson } from "./api";
import { ClientForm } from "./ClientForm";
import { useFocusOnReveal } from "./useFocusOnReveal";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { HOUSEHOLD_NAME_MAX, type HouseholdCreated } from "@/shared/contracts/households";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";
import { familyHref } from "@/shared/links";

/**
 * Creates the initial household (POST /api/v1/households). One Idempotency-Key per form
 * instance: a retry after a network error replays the same creation instead of
 * creating a second household. The key lives in memory only.
 */
export function OnboardingForm({ childrenHref = "/app" }: { childrenHref?: "/app" | "/app/enfants" } = {}) {
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<HouseholdCreated | null>(null);
  const [key] = useState(() => crypto.randomUUID());
  const headingRef = useFocusOnReveal<HTMLHeadingElement>(done !== null, true);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setAttempt((a) => a + 1);
    if (Array.from(name.trim()).length > HOUSEHOLD_NAME_MAX) {
      setErrors([{ field: "onb-hh", message: `Le nom du foyer ne doit pas dépasser ${HOUSEHOLD_NAME_MAX} caractères.` }]);
      return;
    }
    setErrors([]);
    setBusy(true);
    const r = await postJson<HouseholdCreated>("/api/v1/households", { displayName: name.trim() || null }, { "Idempotency-Key": key });
    if (r.ok) {
      setBusy(false);
      setDone(r.data ?? { id: "", role: "owner", version: 0 });
      return;
    }
    if (r.problem?.code === "initial_household_exists") {
      window.location.assign("/app");
      return;
    }
    setBusy(false);
    if (r.status === 401) {
      window.location.assign("/connexion?etat=session-expiree");
      return;
    }
    const code = r.problem?.code;
    const message = r.network
      ? NETWORK_ERROR
      : code === "validation_failed"
        ? "Ce nom ne peut pas être utilisé. Choisissez un nom plus court, sans caractères spéciaux invisibles."
        : messageFor(code);
    setErrors([{ field: "onb-hh", message }]);
  }

  const steps = (
    <ol className="steps-nav onboarding-steps" aria-label="Étapes">
      <li aria-current={done ? undefined : "step"}>Votre foyer</li>
      <li aria-current={done ? "step" : undefined}>C’est prêt</li>
    </ol>
  );

  if (done) {
    return (
      <div className="card stack">
        {steps}
        <h2 ref={headingRef} tabIndex={-1}>
          Votre foyer est prêt
        </h2>
        <p className="muted">Vous en êtes propriétaire. Il est privé : personne d’autre ne peut le voir.</p>
        {/* TEKA-V2-P07B: the next step is the first child (its class, then its games); « Mes enfants » stays available. */}
        <p>Prochaine étape : ajoutez votre enfant et choisissez sa classe.</p>
        <div className="row">
          <Link className="btn btn-primary btn-lg" href={familyHref("/app/enfants/ajouter", done.id || null)}>
            <Icon name="plus" /> Ajouter mon premier enfant
          </Link>
          {/* TEKA-V2-P07D: « Mes enfants » is /app in V1 but /app/enfants for a V2 household (/app opens « Qui joue ? »). */}
          <Link className="btn btn-secondary" href={familyHref(childrenHref, done.id || null)}>
            Aller à Mes enfants
          </Link>
        </div>
      </div>
    );
  }

  return (
    <ClientForm className="card stack" noValidate onSubmit={(e) => void onSubmit(e)}>
      {steps}
      <ErrorSummary id="onb-sum" errors={errors} attempt={attempt} />
      <h2>Créer l’espace de votre famille</h2>
      <p className="muted">Votre foyer est privé. Vous en êtes propriétaire : vous gérerez les profils des enfants et, plus tard, les adultes invités.</p>
      <TextField
        id="onb-hh"
        label="Nom du foyer (facultatif)"
        hint="Visible seulement par les membres. Exemple : « Notre famille »."
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={fieldError(errors, "onb-hh")}
        disabled={busy}
        autoComplete="off"
      />
      <Button type="submit" size="lg" loading={busy} loadingLabel="Création du foyer…">
        Créer mon foyer
      </Button>
      <p className="small muted">
        <Icon name="info" /> Vous ajouterez ensuite les profils de vos enfants, depuis « Mes enfants ».
      </p>
    </ClientForm>
  );
}
