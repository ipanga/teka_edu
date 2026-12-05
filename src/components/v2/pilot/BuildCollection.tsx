"use client";

/**
 * build_collection without drag: a place's button adds one token picture to it, pressing a placed
 * token removes it. Every token has the same size and pitch. Numbers are drawn only when the lesson
 * allows them; assistive technology always hears the live count. « Vérifier » is always available:
 * the child decides when it is enough. An optional model (the same token, repeated) is drawn above
 * the place during practice, with the neutral quantity description and no numeral.
 */
import { useId, useRef, useState } from "react";
import type { PilotActivity } from "@/shared/contracts/v2/pilot";
import { buildAnswer, buildReducer, initialBuildState, placedTotal } from "./buildState";
import { QuantityDrawing } from "./CompareQuantities";
import { COPY } from "./copy";
import type { PilotMechanicProps } from "./mechanics";
import { useIllustration, usePilotPlayer } from "./PilotContext";
import { PilotIcon } from "./PilotIcon";
import { PilotImage } from "./PilotImage";
import { assignButton } from "./SortByGroup";
import styles from "./pilot.module.css";

type Activity = Extract<PilotActivity, { kind: "build_collection" }>;

export function BuildCollection({ activity, disabled, onAnswer }: PilotMechanicProps<Activity>) {
  const { announce } = usePilotPlayer();
  const { token, supply, targets, showNumbers, model } = activity.params;
  const asset = useIllustration(token.illustration);
  const modelId = useId();
  const [counts, setCounts] = useState(() => initialBuildState(targets.map((t) => t.key)));
  const addButtons = useRef(new Map<string, HTMLButtonElement>());
  const left = supply - placedTotal(counts);

  const change = (type: "add" | "remove", targetKey: string, targetLabel: string) => {
    if (disabled) return;
    const next = buildReducer(counts, { type, targetKey, supply });
    if (next === counts) {
      if (type === "add") announce(COPY.buildSupplyEmpty);
      return;
    }
    // The removed token unmounts: keep the keyboard on this place.
    if (type === "remove") addButtons.current.get(targetKey)?.focus();
    setCounts(next);
    announce(COPY.buildCount(next[targetKey] ?? 0, targetLabel));
  };

  const picture = (
    <span className={styles.tokenPicture}>
      <PilotImage image={token.illustration} fallbackFr={token.labelFr} decorative />
    </span>
  );

  return (
    <div className={model ? `${styles.sortBoard} ${styles.modelBoard}` : styles.sortBoard}>
      {model ? (
        <div className="stimulus" role="group" aria-labelledby={modelId}>
          <div className="stimulus__cell">
            <QuantityDrawing seed={`${activity.key}:model`} group={{ key: "model", ...token, quantity: model.quantity }} />
            <p id={modelId} className="option__label">
              {COPY.equalModel}
            </p>
            <p className="sr-only">{COPY.quantityDescription(model.quantity, asset?.altFr ?? token.labelFr)}</p>
          </div>
        </div>
      ) : null}
      <ul className={["options", `n-${targets.length}`, styles.list].join(" ")} role="list">
        {targets.map((t) => {
          const count = counts[t.key] ?? 0;
          return (
            <li key={t.key} className="option-cell">
              <button
                ref={(el) => assignButton(addButtons, t.key, el)}
                type="button"
                className="option"
                aria-label={COPY.buildAdd(token.labelFr, t.labelFr)}
                aria-disabled={disabled || left === 0 ? true : undefined}
                onClick={() => change("add", t.key, t.labelFr)}
              >
                <span className={["visual", "visual--image", styles.block].join(" ")}>
                  <PilotImage image={t.illustration} fallbackFr={t.labelFr} decorative />
                </span>
                <span className="option__label">{t.labelFr}</span>
                {picture}
              </button>
              <ul className={["stimulus__cell", styles.tokens].join(" ")} role="list" aria-label={COPY.buildCount(count, t.labelFr)}>
                {Array.from({ length: count }, (_, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className={styles.token}
                      aria-label={COPY.buildRemove(token.labelFr, t.labelFr)}
                      aria-disabled={disabled ? true : undefined}
                      onClick={() => change("remove", t.key, t.labelFr)}
                    >
                      {picture}
                    </button>
                  </li>
                ))}
              </ul>
              {showNumbers ? (
                <span className="option__label" aria-hidden="true" data-count={t.key}>
                  {count}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="step-actions">
        <button
          type="button"
          className={["btn", "btn--primary", "btn--next", styles.check].join(" ")}
          aria-disabled={disabled ? true : undefined}
          onClick={() => {
            if (!disabled) onAnswer(buildAnswer(counts));
          }}
        >
          <span>{COPY.check}</span>
          <PilotIcon name="check" className="icon icon--lg" />
        </button>
      </div>
    </div>
  );
}
