/**
 * Learning pages (Phase 3C.4): the SELECTED child, authorised on the server, decides the
 * household the page displays (correction R44: never the display hint or the remembered
 * household). `?enfant=` names the child; without it, the first active readable child of the
 * displayed household. An unreadable child is a 404 that names nobody (as every 3B child page).
 * The child switch lists only the readable children of that child's own household.
 * Everything is read in ONE request-context transaction (withPageContext), closed before render.
 */
import type { Actor } from "../actor/actor";
import type { ContextTx } from "../db/context";
import { childClassesOf, classLabel, v1LevelSuperseded, type ChildClasses, type V2Grade } from "../services/child-class";
import { getChild, listChildren } from "../services/children";
import { LearningRefusal } from "../services/learning";
import type { ChildDetail, ChildSummary } from "@/shared/contracts/children";
import { loadFamilyContext, type FamilyContext } from "./family";

export type LearningPick<T> = { kind: "ok"; child: ChildDetail; siblings: ChildSummary[]; classes: ChildClasses; data: T } | { kind: "denied" } | { kind: "none" };

/**
 * TEKA-V2-P07B1 (TD-1): the canonical class of the picked child for the V1 learning pages (a V2 class wins over the V1
 * level, whether or not V2 is on), the sibling labels of the child switch, and whether the V1 level is superseded (the
 * V1 pages then show the neutral « classe gérée par la nouvelle version » state; the V1 service serves nothing).
 */
export function learningClass(pick: { child: ChildDetail; siblings: ChildSummary[]; classes: ChildClasses }): {
  label: string;
  line: string;
  v2: V2Grade | null;
  managedByV2: boolean;
  siblingLabels: Record<string, string>;
} {
  const { child, classes } = pick;
  const e = child.activeEnrollment;
  const v2 = classes.byChild.get(child.id) ?? null;
  const label = classLabel(classes, { id: child.id, archived: child.archivedAt !== null, v1Level: e?.level ?? null });
  const year = v2?.academicYearId ?? e?.academicYear ?? null;
  const line = v2 || e ? `${label} · année ${year}` : child.archivedAt && classes.v2Household ? label : "Sans inscription en cours";
  const siblingLabels = Object.fromEntries(
    pick.siblings.map((s) => [s.id, classLabel(classes, { id: s.id, archived: s.archivedAt !== null, v1Level: s.activeEnrollment?.level ?? null })]),
  );
  return { label, line, v2: v2?.grade ?? null, managedByV2: v1LevelSuperseded(v2, e?.level ?? null), siblingLabels };
}

const one = (v: string | string[] | undefined): string | null => (typeof v === "string" ? v : null);

/** A learning read that refuses (404 / 403 on current facts) yields null instead of an error page. */
export async function orNull<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (e) {
    if (e instanceof LearningRefusal) return null;
    throw e;
  }
}

export async function loadLearningChild<T>(
  searchParams: Record<string, string | string[] | undefined>,
  extra: (actor: Actor, tx: ContextTx, child: ChildDetail) => Promise<T>,
  explicitChildId?: string,
): Promise<FamilyContext<LearningPick<T>>> {
  const wanted = explicitChildId ?? one(searchParams.enfant);
  return loadFamilyContext<LearningPick<T>>(
    async (a, tx, display) => {
      let child: ChildDetail | null = null;
      if (wanted !== null) {
        const r = await getChild(tx, a, wanted);
        if (r.kind !== "ok") return { kind: "denied" };
        child = r.child;
      } else {
        const list = await listChildren(tx, a, display.displayed.id);
        const first = list?.children.find((c) => c.archivedAt === null);
        if (first) {
          const r = await getChild(tx, a, first.id);
          child = r.kind === "ok" ? r.child : null;
        }
      }
      if (!child) return { kind: "none" };
      const own = child;
      const siblings = ((await listChildren(tx, a, own.householdId))?.children ?? []).filter((c) => c.archivedAt === null || c.id === own.id);
      return { kind: "ok", child: own, siblings, classes: await childClassesOf(tx, own.householdId), data: await extra(a, tx, own) };
    },
    (d) => (d.kind === "ok" ? d.child.householdId : null),
    { searchParams },
  );
}
