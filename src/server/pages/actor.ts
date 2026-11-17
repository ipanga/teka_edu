/**
 * Server-side actor resolution for pages (React Server Components). RSC renders cannot
 * write cookies, so session refresh is disabled here; src/proxy.ts refreshes the session
 * cookie (sliding 14 days) on protected navigations where Set-Cookie is possible.
 *
 * Household data is read only inside withPageContext: one request-context transaction
 * (src/server/db/context.ts), closed before the page renders.
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { loadActor, resolveIdentity, type Actor, type IdentityResolution } from "../actor/actor";
import { getAuth } from "../auth/instance";
import { getDb } from "../db/client";
import { withRequestContext, type ContextTx } from "../db/context";

export async function getPageResolution(): Promise<IdentityResolution> {
  const h = new Headers(await headers());
  const { resolution } = await resolveIdentity(getAuth(), getDb(), h, { refresh: false });
  return resolution;
}

/**
 * Admin remediation (integration review): the PUBLIC pages' signed-in status (header link only), mode "public_status".
 * It never counts as staff activity (no teka_last_activity_at touch) and never deletes an idle-only expired session,
 * so viewing /connexion, the landing or any other public page cannot extend or end the 30 min idle window. The pinned
 * library getSession it starts with may still remove a session already past its absolute expiry (accepted cleanup; see
 * ResolveOptions.mode). Not an authorisation (protected pages use getPageResolution / the editorial guard, which
 * check and touch).
 */
export async function getPublicSignInStatus(): Promise<{ signedIn: boolean }> {
  const h = new Headers(await headers());
  const { resolution } = await resolveIdentity(getAuth(), getDb(), h, { refresh: false, mode: "public_status" });
  return { signedIn: resolution.kind === "identity" };
}

function redirectFor(code: string): never {
  if (code === "unauthenticated") redirect("/connexion?etat=connexion-requise");
  if (code === "session_expired") redirect("/connexion?etat=session-expiree");
  if (code === "staff_access_disabled" || code === "mfa_required") redirect("/connexion?etat=acces-personnel");
  if (code === "email_unverified") redirect("/connexion?etat=non-verifie");
  redirect("/connexion?etat=suspendu");
}

/**
 * For /app and /bienvenue: a usable family session, otherwise a redirect. `load` runs in
 * the request-context transaction with the actor re-validated by PostgreSQL; its result
 * is returned after the transaction has committed.
 */
export async function withPageContext<T>(load: (actor: Actor, tx: ContextTx) => Promise<T>): Promise<{ actor: Actor; data: T }> {
  const r = await getPageResolution();
  if (r.kind === "denied") redirectFor(r.code);
  const identity = r.identity;
  const out = await withRequestContext(getDb(), identity, async (tx) => {
    const a = await loadActor(tx, identity);
    if (a.kind === "denied") return { kind: "denied", code: a.code } as const;
    return { kind: "ok", actor: a.actor, data: await load(a.actor, tx) } as const;
  });
  if (out.kind === "denied") redirectFor(out.code);
  return { actor: out.actor, data: out.data };
}

export async function requireFamilyActor(): Promise<Actor> {
  return (await withPageContext(() => Promise.resolve(null))).actor;
}
