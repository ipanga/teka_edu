/**
 * TEKA-V2-P03 behaviour shared by the Phase 01 option cards (listen_and_choose, compare_quantities).
 * Feedback classes come only from the child's own tap and the stored result, never from the target.
 */
import type { KeyboardEvent } from "react";
import type { PilotResult } from "@/shared/contracts/v2/pilot";

export function optionState(chosen: string | null, key: string, lastResult: PilotResult | null): string {
  if (chosen === null) return "";
  if (lastResult === "correct") return chosen === key ? "is-correct" : "is-dim";
  return chosen === key && lastResult === "retry" ? "is-wrong" : "";
}

/** Arrow keys move the focus between the cards; the Tab order is unchanged. */
export function moveWithArrows(e: KeyboardEvent<HTMLDivElement>): void {
  if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(e.key)) return;
  const cards = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
  const i = cards.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  e.preventDefault();
  const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
  cards[(i + step + cards.length) % cards.length]?.focus();
}
