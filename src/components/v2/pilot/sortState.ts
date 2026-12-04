/**
 * TEKA-V2-P03 pure selection state of the sort_by_group mechanic: tap (or Enter / Space) an item,
 * then tap a group. No drag. Placements are local until the child presses "Vérifier"; only the
 * complete answer is sent, and the server checks it.
 */
import type { PilotAnswer } from "@/shared/contracts/v2/pilot";

export interface SortState {
  /** itemKey -> groupKey, or null while the item is still in the tray. Insertion order = item order. */
  placements: Readonly<Record<string, string | null>>;
  /** The picked item, or null. */
  selected: string | null;
}

export type SortAction =
  | { type: "pick"; itemKey: string }
  | { type: "place"; groupKey: string }
  | { type: "unplace" }
  | { type: "cancel" };

export function initialSortState(itemKeys: readonly string[]): SortState {
  return { placements: Object.fromEntries(itemKeys.map((k) => [k, null])), selected: null };
}

export function sortReducer(state: SortState, action: SortAction): SortState {
  switch (action.type) {
    case "pick":
      if (!(action.itemKey in state.placements)) return state;
      // Picking the picked item again puts it down (aria-pressed toggles back to false).
      return { ...state, selected: state.selected === action.itemKey ? null : action.itemKey };
    case "place":
      if (state.selected === null) return state;
      return { placements: { ...state.placements, [state.selected]: action.groupKey }, selected: null };
    case "unplace":
      if (state.selected === null) return state;
      return { placements: { ...state.placements, [state.selected]: null }, selected: null };
    case "cancel":
      return state.selected === null ? state : { ...state, selected: null };
  }
}

export const unplacedItems = (s: SortState): string[] => Object.keys(s.placements).filter((k) => s.placements[k] === null);
export const itemsIn = (s: SortState, groupKey: string): string[] => Object.keys(s.placements).filter((k) => s.placements[k] === groupKey);
export const isSortComplete = (s: SortState): boolean => unplacedItems(s).length === 0;

/** The answer to send, or null while an item is still in the tray. */
export function sortAnswer(s: SortState): PilotAnswer | null {
  if (!isSortComplete(s)) return null;
  return {
    kind: "sort_by_group",
    assignments: Object.entries(s.placements).map(([itemKey, groupKey]) => ({ itemKey, groupKey: groupKey! })),
  };
}
