/**
 * TEKA-V2-P07B: loader of the V2 family pages that are about ONE child of the displayed household, chosen among its
 * readable active children (« Calendrier », « Progression »). The child comes from `?enfant=<id>` when it is one of them,
 * else the first one. Only called after canUseV2() (V2 modules are imported dynamically by the pages).
 */
import type { Actor } from "../actor/actor";
import type { ContextTx } from "../db/context";
import { listChildren } from "../services/children";
import { LearningRefusal } from "../services/learning";
import { PilotRefusal, pilotGradesOf } from "../v2/pilot/family";
import { loadFamilyContext, type FamilyContext } from "./family";

export type V2Sibling = { id: string; name: string; grade: "PS" | "MS" | "GS" | null };
export type V2ChildPage<T> = { siblings: V2Sibling[]; selected: V2Sibling | null; data: T | null };

export async function loadV2ChildPage<T>(
  searchParams: Record<string, string | string[] | undefined>,
  load: (actor: Actor, tx: ContextTx, childId: string) => Promise<T>,
): Promise<FamilyContext<V2ChildPage<T>>> {
  const wanted = typeof searchParams.enfant === "string" ? searchParams.enfant.toLowerCase() : null;
  return loadFamilyContext<V2ChildPage<T>>(
    async (a, tx, d) => {
      const list = await listChildren(tx, a, d.displayed.id);
      const grades = await pilotGradesOf(tx, d.displayed.id);
      const siblings = (list?.children ?? [])
        .filter((c) => c.archivedAt === null)
        .map((c) => ({ id: c.id, name: c.preferredName, grade: grades.get(c.id) ?? null }));
      const selected = siblings.find((c) => c.id === wanted) ?? siblings[0] ?? null;
      return { siblings, selected, data: selected ? await refusalAsNull(() => load(a, tx, selected.id)) : null };
    },
    undefined,
    { searchParams },
  );
}

/**
 * TEKA-V2-P07B1 (TD-13, review NOTE-6): a decided refusal of the child view (e.g. the child archived or a grant revoked
 * between the list read and the view read) renders the page's « not available » state instead of a 500. Only the
 * application's own refusals are caught; they are thrown before any failing SQL statement, so the request transaction
 * is still usable. Anything else is rethrown.
 */
export async function refusalAsNull<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (e) {
    // 401 (the request's own session revoked meanwhile) is not a page state: rethrown like any server fault.
    if ((e instanceof LearningRefusal || e instanceof PilotRefusal) && e.status !== 401) return null;
    throw e;
  }
}
