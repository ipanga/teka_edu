/**
 * Browser calls of the pilot editorial pages to /api/v2/pilot/editorial/** (same origin, no-store, never retried).
 * Every POST names the adult the page was prepared for (X-Teka-Editorial-Actor): the server refuses a request
 * prepared for another account; the header never selects an actor or a role. The browser adds the exact Origin.
 */
import { EDITORIAL_ACTOR_HEADER } from "@/shared/contracts/editorial-ui";

export const PILOT_EDITORIAL_API = "/api/v2/pilot/editorial";

export type FieldIssue = { field: string; code: string };
export type ApiResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; code: string | null; errors: FieldIssue[] };

async function call<T>(method: "GET" | "POST", path: string, actor: string, body?: unknown): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`${PILOT_EDITORIAL_API}${path}`, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: method === "POST" ? { "Content-Type": "application/json", Accept: "application/json", [EDITORIAL_ACTOR_HEADER]: actor } : { Accept: "application/json" },
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    return { ok: false, status: 0, code: null, errors: [] };
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (res.ok) return { ok: true, status: res.status, data: data as T };
  const o = (data && typeof data === "object" ? data : {}) as { code?: unknown; errors?: unknown };
  const errors = Array.isArray(o.errors)
    ? (o.errors as unknown[])
        .filter((e): e is FieldIssue => !!e && typeof (e as FieldIssue).field === "string" && typeof (e as FieldIssue).code === "string")
        .slice(0, 80)
    : [];
  return { ok: false, status: res.status, code: typeof o.code === "string" ? o.code : null, errors };
}

export const pilotApi = {
  get: <T>(path: string, actor: string) => call<T>("GET", path, actor),
  post: <T>(path: string, actor: string, body: unknown) => call<T>("POST", path, actor, body),
};

/** A short French reason for a refused call (never the server's text). */
export function refusalFr(r: { status: number; code: string | null }): string {
  switch (r.code) {
    case "validation_failed":
    case "unknown_field":
      return "Données refusées : voir les points ci-dessous.";
    case "version_conflict":
      return "Modifié entre-temps (version, empreinte revue ou édition visible) : rechargez la page et revoyez.";
    case "editorial_state_conflict":
      return "Étape incompatible : cette édition n’est plus un brouillon ou l’itinéraire est occupé.";
    case "lesson_not_published":
      return "Cette édition n’est pas l’édition visible de son itinéraire.";
    case "forbidden":
      return "Votre rôle ne permet pas cette action.";
    case "editorial_actor_mismatch":
      return "Cette page a été préparée pour un autre compte : rechargez-la.";
    case "origin_required":
    case "origin_mismatch":
      return "Origine de la requête refusée.";
    case "mfa_required":
    case "unauthenticated":
    case "session_expired":
      return "Session du personnel expirée : reconnectez-vous.";
    case "payload_too_large":
      return "Contenu trop volumineux.";
    case "step_up_required":
      return "Confirmation d’identité absente ou expirée : confirmez de nouveau (mot de passe et nouveau code), puis renvoyez.";
    default:
      return r.status === 0 ? "Réseau indisponible : rien n’a été envoyé ou le résultat est inconnu." : `Refusé (${r.status}${r.code ? ` · ${r.code}` : ""}).`;
  }
}
