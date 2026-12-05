/**
 * Pure state of order_sequence: tapping a card puts it in the next free place; a placed card can be
 * removed, and « Annuler » removes the last one. Local until « Vérifier »; the server checks.
 */
import type { PilotAnswer } from "@/shared/contracts/v2/pilot";

export type OrderAction = { type: "place"; itemKey: string } | { type: "remove"; itemKey: string } | { type: "undo" };

/** `placed` is the keys in the chosen order. */
export function orderReducer(placed: readonly string[], action: OrderAction): readonly string[] {
  switch (action.type) {
    case "place":
      return placed.includes(action.itemKey) ? placed : [...placed, action.itemKey];
    case "remove":
      return placed.includes(action.itemKey) ? placed.filter((k) => k !== action.itemKey) : placed;
    case "undo":
      return placed.length === 0 ? placed : placed.slice(0, -1);
  }
}

/** The answer to send, or null while a card is not placed. */
export function orderAnswer(placed: readonly string[], total: number): PilotAnswer | null {
  return placed.length === total ? { kind: "order_sequence", orderedKeys: [...placed] } : null;
}
