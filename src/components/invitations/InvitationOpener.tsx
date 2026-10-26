"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { postJson } from "@/components/forms/api";
import { StateCard } from "@/components/ui/StateCard";

type State = "working" | "invalid" | "network" | "error";

/**
 * /invitation/ouvrir#jeton=… - reads the token from the URL FRAGMENT once (the fragment is
 * never sent to a server, a log or a Referer), removes it from the address bar and the
 * history entry at once (history.replaceState), and hands it to POST
 * /api/v1/invitations/handoff, which keeps it in a private HttpOnly cookie. Then
 * /invitation replaces this page. The token is kept only in memory for a retry after a
 * network error; it is never written to web storage, rendered or logged. Guarded against
 * React's development double effect (one read, one request).
 */
export function InvitationOpener() {
  const started = useRef(false);
  const token = useRef<string | null>(null);
  const [state, setState] = useState<State>("working");

  async function handoff() {
    if (!token.current) {
      setState("invalid");
      return;
    }
    setState("working");
    const r = await postJson("/api/v1/invitations/handoff", { token: token.current });
    if (r.ok) {
      token.current = null;
      window.location.replace("/invitation");
      return;
    }
    if (r.network) {
      setState("network");
      return;
    }
    token.current = null;
    setState(r.status === 404 ? "invalid" : "error");
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const m = /^#jeton=([A-Za-z0-9_-]{1,128})$/.exec(window.location.hash);
    // The fragment leaves the address bar and the history entry before anything else.
    window.history.replaceState(null, "", window.location.pathname);
    token.current = m ? m[1]! : null;
    void handoff();
  }, []);

  if (state === "working") {
    return (
      <StateCard icon="mail" title="Ouverture de l’invitation…">
        <p role="status">Un instant : nous vérifions le lien.</p>
      </StateCard>
    );
  }
  if (state === "network") {
    return (
      <StateCard
        kind="warn"
        icon="alert"
        title="Connexion impossible pour le moment"
        actions={
          <button type="button" className="btn btn-primary" onClick={() => void handoff()}>
            Réessayer
          </button>
        }
      >
        <p>Vérifiez votre réseau puis réessayez.</p>
      </StateCard>
    );
  }
  return (
    <StateCard
      kind="bad"
      icon="ban"
      title="Lien d’invitation non valable"
      actions={
        <Link className="btn btn-secondary" href="/">
          Accueil
        </Link>
      }
    >
      <p>
        {state === "invalid"
          ? "Ce lien est incomplet, déjà utilisé ou n’existe pas. Copiez-le en entier depuis l’e-mail d’invitation."
          : "Un problème est survenu. Ouvrez de nouveau le lien reçu par e-mail."}
      </p>
    </StateCard>
  );
}
