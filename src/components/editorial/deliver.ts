"use client";

import type { ZodType } from "zod";
import { postJson } from "@/components/forms/api";
import type { Pending } from "@/components/learning/intent";
import { EDITORIAL_ACTOR_HEADER, editorialProblemShape, type EditorialProblem } from "@/shared/contracts/editorial-ui";

/**
 * Phase 3D.3: sends ONE frozen editorial request (its exact key, path, body text and the adult it
 * was prepared for) and classifies the answer of THIS attempt from validated data only:
 * - ok: a success whose body matches the expected runtime shape;
 * - refused: a 4xx problem of a known code whose status agrees (this attempt was refused);
 * - expired: 401 (the session ended: this attempt was refused);
 * - uncertain: everything else (network failure, 5xx, unreadable, empty or wrong-shaped answer,
 *   unknown problem): the request may have committed. Never throws.
 * A refusal speaks for this attempt only: after an EARLIER unknown outcome it does not prove that
 * the earlier send did nothing (action.ts, EditorialIntent).
 * The actor travels in EDITORIAL_ACTOR_HEADER only (never in the URL or the body); the server
 * refuses the request when its own validated actor differs (Root finding
 * D3-REPLAY-AFTER-ACCOUNT-SWITCH).
 */
export type EditorialResult<T> = { kind: "ok"; data: T } | { kind: "refused"; problem: EditorialProblem } | { kind: "expired" } | { kind: "uncertain" };

/** A frozen editorial request: the learning frozen request plus the adult it was prepared for. */
export type EditorialPending = Pending & { actor: string };

export async function deliverEditorial<T>(p: EditorialPending, shape: ZodType<T>): Promise<EditorialResult<T>> {
  const r = await postJson<T>(p.path, JSON.parse(p.body) as unknown, { "Idempotency-Key": p.key, [EDITORIAL_ACTOR_HEADER]: p.actor }, shape);
  if (r.ok) return { kind: "ok", data: r.data };
  if (r.status === 401) return { kind: "expired" };
  if (r.network || r.unusable || r.status >= 500) return { kind: "uncertain" };
  const problem = editorialProblemShape.safeParse(r.problem);
  if (!problem.success || problem.data.status !== r.status) return { kind: "uncertain" };
  return { kind: "refused", problem: problem.data };
}
