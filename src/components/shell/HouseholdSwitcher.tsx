"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { postJson } from "@/components/forms/api";
import { useClientReady } from "@/components/forms/useClientReady";
import { familyHref } from "@/shared/links";

type Props = { households: { id: string; label: string }[]; current: string };

/**
 * Top-bar household switcher (Phase 2B: a DISPLAY context only). Explicit, acknowledged
 * flow (correction R44): the choice is sent to POST /api/v1/display-household, which
 * checks the membership and stores the non-authoritative display cookie (the default for a
 * plain entry such as after sign-in); ONLY once that is acknowledged does a full
 * navigation open « Mes enfants » of the chosen household (the link names it, so the page
 * does not depend on the cookie), clearing every in-memory state of the previous
 * household. A failure leaves the page, its household and the cookie as they were and says
 * so. While a request is pending the control is disabled, and so it is in the server HTML
 * until React has hydrated it: a choice made before its handler exists would be lost silently
 * while the page stays on the previous household (Phase 3D readiness correction).
 *
 * A stale answer never wins: one switcher instance lives per page location (keyed below,
 * so a client-side navigation gives a fresh one), an answer arriving after its instance
 * left the page is ignored, and only the answer to the LATEST choice is acted upon - an
 * old or retried request can never pull a later page back to another household (found by
 * the R44 runtime test: Next's soft navigation used to keep the old instance alive).
 */
export function HouseholdSwitcher(props: Props) {
  const pathname = usePathname();
  const search = useSearchParams();
  return <Switcher key={`${pathname}?${search.toString()}`} {...props} />;
}

function Switcher({ households, current }: Props) {
  const [value, setValue] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const ready = useClientReady();
  const latest = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function choose(id: string) {
    if (id === current) return;
    const seq = ++latest.current;
    setValue(id);
    setBusy(true);
    setError(false);
    const r = await postJson<{ householdId: string }>("/api/v1/display-household", { householdId: id });
    if (!alive.current || seq !== latest.current) return; // left the page, or superseded
    if (r.ok && r.data.householdId === id) {
      window.location.assign(familyHref("/app", id));
      return;
    }
    setBusy(false);
    setValue(current);
    setError(true);
  }

  return (
    <span className="row">
      <label className="sr-only" htmlFor="hh-switch">
        Foyer affiché
      </label>
      <select id="hh-switch" className="fam-top-sel" value={value} disabled={busy || !ready} aria-busy={busy || undefined} onChange={(e) => void choose(e.target.value)}>
        {households.map((h) => (
          <option key={h.id} value={h.id}>
            {h.label}
          </option>
        ))}
      </select>
      {busy ? (
        <span className="sr-only" role="status">
          Changement de foyer en cours…
        </span>
      ) : null}
      {error ? (
        <span className="small" role="alert">
          Le changement de foyer n’a pas abouti. Le foyer affiché n’a pas changé ; réessayez.
        </span>
      ) : null}
    </span>
  );
}
