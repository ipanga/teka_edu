"use client";

import type { Problem } from "@/shared/contracts/problem";

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; problem: Problem | null; network?: boolean };

/**
 * Same-origin JSON POST (the browser adds the Origin header). Cookies are HttpOnly and
 * handled by the browser; nothing is written to localStorage, IndexedDB or caches.
 */
export async function postJson<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, status: 0, problem: null, network: true };
  }
  const data: unknown = await res.json().catch(() => null);
  if (res.ok) return { ok: true, status: res.status, data: data as T };
  return { ok: false, status: res.status, problem: (data as Problem | null) ?? null };
}
