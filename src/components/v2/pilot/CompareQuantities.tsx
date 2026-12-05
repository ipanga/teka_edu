"use client";

/**
 * TEKA-V2-P03 compare_quantities: 2-3 Phase 01 option cards, each group drawn in the SAME square
 * canvas with the SAME item size. Positions come from groupLayout: the group's configured
 * distribution ("compact" / "spread") selects a FIXED anchor layout (distributionLayout); a group
 * without one falls back to the seeded quantityLayout(activityKey:groupKey). The target (most /
 * fewest) never reaches this drawing: no colour, scale or position depends on it. Each button is
 * named explicitly (aria-label) by the group's French label alone and described by the count, the
 * non-visual equivalent of counting the drawing.
 */
import { useId, useState } from "react";
import type { PilotActivity } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
import { QUANTITY_CANVAS, QUANTITY_ITEM_SIZE, groupLayout } from "./layout";
import type { PilotMechanicProps } from "./mechanics";
import { moveWithArrows, optionState } from "./options";
import { useIllustration, usePilotPlayer } from "./PilotContext";
import styles from "./pilot.module.css";

type Activity = Extract<PilotActivity, { kind: "compare_quantities" }>;
type Group = Activity["params"]["groups"][number];

export function CompareQuantities({ activity, disabled, lastResult, onAnswer }: PilotMechanicProps<Activity>) {
  const { announce } = usePilotPlayer();
  const [chosen, setChosen] = useState<string | null>(null);
  const groups = activity.params.groups;

  return (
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
              onAnswer({ kind: "compare_quantities", groupKey: g.key });
            }}
          />
        </div>
      ))}
    </div>
  );
}

export function QuantityButton({
  seed,
  group,
  state,
  disabled,
  onChoose,
}: {
  seed: string;
  group: Group;
  /** Feedback class of the card once answered, else "". */
  state: string;
  disabled: boolean;
  onChoose: () => void;
}) {
  const asset = useIllustration(group.illustration);
  const descId = useId();

  return (
    <button
      type="button"
      className={["option", state].join(" ")}
      // Explicit name: without it the implicit name would concatenate the visible label AND the
      // nested sr-only count. The name is exactly the visible French label (label-in-name holds);
      // the count reaches assistive tech once, through aria-describedby.
      aria-label={group.labelFr}
      aria-describedby={descId}
      aria-disabled={disabled ? true : undefined}
      onClick={() => {
        if (!disabled) onChoose();
      }}
    >
      <QuantityDrawing seed={seed} group={group} />
      <span className="option__label">{group.labelFr}</span>
      <span id={descId} className="sr-only">
        {COPY.quantityDescription(group.quantity, asset?.altFr ?? group.labelFr)}
      </span>
    </button>
  );
}

/** The square canvas of one group: `quantity` copies of its item. Used for options and for a model. */
export function QuantityDrawing({ seed, group }: { seed: string; group: Group }) {
  const asset = useIllustration(group.illustration);
  const positions = groupLayout(seed, group);
  const half = QUANTITY_ITEM_SIZE / 2;

  return (
    <svg className={["collection", "collection--mat", styles.quantityCanvas].join(" ")} viewBox={`0 0 ${QUANTITY_CANVAS} ${QUANTITY_CANVAS}`} aria-hidden="true" focusable="false">
      {positions.map((p, i) =>
        asset ? (
          <image key={i} href={asset.src} x={p.x} y={p.y} width={QUANTITY_ITEM_SIZE} height={QUANTITY_ITEM_SIZE} preserveAspectRatio="xMidYMid meet" />
        ) : (
          // Unresolved illustration: identical neutral discs, still countable.
          <circle key={i} className={styles.quantityDot} cx={p.x + half} cy={p.y + half} r={half - 1} />
        ),
      )}
    </svg>
  );
}
