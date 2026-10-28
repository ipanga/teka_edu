import type { z } from "zod";
import type { FieldError, ProblemCode } from "@/shared/contracts/problem";
import { problem } from "./problem";

export const MAX_JSON_BYTES = 16 * 1024;

/**
 * Same-origin JSON guard for every state-changing browser request (in addition to
 * SameSite=Lax cookies and Better Auth's own origin checks):
 * - the Origin header is REQUIRED and must equal the configured origin exactly;
 * - when present, Sec-Fetch-Site must be "same-origin";
 * - the body must be application/json.
 * There is no CORS: no Access-Control-* header is ever emitted.
 */
export function checkSameOriginJson(req: Request, appOrigin: string, requestId?: string): Response | null {
  const origin = req.headers.get("origin");
  if (!origin || origin === "null") return problem(403, "origin_required", { requestId });
  if (origin !== appOrigin) return problem(403, "origin_mismatch", { requestId });
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return problem(403, "origin_mismatch", { requestId });
  const type = (req.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") return problem(415, "unsupported_media_type", { requestId });
  return null;
}

/**
 * Reads the body stream chunk by chunk and stops as soon as more than `maxBytes` have
 * arrived: the stream is cancelled and nothing further is pulled. The Content-Length
 * header is only an early refusal hint; an absent, chunked or understated length is
 * still bounded by the bytes actually read. Returns null when the cap is exceeded.
 */
export async function readBoundedBytes(req: Request, maxBytes: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Reads a bounded JSON body (default 16 KiB; Phase 3D.2: the editorial import route alone
 * passes its own larger, still bounded cap). Never logs the body.
 */
export async function readJson(req: Request, requestId?: string, maxBytes: number = MAX_JSON_BYTES): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const tooLarge = () => ({ ok: false as const, response: problem(413, "payload_too_large", { requestId }) });
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return tooLarge();
  const bytes = await readBoundedBytes(req, maxBytes);
  if (bytes === null) return tooLarge();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, response: problem(400, "invalid_json", { requestId }) };
  }
  if (text.trim() === "") return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: problem(400, "invalid_json", { requestId }) };
  }
}

/**
 * Validates with a strict Zod schema; unknown keys become 422 unknown_field. When every
 * field error carries the same code listed in `promote` (e.g. "invalid_name"), that code
 * is also the problem code (documented contract `422 invalid_name`); otherwise 422
 * validation_failed with per-field codes.
 */
export function validate<S extends z.ZodType>(
  schema: S,
  value: unknown,
  requestId?: string,
  promote: readonly ProblemCode[] = [],
): { ok: true; data: z.output<S> } | { ok: false; response: Response } {
  const parsed = schema.safeParse(value);
  if (parsed.success) return { ok: true, data: parsed.data };
  const errors: FieldError[] = [];
  let unknown = false;
  for (const issue of parsed.error.issues) {
    if (issue.code === "unrecognized_keys") {
      unknown = true;
      for (const key of issue.keys) errors.push({ field: [...issue.path, key].join("."), code: "unknown_field" });
    } else {
      errors.push({ field: issue.path.join(".") || "body", code: issue.message && /^[a-z_]+$/.test(issue.message) ? issue.message : issue.code });
    }
  }
  const codes = new Set(errors.map((e) => e.code));
  const only = codes.size === 1 ? [...codes][0] : undefined;
  const promoted = !unknown && only && (promote as readonly string[]).includes(only) ? (only as ProblemCode) : null;
  return {
    ok: false,
    response: problem(422, unknown ? "unknown_field" : (promoted ?? "validation_failed"), { errors, requestId }),
  };
}

export function newRequestId(): string {
  return `req_${crypto.randomUUID()}`;
}
