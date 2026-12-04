"use client";

/**
 * TEKA-V2-P03 listen_and_choose: 2-4 large illustrated buttons in descriptor order. One tap (or
 * Enter / Space) answers; the server says whether it is right. Each button's accessible name is
 * the choice's French label (the image inside is decorative to avoid a doubled name).
 */
import { useState } from "react";
import type { PilotActivity } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
import type { PilotMechanicProps } from "./mechanics";
import { usePilotPlayer } from "./PilotContext";
import { PilotImage } from "./PilotImage";
import styles from "./pilot.module.css";

type Activity = Extract<PilotActivity, { kind: "listen_and_choose" }>;

export function ListenAndChoose({ activity, disabled, onAnswer }: PilotMechanicProps<Activity>) {
  const { announce } = usePilotPlayer();
  const [chosen, setChosen] = useState<string | null>(null);
  const choices = activity.params.choices;

  return (
    <ul className={[styles.choiceGrid, choices.length === 4 ? styles.choiceGridFour : choices.length === 3 ? styles.choiceGridThree : ""].join(" ")} role="list">
      {choices.map((c) => (
        <li key={c.key}>
          <button
            type="button"
            className={[styles.choice, chosen === c.key ? styles.choiceChosen : ""].join(" ")}
            aria-disabled={disabled ? true : undefined}
            onClick={() => {
              if (disabled) return;
              setChosen(c.key);
              announce(COPY.choiceSelected(c.labelFr));
              onAnswer({ kind: "listen_and_choose", choiceKey: c.key });
            }}
          >
            <PilotImage image={c.illustration} fallbackFr={c.labelFr} decorative className={styles.choiceImage} />
            <span className={styles.choiceLabel}>{c.labelFr}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
