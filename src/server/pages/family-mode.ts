import { cache } from "react";
import type { ContextTx } from "../db/context";
import { canUseV2 } from "../v2/feature";

/**
 * TEKA-V2-P07B: which family experience a request renders, decided ONCE per request on the server.
 *
 * "v2": the displayed household is admitted to V2 (pilotEntry: the V2 gate of this deployment is on, the household is
 * admitted, the database read gate is open). Its adults land on « Qui joue aujourd'hui ? », see the V2 class of each
 * child, the V2 calendar and the V2 progress; the legacy V1 « Aujourd'hui » never shows them an unpublished V1 lesson.
 * "v1": everything else, including every production household while V2 is disabled: the V1 experience, unchanged.
 *
 * The decision is request-scoped (React cache): the family page loaders set it, the shell reads it. A page that does not
 * go through a family loader renders V1 (the safe default). With canUseV2() false no V2 module is imported.
 */
export type FamilyMode = "v1" | "v2";

const cell = cache((): { mode: FamilyMode } => ({ mode: "v1" }));

export function familyMode(): FamilyMode {
  return cell().mode;
}

/** Decides and remembers the mode for this request, inside the page's request-context transaction. */
export async function decideFamilyMode(tx: ContextTx, householdId: string | null): Promise<FamilyMode> {
  let mode: FamilyMode = "v1";
  if (householdId !== null && canUseV2()) {
    const { pilotEntry } = await import("../v2/pilot/family");
    mode = (await pilotEntry(tx, householdId)) ? "v2" : "v1";
  }
  cell().mode = mode;
  return mode;
}
