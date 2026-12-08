/**
 * TEKA-V2-P07C server-side authorisation of every /admin page (React Server Components). The proxy's decision is
 * repeated here and completed IN SQL, in the page's own request-context transaction, before anything is read:
 *   1. the explicit local console mode (src/server/admin/config.ts: TEKA_SUPERADMIN_CONSOLE=fixture with TEKA_ENV
 *      test / ci and a strictly disposable DATABASE_URL); "disabled" or a configuration error = the closed area;
 *   2. the identity (library session, status, verification, credential version, MFA staff session with its 8 h / 30 min
 *      limits: evaluateSession) and decideAdminArea (an unrevoked superadmin grant; editorial roles never suffice);
 *   3. PostgreSQL re-validates the request context (loadActor), then teka_superadmin.session_ok() (live session,
 *      password_totp, lifetimes, unrevoked superadmin grant, database class 'fictional_fixture', on SQL's own clock).
 * Only then does `load` run, with the same transaction. A closed page renders no console data.
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { loadActor, resolveIdentity, type Actor } from "../actor/actor";
import { adminConsoleModeOrClosed } from "../admin/config";
import { adminSessionOk } from "../admin/service";
import { getAuth } from "../auth/instance";
import { decideAdminArea } from "../authz/policy";
import { getDb } from "../db/client";
import { withRequestContext, type ContextTx } from "../db/context";

export type AdminPageCtx = { actor: Actor; tx: ContextTx };
export type AdminPage<T> = { kind: "closed" } | { kind: "ok"; actor: Actor; data: T };
export type AdminPageAccess<T> = AdminPage<T> | { kind: "redirect"; to: string };

function signInFor(code: string): string {
  if (code === "staff_access_disabled" || code === "mfa_required") return "/connexion?etat=acces-personnel";
  return "/connexion?etat=connexion-requise";
}

/** The whole page decision for the request `h` (its cookies); `load` runs only for an SQL-validated Superadmin. */
export async function adminPageAccess<T>(h: Headers, load: (c: AdminPageCtx) => Promise<T>): Promise<AdminPageAccess<T>> {
  const mode = adminConsoleModeOrClosed();
  const { resolution } = await resolveIdentity(getAuth(), getDb(), h, { refresh: false });
  const d = decideAdminArea(resolution, mode);
  if (!d.allow) return d.code === "unauthenticated" ? { kind: "redirect", to: signInFor("unauthenticated") } : { kind: "closed" };
  if (resolution.kind !== "identity" || mode === "disabled") return { kind: "closed" };
  const identity = resolution.identity;
  const out = await withRequestContext(getDb(), identity, async (tx) => {
    const a = await loadActor(tx, identity);
    if (a.kind === "denied") return { kind: "denied", code: a.code } as const;
    if (!(await adminSessionOk(tx))) return { kind: "closed" } as const;
    return { kind: "ok", actor: a.actor, data: await load({ actor: a.actor, tx }) } as const;
  });
  if (out.kind === "denied") return { kind: "redirect", to: signInFor(out.code) };
  return out;
}

/** For the pages: the request's own headers; a missing / expired session goes to sign-in. */
export async function withAdminPage<T>(load: (c: AdminPageCtx) => Promise<T>): Promise<AdminPage<T>> {
  const out = await adminPageAccess(new Headers(await headers()), load);
  if (out.kind === "redirect") redirect(out.to);
  return out;
}
