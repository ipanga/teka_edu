"use client";

import { getJson } from "@/components/forms/api";
import { accountSecurityResponse, accountViewResponse, sessionListResponse, type AccountSecurityView, type AccountView, type SessionView } from "@/shared/contracts/account";
import { NETWORK_ERROR } from "@/shared/i18n/fr";

export type AccountData = { account: AccountView; security: AccountSecurityView; sessions: SessionView[] };
export type AccountLoad = { kind: "ok"; data: AccountData } | { kind: "signed_out" } | { kind: "mfa" } | { kind: "error"; message: string };

/** The three reads of the account page (GET, no side effect besides the normal session activity). */
export async function loadAccount(): Promise<AccountLoad> {
  const [a, s, l] = await Promise.all([
    getJson("/api/v1/account", accountViewResponse),
    getJson("/api/v1/account/security", accountSecurityResponse),
    getJson("/api/v1/account/sessions", sessionListResponse),
  ]);
  if (a.ok && s.ok && l.ok) return { kind: "ok", data: { account: a.data, security: s.data, sessions: l.data.sessions } };
  const failed = [a, s, l].flatMap((r) => (r.ok ? [] : [r]));
  if (failed.some((r) => r.status === 401)) return { kind: "signed_out" };
  if (failed.some((r) => r.problem?.code === "mfa_required" || r.problem?.code === "staff_access_disabled")) return { kind: "mfa" };
  return { kind: "error", message: failed.some((r) => r.network) ? NETWORK_ERROR : "Les informations du compte n’ont pas pu être lues. Réessayez dans un instant." };
}
