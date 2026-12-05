"use client";

/**
 * match_equal_sets (« autant »): the model group, then 2-3 option cards drawn on the same canvas at the
 * same item size as compare_quantities. Nothing in the drawing depends on which option matches.
 */
import { useId, useState } from "react";
import type { PilotActivity } from "@/shared/contracts/v2/pilot";
import { QuantityButton, QuantityDrawing } from "./CompareQuantities";
import { COPY } from "./copy";
import type { PilotMechanicProps } from "./mechanics";
import { moveWithArrows, optionState } from "./options";
import { useIllustration, usePilotPlayer } from "./PilotContext";
import styles from "./pilot.module.css";

type Activity = Extract<PilotActivity, { kind: "match_equal_sets" }>;

export function MatchEqualSets({ activity, disabled, lastResult, onAnswer }: PilotMechanicProps<Activity>) {
  const { announce } = usePilotPlayer();
  const [chosen, setChosen] = useState<string | null>(null);
  const { model, groups } = activity.params;
  const asset = useIllustration(model.illustration);
  const modelId = useId();

  return (
    <div className={styles.matchBoard}>
      <div className="stimulus" role="group" aria-labelledby={modelId}>
        <div className="stimulus__cell">
          <QuantityDrawing seed={`${activity.key}:${model.key}`} group={model} />
          <p id={modelId} className="option__label">
            {COPY.equalModel}
          </p>
          <p className="sr-only">{COPY.quantityDescription(model.quantity, asset?.altFr ?? model.labelFr)}</p>
        </div>
      </div>
      <div className={`options n-${groups.length}`} role="group" aria-label={COPY.answers} onKeyDown={moveWithArrows}>
        {groups.map((g) => (
          <div key={g.key} className="option-cell">
            <QuantityButton
              seed={`${activity.key}:${g.key}`}
              group={g}
              state={optionState(chosen, g.key, lastResult)}
              disabled={disabled}
              onChoose={() => {
                setChosen(g.key);
                announce(COPY.choiceSelected(g.labelFr));
                onAnswer({ kind: "match_equal_sets", groupKey: g.key });
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
