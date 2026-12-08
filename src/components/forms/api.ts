"use client";

import { config as zodConfig, type ZodType } from "zod";
import type { Problem } from "@/shared/contracts/problem";

/**
 * TEKA-V2-P07C: zod's JIT probe calls `Function("")` once; under the strict CSP (no 'unsafe-eval') the browser blocks it
 * and reports a securitypolicyviolation on every page that parses a response (« Mon compte », the console's review form).
 * The probe is harmless (zod falls back), but the report is noise in CSP checks: the client parses without JIT.
 */
zodConfig({ jitless: true });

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
 * The answer never arrived, came from something other than the server's decision (network
 * failure, gateway 5xx, an error status without a readable problem, 500 unknown_outcome),
 * or arrived with a success status but no usable body: a state-changing request may have
 * committed. Callers reconcile with a fresh read, never by re-sending automatically.
 */
export function outcomeUnknown(r: Extract<ApiResult<unknown>, { ok: false }>): boolean {
  return r.network === true || r.unusable === true || r.status >= 500 || r.problem === null;
}

/**
 * Same-origin JSON POST (the browser adds the Origin header). Cookies are HttpOnly and
 * handled by the browser; nothing is written to localStorage, IndexedDB or caches.
 */
export async function postJson<T>(path: string, body: unknown, headers: Record<string, string> = {}, shape?: ZodType<T>): Promise<ApiResult<T>> {
  return sendJson<T>("POST", path, body, headers, shape);
}

/**
 * Same-origin JSON GET (Phase 3B.3 account pages) with the same rules as sendJson: a
 * success must carry a JSON object matching `shape`, otherwise the result is `unusable`.
 * No body, no cache, cookies handled by the browser. Never throws.
 */
export async function getJson<T>(path: string, shape: ZodType<T>): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, { method: "GET", credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
  } catch {
    return { ok: false, status: 0, problem: null, network: true };
  }
  return readResult(res, shape);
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
  return readResult(res, shape);
}

async function readResult<T>(res: Response, shape?: ZodType<T>): Promise<ApiResult<T>> {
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
