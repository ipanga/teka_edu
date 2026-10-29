"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * Phase 3D.3 (Root finding D3-REPLAY-AFTER-ACCOUNT-SWITCH): the adult the editorial page was
 * rendered for, as PostgreSQL validated it for that page request (src/server/pages/editorial.ts).
 * Held in memory by the page only and never rendered (no header, print, URL or storage): each
 * editorial request freezes it and sends it to the server, which refuses a request prepared for
 * another adult than the one now signed in. It can only refuse; the server never trusts it to
 * choose an actor or a role.
 */
const EditorialActor = createContext<string | null>(null);

export function EditorialActorScope({ actor, children }: { actor: string; children: ReactNode }) {
  return <EditorialActor.Provider value={actor}>{children}</EditorialActor.Provider>;
}

/** The page's adult; an editorial form outside EditorialShell is a programming error. */
export function useEditorialActor(): string {
  const actor = useContext(EditorialActor);
  if (!actor) throw new Error("editorial form rendered outside its EditorialShell");
  return actor;
}
