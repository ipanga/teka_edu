/**
 * Phase 4 Stage 4.0, Root C3: the E2E guard's recovery-code shapes (tests/e2e/support/
 * recovery-shapes.ts, used by tests/e2e/support/live.ts) with NONSECRET sentinels only.
 * Positive controls: an A2-shaped value is registered with every exact form a page, a
 * request or a test can carry (registries match exact strings), under an unexpected key and
 * in a non-JSON body. Negative controls: ordinary text, hyphenated words and a bare 25-
 * character run are never registered by shape. The legacy rules are unchanged.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { a2Variants, recoveryShapedText, recoveryShapedValues } from "../e2e/support/recovery-shapes";

const A2 = "abcde-fghij-klmno-pqrst-uvw12";
const A2_BARE = "abcdefghijklmnopqrstuvw12";
const LEGACY = "abCDe-12345";

describe("A2 shape registration (positive controls)", () => {
  it("every exact form of an A2 code: displayed, hyphenless, upper-case, upper-case hyphenless", () => {
    expect(new Set(a2Variants(A2))).toEqual(new Set([A2, A2_BARE, A2.toUpperCase(), A2_BARE.toUpperCase()]));
    expect(new Set(a2Variants(A2.toUpperCase()))).toEqual(new Set([A2, A2_BARE, A2.toUpperCase(), A2_BARE.toUpperCase()]));
  });

  it("a whole A2 value under any key, an A2 piece with a digit inside a sentence, and any A2 match in a non-JSON body", () => {
    expect(recoveryShapedValues(` ${A2} `)).toEqual(expect.arrayContaining(a2Variants(A2)));
    expect(recoveryShapedValues(`Votre code ${A2} est noté.`)).toEqual(expect.arrayContaining(a2Variants(A2)));
    expect(recoveryShapedText(`{"broken": "${A2}`)).toEqual(expect.arrayContaining(a2Variants(A2)));
    expect(recoveryShapedText(`code=${A2.toUpperCase()}&x=1`)).toEqual(expect.arrayContaining(a2Variants(A2)));
  });

  it("the legacy rules are unchanged: a whole legacy value, a legacy piece with a digit, every legacy match of a non-JSON body", () => {
    expect(recoveryShapedValues(LEGACY)).toEqual([LEGACY]);
    expect(recoveryShapedValues(`code ${LEGACY} ici`)).toEqual([LEGACY]);
    expect(recoveryShapedText(`x ${LEGACY} y`)).toEqual([LEGACY]);
  });
});

describe("no ordinary text is registered by shape (negative controls)", () => {
  it("French hyphenated words, a bare 25-character run and short groups stay unregistered", () => {
    for (const text of [
      "Vérifiez entre-temps la mise-à-jour du porte-monnaie.",
      "Le grand-père et la grand-mère sont arrivés en avant-première.",
      A2_BARE,
      "abcde-fghij-klmno",
      "Rendez-vous demain à 10 h.",
    ]) {
      expect([text, recoveryShapedValues(text).length]).toEqual([text, 0]);
    }
    // A non-JSON body is scanned WITHOUT the digit rule (unchanged legacy behaviour); text
    // with no code-shaped run stays unregistered, and a bare 25-character run never matches.
    expect(recoveryShapedText(`Vérifiez la mise-à-jour du compte ${A2_BARE}.`)).toEqual([]);
  });

  it("live.ts uses these shapes (static pin) and still registers every recoveryCodes value by key", () => {
    const live = readFileSync(path.resolve(import.meta.dirname, "../e2e/support/live.ts"), "utf8");
    expect([
      live.includes('from "./recovery-shapes"'),
      live.includes("for (const x of recoveryShapedValues(v)) loose(x);"),
      live.includes("for (const m of recoveryShapedText(text)) loose(m);"),
      live.includes('else if (key === "recoveryCodes" || key === "token" || key === "otpauth" || key === "uri") loose(v);'),
    ]).toEqual([true, true, true, true]);
  });
});
