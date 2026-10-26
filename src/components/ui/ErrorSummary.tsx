"use client";

import { useEffect, useRef } from "react";

export type FormError = { field: string; message: string };

/**
 * One error summary per form (role=alert), focused after each failed submit, with links
 * that move focus to the related field. `attempt` changes on every submit.
 */
export function ErrorSummary({ id, errors, attempt }: { id: string; errors: FormError[]; attempt: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (errors.length > 0) ref.current?.focus();
  }, [attempt, errors.length]);
  if (errors.length === 0) return null;
  return (
    <div className="error-summary" tabIndex={-1} id={id} role="alert" ref={ref} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{errors.length > 1 ? `Vérifiez ces ${errors.length} points` : "Vérifiez ce point"}</h2>
      <ul>
        {errors.map((e) => (
          <li key={`${e.field}:${e.message}`}>
            <a
              href={`#${e.field}`}
              onClick={(ev) => {
                ev.preventDefault();
                document.getElementById(e.field)?.focus();
              }}
            >
              {e.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function fieldError(errors: FormError[], field: string): string | undefined {
  return errors.find((e) => e.field === field)?.message;
}
