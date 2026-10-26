"use client";

import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { passwordChecklist, PASSWORD_MAX_CODE_POINTS } from "@/shared/password-policy";
import { Icon } from "./Icon";

function describedBy(...ids: (string | undefined)[]): string | undefined {
  const v = ids.filter(Boolean).join(" ");
  return v || undefined;
}

function FieldErrorText({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p className="field-error" id={id}>
      <Icon name="alert" />
      <span>{message}</span>
    </p>
  );
}

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
};

export function TextField({ id, label, hint, error, ...input }: TextFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint ? (
        <span className="hint" id={hintId}>
          {hint}
        </span>
      ) : null}
      <input className="input" id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy(hintId, errId)} {...input} />
      <FieldErrorText id={`${id}-err`} message={error} />
    </div>
  );
}

type PasswordFieldProps = {
  id: string;
  label: string;
  autoComplete: "new-password" | "current-password";
  value: string;
  onChange: (value: string) => void;
  error?: string;
  /** Shows the policy hint and the live requirement list (registration / reset). */
  withRequirements?: boolean;
  email?: string;
  disabled?: boolean;
};

export function PasswordField({ id, label, autoComplete, value, onChange, error, withRequirements, email, disabled }: PasswordFieldProps) {
  const [shown, setShown] = useState(false);
  const hintId = withRequirements ? `${id}-hint` : undefined;
  const reqId = withRequirements ? `${id}-reqs` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const c = passwordChecklist(value, email);
  const req = (ok: boolean, text: string) => (
    <li className={ok ? "ok" : undefined}>
      <Icon name={ok ? "checkCircle" : "info"} />
      <span>
        {text}
        <span className="sr-only">{ok ? " : respecté" : " : pas encore respecté"}</span>
      </span>
    </li>
  );
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {withRequirements ? (
        <span className="hint" id={hintId}>
          Au moins 15 caractères. Une phrase facile à retenir convient très bien ; le collage et les gestionnaires de mots de passe sont acceptés.
        </span>
      ) : null}
      <div className="pw-wrap">
        <input
          className="input"
          id={id}
          name={id}
          type={shown ? "text" : "password"}
          autoComplete={autoComplete}
          spellCheck={false}
          autoCapitalize="none"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(hintId, reqId, errId)}
          // Generous native limit: the policy counts Unicode code points (max 128).
          maxLength={PASSWORD_MAX_CODE_POINTS * 2}
        />
        <button
          type="button"
          className="btn btn-secondary"
          aria-pressed={shown}
          aria-controls={id}
          onClick={() => setShown((s) => !s)}
          disabled={disabled}
        >
          {shown ? "Masquer" : "Afficher"}
          <span className="sr-only"> le mot de passe</span>
        </button>
      </div>
      {withRequirements ? (
        <ul className="req-list" id={reqId}>
          {req(c.min, "15 caractères minimum")}
          {req(c.max, "128 caractères maximum")}
          {req(c.notBlank, "Pas uniquement des espaces")}
          {req(c.notCommon, "Pas un mot de passe courant, ni votre adresse e-mail")}
        </ul>
      ) : null}
      <FieldErrorText id={`${id}-err`} message={error} />
    </div>
  );
}

type ChoiceProps = {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
  disabled?: boolean;
  children: ReactNode;
};

export function CheckboxChoice({ id, checked, onChange, error, disabled, children }: ChoiceProps) {
  const errId = error ? `${id}-err` : undefined;
  return (
    <div className="field">
      <label className="choice">
        <input
          type="checkbox"
          id={id}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={error ? true : undefined}
          aria-describedby={errId}
        />
        <span>{children}</span>
      </label>
      <FieldErrorText id={`${id}-err`} message={error} />
    </div>
  );
}
