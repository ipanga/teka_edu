"use client";

/**
 * TEKA-V2-P03 sort_by_group without drag: tap an item (aria-pressed="true"), then tap a group.
 * Every control is an ordinary <button>, in one ordered Tab sequence:
 *   tray items (descriptor order) → [« Remettre » when a placed item is picked]
 *   → for each group: its target button, then the items already in it → « Vérifier ».
 * Enter / Space activate; pressing the picked item again puts it down; Escape puts it down too.
 * After a placement, focus goes to the next item still to sort, or to « Vérifier » when all are
 * placed. Placements stay local until « Vérifier »; after a retry they are kept so the child can
 * move only what they want.
 */
import { useEffect, useId, useReducer, useRef, type KeyboardEvent, type RefObject } from "react";
import type { PilotActivity } from "@/shared/contracts/v2/pilot";
import { COPY } from "./copy";
import type { PilotMechanicProps } from "./mechanics";
import { usePilotPlayer } from "./PilotContext";
import { PilotIcon } from "./PilotIcon";
import { PilotImage } from "./PilotImage";
import { initialSortState, isSortComplete, itemsIn, sortAnswer, sortReducer, unplacedItems } from "./sortState";
import styles from "./pilot.module.css";

type Activity = Extract<PilotActivity, { kind: "sort_by_group" }>;

const CHECK = "#check";

/**
 * Focus-target registration, run only by React's commit phase (from a callback ref, React 19 cleanup form):
 * records the mounted button under `id` and, on detach, forgets it unless a newer element already took the id.
 */
export function assignButton(buttons: RefObject<Map<string, HTMLButtonElement>>, id: string, el: HTMLButtonElement | null): (() => void) | undefined {
  // React 19 calls a cleanup-returning ref with the element only; null is accepted for the type and ignored.
  if (el === null) return undefined;
  buttons.current.set(id, el);
  return () => {
    if (buttons.current.get(id) === el) buttons.current.delete(id);
  };
}

export function SortByGroup({ activity, disabled, onAnswer }: PilotMechanicProps<Activity>) {
  const { announce } = usePilotPlayer();
  const trayId = useId();
  const { items, groups } = activity.params;
  const [state, dispatch] = useReducer(sortReducer, items, (its) => initialSortState(its.map((i) => i.key)));
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useRef<string | null>(null);

  const itemByKey = new Map(items.map((i) => [i.key, i] as const));
  const groupByKey = new Map(groups.map((g) => [g.key, g] as const));
  const label = (key: string) => itemByKey.get(key)?.labelFr ?? key;
  const tray = unplacedItems(state);
  const complete = isSortComplete(state);
  const pickedIsPlaced = state.selected !== null && state.placements[state.selected] !== null;

  // Move focus after the DOM reflects a placement (items move between lists and remount).
  useEffect(() => {
    const target = focusNext.current;
    if (target === null) return;
    focusNext.current = null;
    buttons.current.get(target)?.focus();
  });

  const pick = (itemKey: string) => {
    if (disabled) return;
    announce(state.selected === itemKey ? COPY.sortPutDown(label(itemKey)) : COPY.sortPicked(label(itemKey)));
    dispatch({ type: "pick", itemKey });
  };

  const place = (groupKey: string) => {
    if (disabled) return;
    const picked = state.selected;
    if (picked === null) {
      announce(COPY.sortPickFirst);
      return;
    }
    const after = sortReducer(state, { type: "place", groupKey });
    const remaining = unplacedItems(after);
    focusNext.current = remaining[0] ?? CHECK;
    announce(`${COPY.sortPlaced(label(picked), groupByKey.get(groupKey)?.labelFr ?? groupKey)}${remaining.length === 0 ? ` ${COPY.sortAllPlaced}` : ""}`);
    dispatch({ type: "place", groupKey });
  };

  const unplace = () => {
    if (disabled || state.selected === null) return;
    focusNext.current = state.selected;
    announce(COPY.sortReturned(label(state.selected)));
    dispatch({ type: "unplace" });
  };

  const check = () => {
    if (disabled) return;
    const answer = sortAnswer(state);
    if (!answer) {
      announce(COPY.sortNotDone);
      return;
    }
    onAnswer(answer);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && state.selected !== null) {
      e.preventDefault();
      announce(COPY.sortPutDown(label(state.selected)));
      dispatch({ type: "cancel" });
    }
  };

  const itemButton = (itemKey: string) => {
    const item = itemByKey.get(itemKey);
    if (!item) return null;
    const picked = state.selected === itemKey;
    return (
      <li key={itemKey}>
        <button
          ref={(el) => assignButton(buttons, itemKey, el)}
          type="button"
          className={["discover-card", styles.sortItem, picked ? `is-playing ${styles.sortItemPicked}` : ""].join(" ")}
          aria-pressed={picked}
          aria-disabled={disabled ? true : undefined}
          onClick={() => pick(itemKey)}
        >
          <span className={["visual", "visual--image", styles.block].join(" ")}>
            <PilotImage image={item.illustration} fallbackFr={item.labelFr} decorative />
          </span>
          <span className="discover-card__label">{item.labelFr}</span>
        </button>
      </li>
    );
  };

  return (
    <div className={styles.sortBoard} onKeyDown={onKeyDown}>
      <section className={styles.tray} aria-labelledby={trayId}>
        <h3 id={trayId} className="sr-only">
          {COPY.sortTray}
        </h3>
        {tray.length > 0 ? (
          <ul className={styles.sortItems} role="list">
            {tray.map((k) => itemButton(k))}
          </ul>
        ) : (
          <p className="muted">{COPY.sortTrayEmpty}</p>
        )}
        {pickedIsPlaced ? (
          <button type="button" className="btn btn--soft" onClick={unplace} aria-disabled={disabled ? true : undefined}>
            <PilotIcon name="tray" className="icon" />
            {COPY.sortBackToTray}
          </button>
        ) : null}
      </section>

      <ul className={["options", `n-${groups.length}`, styles.list].join(" ")} role="list">
        {groups.map((g) => {
          const inside = itemsIn(state, g.key);
          return (
            <li key={g.key} className="option-cell">
              <button
                type="button"
                className={["option", state.selected !== null ? styles.groupReady : ""].join(" ")}
                aria-label={COPY.sortPlaceIn(g.labelFr)}
                aria-disabled={disabled ? true : undefined}
                onClick={() => place(g.key)}
              >
                <span className={["visual", "visual--image", styles.block].join(" ")}>
                  <PilotImage image={g.illustration} fallbackFr={g.labelFr} decorative />
                </span>
                <span className="option__label">{g.labelFr}</span>
              </button>
              {inside.length > 0 ? (
                <ul className={["stimulus__cell", styles.sortItems].join(" ")} role="list" aria-label={COPY.sortInGroup(g.labelFr)}>
                  {inside.map((k) => itemButton(k))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="step-actions">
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
