/**
 * Phase 06 UI D1-D5 (owner-authorized 2026-12-06): stylesheet invariants of the child player that keep the
 * corrected layout defects from coming back. Text-level checks of the two stylesheets only; the behaviour itself
 * is asserted in real browsers by docs/v2-december/tools/probe-december-day.cjs (layout checks).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../..");
const phase01 = readFileSync(path.join(ROOT, "src/components/v2/pilot-phase01/phase01.css"), "utf8");
const pilot = readFileSync(path.join(ROOT, "src/components/v2/pilot/pilot.module.css"), "utf8");

/** Style rules (selector -> declarations) in source order, comments removed: outside any @media block by default,
 * or only those inside an @media block whose condition matches `media`. */
function rules(css: string, { media }: { media?: RegExp } = {}): { selector: string; body: string }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: { selector: string; body: string }[] = [];
  const stack: string[] = [];
  let buf = "";
  for (const ch of text) {
    if (ch === "{") {
      stack.push(buf.trim());
      buf = "";
    } else if (ch === "}") {
      const head = stack.pop() ?? "";
      const at = stack.find((h) => h.startsWith("@media")) ?? null;
      const wanted = media ? at !== null && media.test(at) : at === null;
      if (head !== "" && !head.startsWith("@") && wanted) out.push({ selector: head.replace(/\s+/g, " "), body: buf });
      buf = "";
    } else buf += ch;
  }
  return out;
}

const declared = (list: { selector: string; body: string }[], selector: RegExp, property: string): string[] =>
  list
    .filter((r) => r.selector.split(",").some((s) => selector.test(s.trim())))
    .flatMap((r) => [...r.body.matchAll(new RegExp(`(?:^|;|\\s)${property}\\s*:\\s*([^;]+)`, "g"))].map((m) => m[1]!.trim()));
const px = (value: string | undefined): number => Number(/(-?\d+(?:\.\d+)?)px/.exec(value ?? "")?.[1] ?? NaN);

describe("Phase 06 D1: a tall step never overflows above its scrolling stage", () => {
  const top = rules(phase01);
  it("the stage scrolls and the step's last justify-content is `safe center`", () => {
    expect(declared(top, /^\.teka-phase01 \.stage$/, "overflow")).toContain("auto");
    const justify = declared(top, /^\.teka-phase01 \.step$/, "justify-content");
    expect(justify.at(-1)).toBe("safe center");
  });
});

describe("Phase 06 D4: the player grid never grows wider than the screen", () => {
  it("one explicit minmax(0, 1fr) column", () => {
    expect(declared(rules(phase01), /^\.teka-phase01 \.screen--player$/, "grid-template-columns").at(-1)).toBe("minmax(0, 1fr)");
  });
});

describe("Phase 06 D2: the hover lift keeps the pointer that rests on a card's bottom edge", () => {
  const top = rules(phase01);
  for (const [card, hover] of [
    ["option", /^\.teka-phase01 \.option:hover:not\(:disabled\)$/],
    ["discover-card", /^\.teka-phase01 \.discover-card:hover$/],
  ] as const) {
    it(`.${card}: a hit strip under the lifted card at least as tall as lift + bottom border`, () => {
      const lift = -px(declared(top, hover, "transform")[0]?.replace(/^translateY\(|\)$/g, ""));
      const border = Math.max(...declared(top, new RegExp(`^\\.teka-phase01 \\.${card}$`), "border").map(px));
      expect(lift).toBeGreaterThan(0);
      expect(border).toBeGreaterThan(0);
      const strip = top.filter((r) => r.selector.split(",").some((s) => s.trim().startsWith(`.teka-phase01 .${card}:hover`) && s.trim().endsWith("::before")));
      expect(strip).toHaveLength(1);
      const body = strip[0]!.body;
      expect(body).toMatch(/content:\s*""/);
      expect(body).toMatch(/position:\s*absolute/);
      expect(body).toMatch(/top:\s*100%/);
      expect(px(/height:\s*([^;]+)/.exec(body)?.[1])).toBeGreaterThanOrEqual(lift + border);
      expect(body).not.toMatch(/background|border|box-shadow/); // never drawn
    });
  }
  it("no hover movement under prefers-reduced-motion", () => {
    const reduce = rules(phase01, { media: /prefers-reduced-motion:\s*reduce/ });
    expect(declared(reduce, /^\.teka-phase01 \.option:hover:not\(:disabled\)/, "transform")).toContain("none");
    expect(declared(reduce, /^\.teka-phase01 \.discover-card:hover$/, "transform")).toContain("none");
  });
});

