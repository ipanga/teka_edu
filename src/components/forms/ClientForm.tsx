"use client";

import type { ComponentProps } from "react";
import { useClientReady } from "./useClientReady";

type Props = Omit<ComponentProps<"form">, "method" | "action">;

/**
 * The form element of every client-side mutation form (Phase 3D readiness correction). Its
 * submit handler only exists once React has hydrated the page, so until then:
 * - every control sits in a native disabled fieldset: nothing can be typed, chosen or submitted
 *   into the server-rendered HTML, so no input is lost and no submit bypasses the handler
 *   (Playwright's actionability waits for the enabled controls; a person sees them a moment later);
 * - the native fallback is an explicit POST: even a submit the browser would start without the
 *   handler never puts a field (a password) into the URL query.
 * The fieldset adds no box (`.form-fields`) and no group semantics (role "none"): layout, focus
 * order and the busy / error / disabled behaviour of each form are unchanged.
 */
export function ClientForm({ children, ...form }: Props) {
  const ready = useClientReady();
  return (
    <form {...form} method="post">
      <fieldset className="form-fields" role="none" disabled={!ready}>
        {children}
      </fieldset>
    </form>
  );
}
