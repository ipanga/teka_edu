"use client";

/**
 * order_sequence without drag: every control is an ordinary button (tap, Enter or Space). A card goes
 * to the next free place; pressing a placed card removes it; « Annuler » removes the last one.
 */
import { useEffect, useRef, useState } from "react";
import type { PilotActivity } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
import type { PilotMechanicProps } from "./mechanics";
import { orderAnswer, orderReducer, type OrderAction } from "./orderState";
import { usePilotPlayer } from "./PilotContext";
import { PilotIcon } from "./PilotIcon";
import { PilotImage } from "./PilotImage";
import { assignButton } from "./SortByGroup";
import styles from "./pilot.module.css";

type Activity = Extract<PilotActivity, { kind: "order_sequence" }>;

const CHECK = "#check";

export function OrderSequence({ activity, disabled, onAnswer }: PilotMechanicProps<Activity>) {
  const { announce } = usePilotPlayer();
  const { items, startOrder } = activity.params;
  const [placed, setPlaced] = useState<readonly string[]>([]);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useRef<string | null>(null);
  const itemByKey = new Map(items.map((i) => [i.key, i] as const));
  const label = (key: string) => itemByKey.get(key)?.labelFr ?? key;
  const tray = startOrder.filter((k) => !placed.includes(k));
  const complete = tray.length === 0;
  const last = placed[placed.length - 1];

  // Move focus after the DOM reflects a placement (cards move between lists and remount).
  useEffect(() => {
    const target = focusNext.current;
    if (target === null) return;
    focusNext.current = null;
    buttons.current.get(target)?.focus();
  });

  const place = (itemKey: string) => {
    if (disabled) return;
    const rest = tray.filter((k) => k !== itemKey);
    focusNext.current = rest[0] ?? CHECK;
    announce(`${COPY.orderPlaced(label(itemKey), placed.length + 1)}${rest.length === 0 ? ` ${COPY.orderAllPlaced}` : ""}`);
    setPlaced(orderReducer(placed, { type: "place", itemKey }));
  };

  const takeBack = (itemKey: string, action: OrderAction) => {
    if (disabled) return;
    focusNext.current = itemKey;
    announce(COPY.orderRemoved(label(itemKey)));
    setPlaced(orderReducer(placed, action));
  };

  const check = () => {
    if (disabled) return;
    const answer = orderAnswer(placed, items.length);
    if (answer) onAnswer(answer);
    else announce(COPY.orderNotDone);
  };

  // `action` null = a tray card (place). Handlers are created in the JSX so no ref is reachable during render.
  const card = (itemKey: string, action: OrderAction | null, name?: string) => {
    const item = itemByKey.get(itemKey);
    if (!item) return null;
    return (
      <button
        ref={(el) => assignButton(buttons, itemKey, el)}
        type="button"
        className={["discover-card", styles.sortItem].join(" ")}
        aria-label={name}
        aria-disabled={disabled ? true : undefined}
        onClick={() => {
          if (action === null) place(itemKey);
          else takeBack(itemKey, action);
        }}
      >
        <span className={["visual", "visual--image", styles.block].join(" ")}>
          <PilotImage image={item.illustration} fallbackFr={item.labelFr} decorative />
        </span>
        <span className="discover-card__label">{item.labelFr}</span>
      </button>
    );
  };

  return (
    <div className={styles.sortBoard}>
      <section className={styles.tray} aria-label={COPY.orderTray}>
        <ul className={styles.sortItems} role="list">
          {tray.map((k) => (
            <li key={k}>{card(k, null)}</li>
          ))}
        </ul>
      </section>

      <ol className={styles.slots} role="list" aria-label={COPY.orderSlots}>
        {items.map((item, i) => {
          const key = placed[i];
          return (
            <li key={item.key}>
              {key === undefined ? (
                <span className={styles.emptySlot}>
                  <span className="sr-only">{COPY.orderEmpty(i + 1, items.length)}</span>
                </span>
              ) : (
                card(key, { type: "remove", itemKey: key }, COPY.orderRemove(label(key), i + 1, items.length))
              )}
            </li>
          );
        })}
      </ol>

      <div className="step-actions">
        <button
          type="button"
          className="btn btn--soft"
          aria-disabled={disabled || last === undefined ? true : undefined}
          onClick={() => {
            if (last !== undefined) takeBack(last, { type: "undo" });
          }}
        >
          <PilotIcon name="retry" className="icon" />
          <span>{COPY.undo}</span>
        </button>
        <button
          ref={(el) => assignButton(buttons, CHECK, el)}
          type="button"
          className={["btn", "btn--primary", "btn--next", complete && !disabled ? "is-ready" : "", styles.check].join(" ")}
          aria-disabled={disabled || !complete ? true : undefined}
          onClick={check}
        >
          <span>{COPY.check}</span>
          <PilotIcon name="check" className="icon icon--lg" />
        </button>
      </div>
    </div>
  );
}
