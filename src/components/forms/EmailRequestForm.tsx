"use client";

import { useState, type FormEvent } from "react";
import { postJson } from "./api";
import { ClientForm } from "./ClientForm";
import { useFocusOnReveal } from "./useFocusOnReveal";
import { Button } from "@/components/ui/Button";
import { ErrorSummary, fieldError, type FormError } from "@/components/ui/ErrorSummary";
import { TextField } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { messageFor, NETWORK_ERROR } from "@/shared/i18n/fr";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * E-mail-only request form (resend verification, request a password reset). The
 * confirmation is identical whether or not the address has an account.
 */
export function EmailRequestForm({
  id,
  endpoint,
  submitLabel,
  confirmation,
}: {
  id: string;
  endpoint: "/api/v1/auth/send-verification-email" | "/api/v1/auth/request-password-reset";
  submitLabel: string;
  confirmation: string;
}) {
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<FormError[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const doneRef = useFocusOnReveal<HTMLDivElement>(done);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = email.trim().toLowerCase();
    setAttempt((a) => a + 1);
    if (!EMAIL.test(clean)) {
      setErrors([{ field: `${id}-email`, message: "Saisissez une adresse e-mail valide." }]);
      return;
    }
    setErrors([]);
    setBusy(true);
    const r = await postJson(endpoint, { email: clean });
    setBusy(false);
    if (r.ok) {
      setDone(true);
      return;
    }
    setErrors([{ field: `${id}-email`, message: r.network ? NETWORK_ERROR : messageFor(r.problem?.code) }]);
  }

  if (done) {
    return (
      <div ref={doneRef} tabIndex={-1}>
        <Notice tone="sage" icon="mail" role="status">
          <p>{confirmation}</p>
        </Notice>
      </div>
    );
  }
  return (
    <ClientForm className="stack" noValidate onSubmit={(e) => void onSubmit(e)}>
      <ErrorSummary id={`${id}-sum`} errors={errors} attempt={attempt} />
      <TextField
        id={`${id}-email`}
        label="Adresse e-mail"
        type="email"
        autoComplete="email"
        inputMode="email"
        spellCheck={false}
        autoCapitalize="none"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={fieldError(errors, `${id}-email`)}
        disabled={busy}
      />
      <Button type="submit" size="lg" loading={busy} loadingLabel="Envoi…">
        {submitLabel}
      </Button>
    </ClientForm>
  );
}
