/**
 * Server-side actor resolution for pages (React Server Components). RSC renders cannot
 * write cookies, so session refresh is disabled here; src/proxy.ts refreshes the session
 * cookie (sliding 14 days) on protected navigations where Set-Cookie is possible.
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { resolveActor, type Actor, type ActorResolution } from "../actor/actor";
import { getAuth } from "../auth/instance";
import { getDb } from "../db/client";

export async function getPageResolution(): Promise<ActorResolution> {
  const h = new Headers(await headers());
  const { resolution } = await resolveActor(getAuth(), getDb(), h, { refresh: false });
  return resolution;
}

/** For /app and /bienvenue: a usable family session, otherwise a redirect. */
export async function requireFamilyActor(): Promise<Actor> {
  const r = await getPageResolution();
  if (r.kind === "actor") return r.actor;
  if (r.code === "unauthenticated") redirect("/connexion?etat=connexion-requise");
  if (r.code === "staff_access_disabled") redirect("/connexion?etat=acces-personnel");
  if (r.code === "email_unverified") redirect("/connexion?etat=non-verifie");
  redirect("/connexion?etat=suspendu");
}
