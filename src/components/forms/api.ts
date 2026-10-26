"use client";

import type { ZodType } from "zod";
import type { Problem } from "@/shared/contracts/problem";

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | {
      ok: false;
      status: number;
      problem: Problem | null;
      network?: boolean;
      /**
       * A success status (2xx other than 204) whose body is absent, interrupted, not JSON,
       * JSON null, not an object, or not of the expected `shape`, or a 204 when the
       * expected `shape` does not accept null: the request may have taken effect, but
       * nothing usable came back. `status` is the server's original one.
       */
      unusable?: boolean;
    };

/**
 * Same-origin JSON POST (the browser adds the Origin header). Cookies are HttpOnly and
 * handled by the browser; nothing is written to localStorage, IndexedDB or caches.
 */
export async function postJson<T>(path: string, body: unknown, headers: Record<string, string> = {}, shape?: ZodType<T>): Promise<ApiResult<T>> {
  return sendJson<T>("POST", path, body, headers, shape);
}

/**
 * Same rules as postJson for any state-changing method (PATCH for child edits; PUT and
 * DELETE, with a JSON body, for caregiver grants and member removal). A 204 answer has no
 * body: `data` is then null, and when a `shape` is given that null must satisfy it. Any
 * other success must carry a JSON object (matching `shape` when one is given). Otherwise
 * the result is `unusable`, never `ok`. Never throws.
 */
export async function sendJson<T>(
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
  shape?: ZodType<T>,
): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, status: 0, problem: null, network: true };
  }
  if (res.status === 204) {
    // No body: a caller that expects a shape gets null checked against it like any body.
    if (!shape) return { ok: true, status: 204, data: null as T };
    const parsed = shape.safeParse(null);
    return parsed.success ? { ok: true, status: 204, data: parsed.data } : { ok: false, status: 204, problem: null, unusable: true };
  }
  let data: unknown;
  try {
    const text = await res.text();
    data = text === "" ? null : (JSON.parse(text) as unknown);
  } catch {
    data = null; // body interrupted in transit, or not JSON
  }
  const object = typeof data === "object" && data !== null && !Array.isArray(data);
  if (!res.ok) return { ok: false, status: res.status, problem: object ? (data as Problem) : null };
  if (!object) return { ok: false, status: res.status, problem: null, unusable: true };
  if (!shape) return { ok: true, status: res.status, data: data as T };
  const parsed = shape.safeParse(data);
  return parsed.success ? { ok: true, status: res.status, data: parsed.data } : { ok: false, status: res.status, problem: null, unusable: true };
}
