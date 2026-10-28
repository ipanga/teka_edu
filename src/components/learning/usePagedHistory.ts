"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getJson, type ApiResult } from "@/components/forms/api";
import type { ZodType } from "zod";

export type Page<T> = { items: T[]; nextCursor: string | null; totalRecords: number };

/** Why a loaded history is not known to be whole (never claimed « toutes affichées » then). */
export type Incomplete = "changed" | "cursor_loop" | "page_bound" | "duplicate" | "count_mismatch";

type State<T> =
  | { base: string; status: "loading" }
  | { base: string; status: "error" }
  | { base: string; status: "ready"; items: T[]; total: number; incomplete: Incomplete | null; refreshing: boolean; refreshFailed: boolean };

export type PagedHistory<T> =
  | { status: "loading"; reload: () => Promise<void> }
  | { status: "error"; reload: () => Promise<void> }
  | { status: "ready"; items: T[]; total: number; incomplete: Incomplete | null; refreshing: boolean; refreshFailed: boolean; reload: () => Promise<void> };

const PAGE_SIZE = 50;
/** Hard stop whatever the server says (a cycle the cursor check missed, a runaway total). */
const HARD_PAGE_BOUND = 2000;

export type Loaded<T> = { kind: "ok"; items: T[]; total: number; incomplete: Incomplete | null } | { kind: "error" } | { kind: "stale" };

/**
 * The page loop (pure, unit-tested): pages are requested one after the other with the cursor
 * exactly as received, until a page has no cursor. Completeness rules: see usePagedHistory.
 */
export async function collectPages<T>(fetchPage: (cursor: string | null) => Promise<Page<T> | "error" | "stale">, keyOf: (item: T) => string): Promise<Loaded<T>> {
  const items: T[] = [];
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  let firstTotal: number | null = null;
  let lastTotal = 0;
  let incomplete: Incomplete | null = null;
  for (let page = 0; ; page++) {
    const bound = firstTotal === null ? HARD_PAGE_BOUND : Math.min(HARD_PAGE_BOUND, Math.ceil(firstTotal / PAGE_SIZE) + 2);
    if (page >= bound) {
      incomplete = "page_bound";
      break;
    }
    const p: Page<T> | "error" | "stale" = await fetchPage(cursor);
    if (p === "error" || p === "stale") return { kind: p };
    for (const it of p.items) {
      const k = keyOf(it);
      if (ids.has(k)) incomplete ??= "duplicate";
      else {
        ids.add(k);
        items.push(it);
      }
    }
    if (firstTotal === null) firstTotal = p.totalRecords;
    else if (p.totalRecords !== firstTotal) incomplete ??= "changed";
    lastTotal = p.totalRecords;
    cursor = p.nextCursor;
    if (!cursor) break;
    if (cursors.has(cursor) || p.items.length === 0) {
      incomplete ??= "cursor_loop";
      break;
    }
    cursors.add(cursor);
  }
  if (incomplete === null && items.length !== lastTotal) incomplete = "count_mismatch";
  return { kind: "ok", items, total: lastTotal, incomplete };
}

/**
 * Loads EVERY page of a keyset-paginated history (R68: nothing silently truncated) one after
 * the other, the cursor passed back exactly as received. Every page is validated with its
 * runtime `shape` (each row included) before use; an invalid page is an error, never shown.
 * The result is « complete » only when the last page has no cursor, the announced total never
 * changed between pages, no row came twice and the rows add up to that total; otherwise it is
 * shown with the reason it is incomplete. A cursor seen twice, an empty page that still has a
 * cursor, or more pages than the total allows stops the loop (no endless loading).
 *
 * Scope: the state remembers the `base` (child, period, domain) it belongs to and renders
 * « loading » for any other base, so a reused component can never show the previous child's
 * rows even for one frame; an answer for an older run or base is ignored. A reload keeps the
 * displayed rows until the new complete list replaces them (an open correction form stays).
 */
export function usePagedHistory<T>(base: string, shape: ZodType<Page<T>>, keyOf: (item: T) => string): PagedHistory<T> {
  const [state, setState] = useState<State<T>>({ base, status: "loading" });
  const run = useRef(0);

  const fetchAll = useCallback(
    (current: () => boolean): Promise<Loaded<T>> =>
      collectPages(async (cursor) => {
        const sep = base.includes("?") ? "&" : "?";
        const r: ApiResult<Page<T>> = await getJson(`${base}${sep}limit=${PAGE_SIZE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, shape);
        if (!current()) return "stale";
        if (!r.ok) {
          if (r.status === 401) window.location.assign("/connexion?etat=session-expiree");
          return "error";
        }
        return r.data;
      }, keyOf),
    [base, shape, keyOf],
  );

  useEffect(() => {
    let active = true;
    const mine = ++run.current;
    void fetchAll(() => active && mine === run.current).then((r) => {
      if (r.kind === "stale") return;
      setState(r.kind === "error" ? { base, status: "error" } : { base, status: "ready", items: r.items, total: r.total, incomplete: r.incomplete, refreshing: false, refreshFailed: false });
    });
    return () => {
      active = false;
    };
  }, [fetchAll, base]);

  const reload = useCallback(async () => {
    const mine = ++run.current;
    setState((s) => (s.base === base && s.status === "ready" ? { ...s, refreshing: true, refreshFailed: false } : { base, status: "loading" }));
    const r = await fetchAll(() => mine === run.current);
    if (r.kind === "stale") return;
    setState((s) => {
      if (r.kind === "ok") return { base, status: "ready", items: r.items, total: r.total, incomplete: r.incomplete, refreshing: false, refreshFailed: false };
      // A failed refresh keeps the rows already shown (flagged), never an empty or older child's list.
      return s.base === base && s.status === "ready" ? { ...s, refreshing: false, refreshFailed: true } : { base, status: "error" };
    });
  }, [fetchAll, base]);

  if (state.base !== base) return { status: "loading", reload };
  if (state.status === "ready") return { ...state, reload };
  return state.status === "error" ? { status: "error", reload } : { status: "loading", reload };
}

/** French wording of an incomplete history (never « toutes affichées »). */
export function incompleteFr(reason: Incomplete): string {
  switch (reason) {
    case "changed":
    case "count_mismatch":
      return "l’historique a changé pendant le chargement (un autre adulte ou un autre onglet a peut-être enregistré entre-temps)";
    case "duplicate":
      return "une même ligne est revenue deux fois pendant le chargement";
    case "cursor_loop":
    case "page_bound":
      return "le chargement des pages s’est arrêté avant la fin";
  }
}
