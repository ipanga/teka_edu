import { describe, expect, it } from "vitest";
import {
  checkPassword,
  codePointLength,
  LIBRARY_MAX_PASSWORD_LENGTH,
  LIBRARY_MIN_PASSWORD_LENGTH,
  normalizePassword,
  PASSWORD_MAX_CODE_POINTS,
  PASSWORD_MIN_CODE_POINTS,
  passwordChecklist,
} from "@/shared/password-policy";

const cp = (...points: number[]) => String.fromCodePoint(...points);

describe("password policy: length in Unicode code points", () => {
  it("accepts a 15-code-point passphrase and refuses 14", () => {
    expect(checkPassword("pomme verte mur")).toEqual([]); // 15
    expect(checkPassword("pomme verte mu")).toEqual(["too_short"]); // 14
  });

  it("counts an emoji as one code point (not two UTF-16 units)", () => {
    const fruits = [0x1f34e, 0x1f350, 0x1f34a, 0x1f34b, 0x1f34c, 0x1f349, 0x1f347, 0x1f353, 0x1fad0, 0x1f348, 0x1f352, 0x1f351, 0x1f96d, 0x1f34d];
    const fourteen = cp(...fruits); // 14 code points, 28 UTF-16 units
    expect(fourteen.length).toBe(28);
    expect(codePointLength(fourteen)).toBe(14);
    expect(checkPassword(fourteen)).toEqual(["too_short"]);
    expect(checkPassword(fourteen + cp(0x1f95d))).toEqual([]);
  });

  it("accepts exactly 128 code points and refuses 129, including astral characters", () => {
    // 42 distinct 3-code-point blocks (letter, letter, astral emoji) + 2 letters, not periodic.
    const s128 =
      Array.from({ length: 42 }, (_, i) => String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + ((i * 7) % 26)) + cp(0x1f400 + i)).join("") +
      "xy"; // 128 code points
    expect(codePointLength(s128)).toBe(128);
    expect(checkPassword(s128)).toEqual([]);
    expect(checkPassword(s128 + "z")).toEqual(["too_long"]);
    // The library counts UTF-16 units; a policy-valid password is never refused by it.
    expect(s128.length).toBeLessThanOrEqual(LIBRARY_MAX_PASSWORD_LENGTH);
  });

  it("aligns the library limits with the policy", () => {
    expect(LIBRARY_MIN_PASSWORD_LENGTH).toBe(PASSWORD_MIN_CODE_POINTS);
    expect(LIBRARY_MAX_PASSWORD_LENGTH).toBe(PASSWORD_MAX_CODE_POINTS * 2);
  });

  it("normalises with NFKC so composed and decomposed forms are the same password", () => {
    const composed = `le caf${cp(0xe9)} du matin, au calme`; // precomposed e-acute
    const decomposed = `le cafe${cp(0x301)} du matin, au calme`; // e + combining acute
    expect(composed).not.toBe(decomposed);
    expect(normalizePassword(composed)).toBe(normalizePassword(decomposed));
    expect(normalizePassword(cp(0xff21))).toBe("A"); // fullwidth A folds to A
  });

  it("refuses whitespace-only passwords and empty input", () => {
    expect(checkPassword(" ".repeat(20))).toEqual(["blank"]);
    expect(checkPassword("")).toEqual(["too_short"]);
  });
});

describe("password policy: local blocklist (no external lookup)", () => {
  it.each([
    ["passwordpassword"],
    ["Mot de passe mot de passe"],
    ["123456789012345"],
    ["aaaaaaaaaaaaaaaa"],
    ["abababababababab"],
    ["abcdefghijklmnopq"],
    ["qwertyuiopasdfghj"],
    ["azertyuiopqsdfghj"],
    ["teka edu teka edu 2026"],
  ])("refuses %s", (pw) => {
    expect(checkPassword(pw)).toEqual(["blocklisted"]);
  });

  it.each([
    ["15 exclamation marks", "!".repeat(15)],
    ["repeated symbols with spaces", "! ! ! ! ! ! ! ! ! ! ! ! ! ! !"],
    ["a repeated symbol pair", "!?".repeat(10)],
    ["a repeated emoji", cp(0x1f600).repeat(16)],
    ["a repeated digit", "7".repeat(18)],
    ["a repeated block of four", "ab1!".repeat(5)],
    ["a repetition with a short tail", "a".repeat(15) + "1"],
    ["a repeated word with case changes", "AbcAbcABCabcabcAbc"],
  ])("refuses a trivial repetition: %s", (_label, pw) => {
    expect(checkPassword(pw)).toEqual(["blocklisted"]);
  });

  it.each([
    ["varied digits", "58301729465082741639"],
    ["varied mixed characters", "7x4M9p2Q8r5T6v3"],
    ["varied symbols only", "@%?!#~&*()_+=[]{}"],
    ["a non-periodic two-character value", "abbabaababbaabbaabab"],
    ["an ordinary passphrase", "Mon jardin tranquille ce soir"],
    ["digits that only contain 'edu'-like letters elsewhere", "edu 58301729465082741639"],
  ])("accepts %s (no composition rule, no service-name context)", (_label, pw) => {
    expect(checkPassword(pw)).toEqual([]);
  });

  it("applies the service-name rule only when the service name is present", () => {
    expect(checkPassword("Teka Edu 2026 !!!!!!")).toEqual(["blocklisted"]);
    expect(checkPassword("tekaedu-58301729465")).toEqual(["blocklisted"]);
    expect(checkPassword("58301729465-0827416")).toEqual([]);
  });

  it("refuses a password containing the e-mail local part", () => {
    expect(checkPassword("nadia.parent est ici ce soir", { email: "nadia.parent@exemple.test" })).toEqual(["blocklisted"]);
    expect(checkPassword("une soirée calme ici ce soir", { email: "nadia.parent@exemple.test" })).toEqual([]);
  });

  it("accepts ordinary passphrases, including ones that mention the service", () => {
    expect(checkPassword("Le soir nous lisons avec Teka Edu")).toEqual([]);
    expect(checkPassword("correct cheval pile agrafe 7")).toEqual([]);
  });

  it("exposes a live checklist for forms", () => {
    expect(passwordChecklist("court")).toEqual({ min: false, max: true, notBlank: true, notCommon: true });
    expect(passwordChecklist("passwordpassword").notCommon).toBe(false);
  });
});
