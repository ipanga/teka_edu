"use client";

import type { ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import { CLASS_LABEL_FR } from "@/shared/class-labels";

function describedBy(...ids: (string | undefined)[]): string | undefined {
  const v = ids.filter(Boolean).join(" ");
  return v || undefined;
}

function ErrorText({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p className="field-error" id={id}>
      <Icon name="alert" />
      <span>{message}</span>
    </p>
  );
}

/** A labelled multi-line text whose value is used EXACTLY as typed (no trim, no rewrite). */
export function TextArea({
  id,
  label,
  hint,
  error,
  value,
  onChange,
  disabled,
  rows = 4,
  maxLength,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  rows?: number;
  maxLength?: number;
}) {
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
      <textarea
        className="textarea"
        id={id}
        rows={rows}
        value={value}
        maxLength={maxLength}
        disabled={disabled}
        spellCheck
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hintId, errId)}
      />
      <ErrorText id={`${id}-err`} message={error} />
    </div>
  );
}

export function SelectField({
  id,
  label,
  hint,
  error,
  value,
  onChange,
  options,
  disabled,
  placeholder,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
  placeholder?: string;
}) {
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
      <select
        className="select"
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hintId, errId)}
      >
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ErrorText id={`${id}-err`} message={error} />
    </div>
  );
}

/** A set of lessons to choose (subset decision, withdrawal, restore), grouped by level. */
export function LessonChoices({
  id,
  legend,
  lessons,
  chosen,
  onChange,
  disabled,
  error,
}: {
  id: string;
  legend: string;
  lessons: { level: "PS" | "GS"; date: string; label: string }[];
  chosen: Set<string>;
  onChange: (next: Set<string>) => void;
  disabled?: boolean;
  error?: string;
}) {
  const key = (l: { level: string; date: string }) => `${l.level}:${l.date}`;
  const levels = (["PS", "GS"] as const).filter((lv) => lessons.some((l) => l.level === lv));
  const errId = error ? `${id}-err` : undefined;
  return (
    <fieldset className="stack" id={id} tabIndex={-1} aria-describedby={errId}>
      <legend className="legend">{legend}</legend>
      {levels.map((lv) => {
        const own = lessons.filter((l) => l.level === lv);
        const all = own.every((l) => chosen.has(key(l)));
        return (
          <div className="stack" key={lv}>
            <div className="row">
              <span className="tag">{CLASS_LABEL_FR[lv]}</span>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                disabled={disabled}
                onClick={() => {
                  const next = new Set(chosen);
                  for (const l of own) {
                    if (all) next.delete(key(l));
                    else next.add(key(l));
                  }
                  onChange(next);
                }}
              >
                {all ? `Tout décocher (${lv})` : `Tout cocher (${lv})`}
              </button>
            </div>
            <div className="choices ed-choices">
              {own.map((l) => (
                <label className="choice" key={key(l)}>
                  <input
                    type="checkbox"
                    checked={chosen.has(key(l))}
                    disabled={disabled}
                    onChange={(e) => {
                      const next = new Set(chosen);
                      if (e.target.checked) next.add(key(l));
                      else next.delete(key(l));
                      onChange(next);
                    }}
                  />
                  <span>{l.label}</span>
                </label>
              ))}
            </div>
          </div>
        );
      })}
      <ErrorText id={`${id}-err`} message={error} />
    </fieldset>
  );
}

export { lessonRefs } from "@/shared/illustrations";
