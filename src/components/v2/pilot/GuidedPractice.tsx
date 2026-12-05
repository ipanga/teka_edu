"use client";

/**
 * guided_practice: pictured steps done with an adult, then one neutral « J’ai fini ». Nothing is chosen,
 * checked, recorded about speech or movement, or shown as right or wrong.
 */
import type { PilotActivity } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
import type { PilotMechanicProps } from "./mechanics";
import { PilotIcon } from "./PilotIcon";
import { PilotImage } from "./PilotImage";
import styles from "./pilot.module.css";

type Activity = Extract<PilotActivity, { kind: "guided_practice" }>;

export function GuidedPractice({ activity, disabled, onAnswer }: PilotMechanicProps<Activity>) {
  const { steps, adultPromptFr } = activity.params;
  return (
    <div className={styles.sortBoard}>
      <p className="muted">
        {COPY.guidedAdult} : {adultPromptFr}
      </p>
      <ol className={styles.slots} role="list">
        {steps.map((s) => (
          <li key={s.key} className={["discover-card", styles.guidedStep].join(" ")}>
            <span className={["visual", "visual--image", styles.block].join(" ")}>
              <PilotImage image={s.illustration} fallbackFr={s.labelFr} decorative />
            </span>
            <span className="discover-card__label">{s.labelFr}</span>
          </li>
        ))}
      </ol>
      <div className="step-actions">
        <button
          type="button"
          className="btn btn--primary btn--next"
          aria-disabled={disabled ? true : undefined}
          onClick={() => {
            if (!disabled) onAnswer({ kind: "guided_practice", done: true });
          }}
        >
          <span>{COPY.guidedDone}</span>
          <PilotIcon name="next" className="icon icon--lg" />
        </button>
      </div>
    </div>
  );
}
