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
import { getChild, listChildren } from "../services/children";
import { LearningRefusal } from "../services/learning";
import type { ChildDetail, ChildSummary } from "@/shared/contracts/children";
import { loadFamilyContext, type FamilyContext } from "./family";

export type LearningPick<T> = { kind: "ok"; child: ChildDetail; siblings: ChildSummary[]; data: T } | { kind: "denied" } | { kind: "none" };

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
      return { kind: "ok", child: own, siblings, data: await extra(a, tx, own) };
    },
    (d) => (d.kind === "ok" ? d.child.householdId : null),
    { searchParams },
  );
}
