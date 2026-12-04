"use client";

/**
 * TEKA-V2-P03 compare_quantities: 2-3 groups, each drawn in the SAME square canvas with the SAME
 * item size. Positions come from groupLayout: the group's configured distribution ("compact" /
 * "spread") selects a FIXED anchor layout (distributionLayout); a group without one falls back to
 * the seeded quantityLayout(activityKey:groupKey). The target (most / fewest) never reaches this
 * drawing: no colour, scale or position depends on it. Each button is named explicitly
 * (aria-label) by the group's French label alone and described by the count, the non-visual
 * equivalent of counting the drawing.
 */
import { useId, useState } from "react";
import type { PilotActivity } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
import { QUANTITY_CANVAS, QUANTITY_ITEM_SIZE, groupLayout } from "./layout";
import type { PilotMechanicProps } from "./mechanics";
import { useIllustration, usePilotPlayer } from "./PilotContext";
import styles from "./pilot.module.css";

type Activity = Extract<PilotActivity, { kind: "compare_quantities" }>;
type Group = Activity["params"]["groups"][number];

export function CompareQuantities({ activity, disabled, onAnswer }: PilotMechanicProps<Activity>) {
  const { announce } = usePilotPlayer();
  const [chosen, setChosen] = useState<string | null>(null);

  return (
    <ul className={[styles.quantityGrid, activity.params.groups.length === 3 ? styles.quantityGridThree : ""].join(" ")} role="list">
      {activity.params.groups.map((g) => (
        <li key={g.key}>
          <QuantityButton
            seed={`${activity.key}:${g.key}`}
            group={g}
            chosen={chosen === g.key}
            disabled={disabled}
            onChoose={() => {
              setChosen(g.key);
              announce(COPY.choiceSelected(g.labelFr));
              onAnswer({ kind: "compare_quantities", groupKey: g.key });
            }}
          />
        </li>
      ))}
    </ul>
  );
}

function QuantityButton({
  seed,
  group,
  chosen,
  disabled,
  onChoose,
}: {
  seed: string;
  group: Group;
  chosen: boolean;
  disabled: boolean;
  onChoose: () => void;
}) {
  const asset = useIllustration(group.illustration);
  const descId = useId();
  const positions = groupLayout(seed, group);
  const half = QUANTITY_ITEM_SIZE / 2;

  return (
    <button
      type="button"
      className={[styles.choice, styles.quantityChoice, chosen ? styles.choiceChosen : ""].join(" ")}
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
      <svg className={styles.quantityCanvas} viewBox={`0 0 ${QUANTITY_CANVAS} ${QUANTITY_CANVAS}`} aria-hidden="true" focusable="false">
        {positions.map((p, i) =>
          asset ? (
            <image key={i} href={asset.src} x={p.x} y={p.y} width={QUANTITY_ITEM_SIZE} height={QUANTITY_ITEM_SIZE} preserveAspectRatio="xMidYMid meet" />
          ) : (
            // Unresolved illustration: identical neutral discs, still countable.
            <circle key={i} className={styles.quantityDot} cx={p.x + half} cy={p.y + half} r={half - 1} />
          ),
        )}
      </svg>
      <span className={styles.choiceLabel}>{group.labelFr}</span>
      <span id={descId} className={styles.srOnly}>
        {COPY.quantityDescription(group.quantity, asset?.altFr ?? group.labelFr)}
      </span>
    </button>
  );
}