describe("Phase 07-B.1: D2 for the round player buttons (« J’ai fini » shook 2 px under a resting pointer)", () => {
  const top = rules(phase01);
  const HOVER = ".teka-phase01 .btn:hover:not(:disabled)";
  it(".btn: a positioned hovered button with a hit strip at least as tall as lift + bottom border", () => {
    const lift = -px(declared(top, /^\.teka-phase01 \.btn:hover:not\(:disabled\)$/, "transform")[0]?.replace(/^translateY\(|\)$/g, ""));
    const border = Math.max(...declared(top, /^\.teka-phase01 \.btn$/, "border").map(px));
    expect(lift).toBeGreaterThan(0);
    expect(border).toBeGreaterThan(0);
    // The strip lives only where hover is real (07-C review m3: a sticky :hover after a tap must not catch the next tap).
    const fine = rules(phase01, { media: /hover:\s*hover\)\s*and\s*\(pointer:\s*fine/ });
    expect(declared(fine, /^\.teka-phase01 \.btn:hover:not\(:disabled\)$/, "position")).toContain("relative");
    expect(declared(top, /^\.teka-phase01 \.btn:hover:not\(:disabled\)$/, "position")).not.toContain("relative");
    const strip = fine.filter((r) => r.selector.split(",").some((s) => s.trim() === `${HOVER}::after`));
    expect(strip).toHaveLength(1);
    const body = strip[0]!.body;
    expect(body).toMatch(/content:\s*""/);
    expect(body).toMatch(/position:\s*absolute/);
    expect(body).toMatch(/top:\s*100%/);
    expect(px(/height:\s*([^;]+)/.exec(body)?.[1])).toBeGreaterThanOrEqual(lift + border);
    expect(body).not.toMatch(/background|border|box-shadow/);
  });
  it("no other button rule sets a position or uses ::after (the strip and `relative` cannot collide)", () => {
    const own = top.filter((r) => r.selector.split(",").some((s) => /\.btn[\w-]*(:[^\s]*)?$/.test(s.trim())) && !r.selector.startsWith(HOVER));
    expect(own.length).toBeGreaterThan(5);
    for (const r of own) {
      expect(r.selector, r.selector).not.toMatch(/\.btn[\w-]*[^\s]*::after/);
      expect(r.body, r.selector).not.toMatch(/(^|;|\s)position\s*:/);
    }
  });
  it("no hover lift of a button under prefers-reduced-motion", () => {
    const reduce = rules(phase01, { media: /prefers-reduced-motion:\s*reduce/ });
    expect(declared(reduce, /^\.teka-phase01 \.btn:hover:not\(:disabled\):not\(:active\)$/, "transform")).toContain("none");
  });
});

describe("Phase 06 D3 / D5: picture cards grow to their longest word instead of clipping or splitting it", () => {
  const top = rules(pilot);
  const phone = rules(pilot, { media: /max-width:\s*560px/ });
  for (const card of [/^button\.sortItem\.sortItem$/, /^\.guidedStep$/]) {
    it(`${card.source}: the original 128 / 104 px width, never narrower than its longest word`, () => {
      expect(px(declared(top, card, "width")[0])).toBe(128);
      expect(declared(top, card, "min-width")).toEqual(["min-content"]);
      expect(declared(top, card, "grid-template-columns")).toEqual(["100%"]);
      expect(px(declared(phone, card, "width")[0])).toBe(104);
      expect(declared(phone, card, "min-width")).toEqual([]); // the phone rule changes only the base width
      expect(declared(top, card, "max-width")).toEqual([]); // a max-width would win over nothing but could clip
    });
  }
  it("the phone sort label does not zero its minimum width (the card would stop growing to the word)", () => {
    expect(declared(phone, /discover-card__label/, "min-width")).toEqual([]);
  });
  it("labels never hyphenate or break inside a word", () => {
    for (const css of [phase01, pilot]) {
      expect(css).not.toMatch(/hyphens:\s*auto/);
      expect(css).not.toMatch(/word-break:\s*break-all/);
      expect(css).not.toMatch(/overflow-wrap:\s*anywhere/);
    }
  });
});
