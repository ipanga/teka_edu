/** TEKA-V2-P03 props shared by the three mechanic components (callback-based, no persistence). */
import type { PilotActivity, PilotAnswer, PilotResult } from "@/shared/contracts/v2/pilot";

export interface PilotMechanicProps<A extends PilotActivity = PilotActivity> {
  activity: A;
  /** True while an answer is being saved: controls stay focusable (aria-disabled) but inert. */
  disabled: boolean;
  /** Outcome of the previous answer to this activity, or null on the first try. */
  lastResult: PilotResult | null;
  /** Called with a complete answer; the caller sends it and the server checks it. */
  onAnswer: (answer: PilotAnswer) => void;
}
