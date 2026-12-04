/**
 * TEKA-V2-P03 declarative quantity layout. Pure and deterministic: the same input always gives the
 * same positions, on the server and in the browser (no Math.random, no hydration drift).
 *
 * Every group is drawn in the SAME square canvas (viewBox 0 0 100 100) with the SAME item size:
 * only the count and, when configured, the distribution differ. Nothing here knows the target
 * (most / fewest) or the answer: no colour, scale or position depends on it.
 *
 * Two layouts:
 * - distributionLayout(distribution, quantity): the layout of a group whose descriptor sets
 *   `distribution` ("compact" | "spread"). FIXED anchor tables, centred on the canvas, every item
 *   inside the safe area (QUANTITY_SAFE_MARGIN from each edge), distinct anchors, no overlap.
 *   compact = hexagonal cluster, neighbours 20 units apart (2-unit gap);
 *   spread  = staggered rows across the safe area, neighbours at least 28 units apart.
 *   Anchors are centres on a 2.5-unit lattice, so they are also integer cells of a 40 x 40 grid
 *   (distributionCells): the media request index records exactly these cells.
 * - quantityLayout(seed, quantity): the legacy fallback for groups without a distribution. Distinct
 *   cells of a 4 x 4 grid with a seeded jitter.
 */
import { PILOT_MAX_QUANTITY, type PilotDistribution } from "@/shared/contracts/v2/pilot";

export const QUANTITY_CANVAS = 100;
export const QUANTITY_GRID = 4;
export const QUANTITY_CELL = QUANTITY_CANVAS / QUANTITY_GRID; // 25
export const QUANTITY_ITEM_SIZE = 18;
const JITTER = (QUANTITY_CELL - QUANTITY_ITEM_SIZE) / 2 - 0.5; // 3: at least 1 unit between items

export interface QuantityPosition {
  /** Top-left corner of the item, in canvas units. */
  x: number;
  y: number;
}

/** FNV-1a 32-bit hash of a string. */
export function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: small deterministic PRNG returning floats in [0, 1). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Positions of `quantity` identical items (1..PILOT_MAX_QUANTITY) for one group. */
export function quantityLayout(seed: string, quantity: number): QuantityPosition[] {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > Math.min(PILOT_MAX_QUANTITY, QUANTITY_GRID * QUANTITY_GRID)) {
    throw new RangeError("invalid_quantity");
  }
  const rand = prng(hashSeed(`${seed}#${quantity}`));
  const cells = Array.from({ length: QUANTITY_GRID * QUANTITY_GRID }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [cells[i], cells[j]] = [cells[j]!, cells[i]!];
  }
  return cells
    .slice(0, quantity)
    .sort((a, b) => a - b) // reading order: stable focus-free drawing order
    .map((cell) => {
      const col = cell % QUANTITY_GRID;
      const row = Math.floor(cell / QUANTITY_GRID);
      const base = (QUANTITY_CELL - QUANTITY_ITEM_SIZE) / 2;
      return {
        x: round1(col * QUANTITY_CELL + base + (rand() * 2 - 1) * JITTER),
        y: round1(row * QUANTITY_CELL + base + (rand() * 2 - 1) * JITTER),
      };
    });
}

/* ------------------------------------------------------------------ configured distribution */

/** Empty band kept on every edge of the canvas: items never touch the edge, the rounded corners or the focus ring. */
export const QUANTITY_SAFE_MARGIN = 6;
/** Anchor centres lie on this lattice; a centre c is cell c / QUANTITY_ANCHOR_STEP of a QUANTITY_ANCHOR_GRID grid. */
export const QUANTITY_ANCHOR_STEP = 2.5;
export const QUANTITY_ANCHOR_GRID = QUANTITY_CANVAS / QUANTITY_ANCHOR_STEP; // 40

/** Item centre, in canvas units. */
export interface QuantityAnchor {
  cx: number;
  cy: number;
}

const C = QUANTITY_CANVAS / 2; // 50: every layout is centred on the canvas
const COMPACT_PITCH = 20; // QUANTITY_ITEM_SIZE + 2

/**
 * compact: row lengths per quantity. Rows are centred one by one, so rows of different length interlock
 * like a pile (no neat block, no dice pattern).
 */
