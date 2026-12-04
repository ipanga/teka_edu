"use client";

/**
 * TEKA-V2-P03 listen_and_choose: 2-4 Phase 01 option cards in descriptor order. One tap (or
 * Enter / Space) answers; the server says whether it is right. Each button's accessible name is
 * the choice's French label (the image inside is decorative to avoid a doubled name).
 */
import { useState } from "react";
import type { PilotActivity } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
import type { PilotMechanicProps } from "./mechanics";
import { moveWithArrows, optionState } from "./options";
import { usePilotPlayer } from "./PilotContext";
import { PilotImage } from "./PilotImage";
import styles from "./pilot.module.css";

type Activity = Extract<PilotActivity, { kind: "listen_and_choose" }>;

export function ListenAndChoose({ activity, disabled, lastResult, onAnswer }: PilotMechanicProps<Activity>) {
  const { announce } = usePilotPlayer();
  const [chosen, setChosen] = useState<string | null>(null);
  const choices = activity.params.choices;

  return (
    <div className={`options n-${choices.length}`} role="group" aria-label={COPY.answers} onKeyDown={moveWithArrows}>
      {choices.map((c) => (
        <div key={c.key} className="option-cell">
          <button
            type="button"
            className={["option", optionState(chosen, c.key, lastResult)].join(" ")}
            aria-disabled={disabled ? true : undefined}
            onClick={() => {
              if (disabled) return;
              setChosen(c.key);
              announce(COPY.choiceSelected(c.labelFr));
              onAnswer({ kind: "listen_and_choose", choiceKey: c.key });
            }}
          >
            <span className={["visual", "visual--image", styles.block].join(" ")}>
              <PilotImage image={c.illustration} fallbackFr={c.labelFr} decorative />
            </span>
            <span className="option__label">{c.labelFr}</span>
          </button>
        </div>
      ))}
    </div>
  );
}
