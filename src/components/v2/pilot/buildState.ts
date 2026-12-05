/**
 * Pure state of build_collection: one count per place, never more tokens than the supply. The target
 * counts are not known here, so nothing stops or signals at the right number.
 */
import type { PilotAnswer } from "@/shared/contracts/v2/pilot";

export type BuildState = Readonly<Record<string, number>>;
export type BuildAction = { type: "add" | "remove"; targetKey: string; supply: number };

export const initialBuildState = (targetKeys: readonly string[]): BuildState => Object.fromEntries(targetKeys.map((k) => [k, 0]));

export const placedTotal = (s: BuildState): number => Object.values(s).reduce((n, c) => n + c, 0);

export function buildReducer(state: BuildState, action: BuildAction): BuildState {
  const count = state[action.targetKey];
  if (count === undefined) return state;
  if (action.type === "add") return placedTotal(state) >= action.supply ? state : { ...state, [action.targetKey]: count + 1 };
  return count === 0 ? state : { ...state, [action.targetKey]: count - 1 };
}

export function buildAnswer(s: BuildState): PilotAnswer {
  return { kind: "build_collection", counts: Object.entries(s).map(([targetKey, count]) => ({ targetKey, count })) };
}