const COMPACT_ROWS: Readonly<Record<number, readonly number[]>> = {
  1: [1],
  2: [2],
  3: [2, 1],
  4: [1, 2, 1],
  5: [2, 3],
  6: [2, 3, 1],
  7: [2, 3, 2],
  8: [3, 2, 3],
  9: [3, 4, 2],
  10: [3, 4, 3],
};

function compactAnchors(quantity: number): QuantityAnchor[] {
  const rows = COMPACT_ROWS[quantity]!;
  return rows.flatMap((n, r) => {
    const cy = C + (r - (rows.length - 1) / 2) * COMPACT_PITCH;
    return Array.from({ length: n }, (_, i) => ({ cx: C + (i - (n - 1) / 2) * COMPACT_PITCH, cy }));
  });
}

/** spread: points of two staggered lattices spanning the safe area (centres 15..85). */
const LO = QUANTITY_SAFE_MARGIN + QUANTITY_ITEM_SIZE / 2; // 15
const HI = QUANTITY_CANVAS - LO; // 85
// Three rows (y 15 / 50 / 85): neighbours >= 35 apart. Used up to 8 items.
const S3 = {
  a1: [LO, LO], a2: [C, LO], a3: [HI, LO],
  b1: [32.5, C], b2: [67.5, C],
  c1: [LO, HI], c2: [C, HI], c3: [HI, HI],
} as const satisfies Record<string, readonly [number, number]>;
// Four rows (y 15 / 37.5 / 62.5 / 85): neighbours >= 28.5 apart. Used for 9 and 10 items.
const S4: readonly (readonly [number, number])[] = [
  [LO, LO], [C, LO], [HI, LO],
  [32.5, 37.5], [67.5, 37.5],
  [LO, 62.5], [C, 62.5], [HI, 62.5],
  [32.5, HI], [67.5, HI],
];
const SPREAD_POINTS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  1: [[C, C]],
  2: [S3.a1, S3.c3],
  3: [S3.a1, S3.b2, S3.c1],
  4: [S3.a1, S3.a3, S3.b1, S3.c3],
  5: [S3.a1, S3.a3, S3.b1, S3.c2, S3.c3],
  6: [S3.a1, S3.a2, S3.b2, S3.c1, S3.c2, S3.c3], // not three rows of two (no dice face)
  7: [S3.a1, S3.a3, S3.b1, S3.b2, S3.c1, S3.c2, S3.c3],
  8: [S3.a1, S3.a2, S3.a3, S3.b1, S3.b2, S3.c1, S3.c2, S3.c3],
  9: S4.filter(([x, y]) => !(x === C && y === 62.5)),
  10: S4,
};

function assertQuantity(quantity: number): void {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > PILOT_MAX_QUANTITY) throw new RangeError("invalid_quantity");
}

/** Fixed item centres of a group with a configured distribution, in reading order (top to bottom, left to right). */
export function distributionAnchors(distribution: PilotDistribution, quantity: number): QuantityAnchor[] {
  assertQuantity(quantity);
  if (distribution !== "compact" && distribution !== "spread") throw new RangeError("invalid_distribution");
  const anchors = distribution === "compact" ? compactAnchors(quantity) : SPREAD_POINTS[quantity]!.map(([cx, cy]) => ({ cx, cy }));
  return anchors.sort((a, b) => a.cy - b.cy || a.cx - b.cx);
}

/** Top-left item positions of a group with a configured distribution (the same item size as quantityLayout). */
export function distributionLayout(distribution: PilotDistribution, quantity: number): QuantityPosition[] {
  const half = QUANTITY_ITEM_SIZE / 2;
  return distributionAnchors(distribution, quantity).map((a) => ({ x: round1(a.cx - half), y: round1(a.cy - half) }));
}

/** The anchors as integer [column, row] cells of the QUANTITY_ANCHOR_GRID grid (as recorded in the media request index). */
export function distributionCells(distribution: PilotDistribution, quantity: number): [number, number][] {
  return distributionAnchors(distribution, quantity).map((a) => [a.cx / QUANTITY_ANCHOR_STEP, a.cy / QUANTITY_ANCHOR_STEP]);
}

/** The positions the player draws for one group: its fixed distribution when configured, else the seeded fallback. */
export function groupLayout(seed: string, group: { quantity: number; distribution?: PilotDistribution | undefined }): QuantityPosition[] {
  return group.distribution ? distributionLayout(group.distribution, group.quantity) : quantityLayout(seed, group.quantity);
}
