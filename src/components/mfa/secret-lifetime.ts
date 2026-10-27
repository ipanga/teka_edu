"use client";

import { useEffect, useMemo, useRef } from "react";

/**
 * One-time MFA material (setup key, QR, recovery codes) lives ONLY in this page's memory:
 * never in storage, a URL, a server-rendered prop or a log.
 *
 * The page's "secret lifetime" ends when it is hidden for navigation or the back/forward
 * cache (pagehide), when it is shown again from that cache (pageshow, persisted), when the
 * component unmounts (route change) and when the adult abandons the step (`end()`). Each
 * end runs `clear` AND starts a new lifetime: an answer to a request sent during an earlier
 * lifetime (`begin()` before sending, `current(token)` on arrival) must never put one-time
 * material back on the page, even when it arrives after the page was shown again.
 * Switching to another application (visibility change) does NOT end it: the adult may be
 * copying the key into an authenticator on the same phone.
 */
export type SecretLifetime = {
  /** Token of the current lifetime, taken just before a request that may return one-time material. */
  begin: () => number;
  /** Whether an answer for `token` may still be shown. */
  current: (token: number) => boolean;
  /** Ends the lifetime now (abandonment): clears and invalidates pending answers. */
  end: () => void;
};

export function useSecretLifetime(clear: () => void): SecretLifetime {
  const latest = useRef(clear);
  const epoch = useRef(0);
  useEffect(() => {
    latest.current = clear;
  });
  const lifetime = useMemo<SecretLifetime>(
    () => ({
      begin: () => epoch.current,
      current: (token) => token === epoch.current,
      end: () => {
        epoch.current += 1;
        latest.current();
      },
    }),
    [],
  );
  useEffect(() => {
    const onHide = () => lifetime.end();
    // A page restored from the back/forward cache may have been frozen before the clearing
    // render, or may receive a pending answer later: end the lifetime again on restore.
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) lifetime.end();
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      lifetime.end();
    };
  }, [lifetime]);
  return lifetime;
}
