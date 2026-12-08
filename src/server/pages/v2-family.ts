/**
 * TEKA-V2-P07B: loader of the V2 family pages that are about ONE child of the displayed household, chosen among its
 * readable active children (« Calendrier », « Progression »). The child comes from `?enfant=<id>` when it is one of them,
 * else the first one. Only called after canUseV2() (V2 modules are imported dynamically by the pages).
 */
import type { Actor } from "../actor/actor";
import type { ContextTx } from "../db/context";
import { listChildren } from "../services/children";
import { pilotGradesOf } from "../v2/pilot/family";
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
      return { siblings, selected, data: selected ? await load(a, tx, selected.id) : null };
    },
    undefined,
    { searchParams },
  );
}
