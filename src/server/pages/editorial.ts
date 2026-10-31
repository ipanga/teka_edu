/**
 * Phase 3D.3 server-side authorisation of every /pedagogie page (React Server Components). The
 * proxy's decision is repeated here and completed IN SQL, in the page's own request-context
 * transaction, before any editorial row is read:
 *   1. an explicit editorial mode (config.ts: fixture / canonical_rehearsal with TEKA_ENV test / ci
 *      and a strictly disposable DATABASE_URL; canonical_local with TEKA_ENV local, teka_dev and
 *      its confirmation); "disabled" or a configuration error = the closed area;
 *   2. the identity (library session, current status / verification / credential version, MFA
 *      staff session with its 8 h / 30 min limits: evaluateSession) and decideEditorialPage;
 *   3. PostgreSQL re-validates the request context (loadActor), then the database class (Phase 3E,
 *      purposeClass: it must be the mode's, re-read for THIS request) and teka_editorial_roles()
 *      (live session, password_totp, lifetimes, unrevoked grant, on SQL's fresh clock); a closed
 *      class or no editorial role = the closed area.
 * Only then does `load` run, with the same transaction and the SQL-validated roles. A closed or
 * refused page renders no editorial data. Mutations go through /api/v1/editorial/*, whose SQL
 * functions re-derive everything on their own.
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { loadActor, resolveIdentity, type Actor } from "../actor/actor";
import { getAuth } from "../auth/instance";
import { decideEditorialPage, type EditorialRoleName } from "../authz/policy";
import { getDb } from "../db/client";
import { withRequestContext, type ContextTx } from "../db/context";
import { editorialPageMode, expectedPurposeClass } from "../editorial/config";
import { editorialRoles, purposeClass } from "../editorial/service";
import type { ExecutionScope } from "@/shared/contracts/provenance";

export type EditorialPageCtx = { actor: Actor; roles: EditorialRoleName[]; tx: ContextTx; scope: ExecutionScope };
export type EditorialPage<T> = { kind: "closed" } | { kind: "ok"; actor: Actor; roles: EditorialRoleName[]; scope: ExecutionScope; data: T };
export type EditorialPageAccess<T> = EditorialPage<T> | { kind: "redirect"; to: string };

function signInFor(code: string): string {
  if (code === "session_expired") return "/connexion?etat=session-expiree";
  if (code === "staff_access_disabled" || code === "mfa_required") return "/connexion?etat=acces-personnel";
  return "/connexion?etat=connexion-requise";
}

/** The whole page decision for the request `h` (its cookies); `load` runs only for an SQL-validated editorial adult. */
export async function editorialPageAccess<T>(h: Headers, load: (c: EditorialPageCtx) => Promise<T>): Promise<EditorialPageAccess<T>> {
  const mode = editorialPageMode();
  const { resolution } = await resolveIdentity(getAuth(), getDb(), h, { refresh: false });
  const d = decideEditorialPage(resolution, mode);
  if (!d.allow) return d.code === "unauthenticated" ? { kind: "redirect", to: signInFor("unauthenticated") } : { kind: "closed" };
  if (resolution.kind !== "identity" || mode === "disabled") return { kind: "closed" };
  const identity = resolution.identity;
  const scope = expectedPurposeClass(mode);
  const out = await withRequestContext(getDb(), identity, async (tx) => {
    const a = await loadActor(tx, identity);
    if (a.kind === "denied") return { kind: "denied", code: a.code } as const;
    if ((await purposeClass(tx)) !== scope) return { kind: "closed" } as const;
    const roles = await editorialRoles(tx);
    if (roles.length === 0) return { kind: "closed" } as const;
    return { kind: "ok", actor: a.actor, roles, scope, data: await load({ actor: a.actor, roles, tx, scope }) } as const;
  });
  if (out.kind === "denied") return { kind: "redirect", to: signInFor(out.code) };
  return out;
}

/** For the pages: the request's own headers; a missing / expired session goes to sign-in. */
export async function withEditorialPage<T>(load: (c: EditorialPageCtx) => Promise<T>): Promise<EditorialPage<T>> {
  const out = await editorialPageAccess(new Headers(await headers()), load);
  if (out.kind === "redirect") redirect(out.to);
  return out;
}
