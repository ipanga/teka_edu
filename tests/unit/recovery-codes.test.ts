/**
 * Phase 4 Stage 4.0, owner-approved A2 recovery codes (Root D1/D2/C4): format, normaliser,
 * pinned generator, account/version-bound hash-only bank, strict parser, consumption and
 * the fixture-only operator-path predicate. No database: the predicate's SQL class is a
 * FAKE answer here (the real class is proven on disposable databases in the PG suite).
 *
 * Privacy (Root C3): every randomly generated code, digest or bank is asserted as a
 * BOOLEAN only (never an expected value, never printed). Exact-value checks use fixed,
 * public, NONSECRET sentinel strings that no server ever issued.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Tx } from "@/server/db/client";
import { mfaPurposeClass, operatorPathOpen, operatorPathPermitted } from "@/server/mfa/operator-path";
import {
  A2_BANK_PREFIX,
  A2_DIGEST_DOMAIN,
  a2Digest,
  bankFormat,
  consumeA2Code,
  isValidA2Bank,
  newA2Bank,
  newA2CanonicalCodes,
  parseA2Bank,
  readLegacyBank,
  remainingRecoveryCodes,
  serializeA2Bank,
} from "@/server/mfa/recovery-codes";
import { A2_CODE_BITS, A2_DISPLAY_FORMAT, formatA2RecoveryCode, normalizeA2RecoveryCode, recoveryInputShape } from "@/shared/recovery-code-format";
import { legacyBank, newLegacyRecoveryCodes } from "../support/legacy-recovery-codes";

const ROOT = path.resolve(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

/** Fixed NONSECRET sentinels (public test strings, never issued by any server). */
const SENTINEL = "abcde-fghij-klmno-pqrst-uvw12";
const SENTINEL_CANONICAL = "abcdefghijklmnopqrstuvw12";
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const KEY = "k".repeat(48);
const hex64 = (ch: string) => ch.repeat(64);

describe("A2 format: 25 uniform base-36 symbols, 129.248 bits, five groups of five", () => {
  it("entropy is 25 * log2(36) and at least the owner minimum of 128 bits", () => {
    expect(A2_CODE_BITS >= 128).toBe(true);
    expect(Math.abs(A2_CODE_BITS - 129.248125) < 1e-6).toBe(true);
  });

  it("display form and its canonical form (sentinel)", () => {
    expect(formatA2RecoveryCode(SENTINEL_CANONICAL)).toBe(SENTINEL);
    expect(A2_DISPLAY_FORMAT.test(SENTINEL)).toBe(true);
    for (const bad of ["ABCDEFGHIJKLMNOPQRSTUVW12", "abcdefghijklmnopqrstuvw1", "abcde-fghij"]) expect(() => formatA2RecoveryCode(bad)).toThrow();
  });
});

describe("A2 normaliser: case-insensitive, separators ignored, strictly bounded (sentinel inputs)", () => {
  it("accepts the displayed, hyphenless, upper-case, spaced, mixed-dash and full-width variants", () => {
    const variants = [
      SENTINEL,
      SENTINEL_CANONICAL,
      SENTINEL.toUpperCase(),
      SENTINEL_CANONICAL.toUpperCase(),
      " abcde fghij klmno pqrst uvw12 ",
      "abcde‐fghij–klmno—pqrst−uvw12",
      "ＡＢＣＤＥ－ＦＧＨＩＪ－ＫＬＭＮＯ－ＰＱＲＳＴ－ＵＶＷ１２",
      "aBcDe-FgHiJ-kLmNo-PqRsT-uVw12",
      "abcde\tfghij\nklmno pqrst-uvw12",
    ];
    for (const v of variants) expect([v, normalizeA2RecoveryCode(v)]).toEqual([v, SENTINEL_CANONICAL]);
  });

  it("refuses every other input, non-ASCII letters included (no locale case fold)", () => {
    const bad = [
      "",
      "abcde-fghij-klmno-pqrst-uvw1",
      "abcde-fghij-klmno-pqrst-uvw123",
      "abcde-fghij-klmno-pqrst-uvw1_",
      "abcde-fghij-klmno-pqrst-uvw1!",
      "abcde-fghij-klmno-pqrst-uvİ12", // dotted capital I: never folded to an ASCII letter
      "аbcde-fghij-klmno-pqrst-uvw12", // Cyrillic а
      "abcde-12345",
      "abcde12345",
      `${SENTINEL}${" ".repeat(40)}`, // over the 64-character bound before normalisation
    ];
    for (const v of bad) expect([v, normalizeA2RecoveryCode(v)]).toEqual([v, null]);
  });

  it("the browser pre-check knows both shapes and decides nothing else", () => {
    expect(recoveryInputShape(SENTINEL)).toBe("a2");
    expect(recoveryInputShape(SENTINEL_CANONICAL.toUpperCase())).toBe("a2");
    expect(recoveryInputShape("abCDe-12345")).toBe("legacy");
    expect(recoveryInputShape(" abCDe 12345 ")).toBe("legacy");
    for (const v of ["", "abcd-12345", "abcde-fghij-klmno", "x".repeat(65)]) expect([v, recoveryInputShape(v)]).toEqual([v, null]);
  });

  it("the shared format module is browser-safe: no import at all (no Node crypto, no server code)", () => {
    expect(/\bimport\b|\brequire\(/.test(read("src/shared/recovery-code-format.ts"))).toBe(false);
  });
});

describe("generation: pinned library CSPRNG, ten distinct codes (booleans only)", () => {
  it("ten distinct canonical codes; the bank stores digests only, never a code", () => {
    const canonical = newA2CanonicalCodes();
    expect(canonical.length === 10 && new Set(canonical).size === 10).toBe(true);
    expect(canonical.every((c) => /^[a-z0-9]{25}$/.test(c))).toBe(true);
    const { codes, stored } = newA2Bank(U1);
    expect(codes.length === 10 && new Set(codes).size === 10).toBe(true);
    expect(codes.every((c) => A2_DISPLAY_FORMAT.test(c))).toBe(true);
    expect(parseA2Bank(stored)?.length === 10).toBe(true);
    expect(codes.some((c) => stored.includes(c) || stored.includes(c.replace(/-/g, "")))).toBe(false);
    const digests = parseA2Bank(stored) ?? [];
    expect(codes.every((c, i) => digests[i] === a2Digest(U1, normalizeA2RecoveryCode(c) ?? ""))).toBe(true);
  });

  it("the generator call and the pinned primitive (static pin; a sample can never prove a CSPRNG)", () => {
    expect(read("src/server/mfa/recovery-codes.ts").includes('generateRandomString(A2_CODE_LENGTH, "a-z", "0-9")')).toBe(true);
    const lib = read("node_modules/@better-auth/utils/dist/random.mjs");
    expect([lib.includes("crypto.getRandomValues(buf)"), lib.includes("Math.floor(256 / charSetLength) * charSetLength"), lib.includes("if (rand < maxValid)")]).toEqual([
      true,
      true,
      true,
    ]);
    expect(read("node_modules/better-auth/dist/crypto/random.mjs").includes("createRandomStringGenerator")).toBe(true);
  });

  it("sanity only: across 40 banks every symbol of the 36 occurs (not a proof of uniformity)", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) for (const c of newA2CanonicalCodes()) for (const ch of c) seen.add(ch);
    expect(seen.size === 36).toBe(true);
  });
});

describe("digest: unkeyed SHA-256 bound to domain, version and account (sentinel)", () => {
  it("is exactly SHA-256(domain \\n user id \\n canonical code), lowercase hex", () => {
    const expected = createHash("sha256").update(`teka-edu/recovery-code/v2\n${U1}\n${SENTINEL_CANONICAL}`, "utf8").digest("hex");
    expect(A2_DIGEST_DOMAIN).toBe("teka-edu/recovery-code/v2");
    expect(a2Digest(U1, SENTINEL_CANONICAL)).toBe(expected);
    expect(/^[0-9a-f]{64}$/.test(expected)).toBe(true);
  });

  it("another account or another code gives another digest; malformed inputs are refused", () => {
    expect(a2Digest(U1, SENTINEL_CANONICAL) === a2Digest(U2, SENTINEL_CANONICAL)).toBe(false);
    expect(a2Digest(U1, SENTINEL_CANONICAL) === a2Digest(U1, "abcdefghijklmnopqrstuvw13")).toBe(false);
    for (const [u, c] of [
      ["ABCDEF12-1111-4111-8111-111111111111", SENTINEL_CANONICAL], // upper-case hex: not the stored id form
      ["not-a-uuid", SENTINEL_CANONICAL],
      [U1, SENTINEL],
      [U1, SENTINEL_CANONICAL.toUpperCase()],
      [U1, `${SENTINEL_CANONICAL}\n`],
    ] as const) {
      expect(() => a2Digest(u, c)).toThrow();
    }
  });
});

describe("bank: strict parser (prefix, 0..10 distinct lowercase hex digests)", () => {
  const ten = Array.from({ length: 10 }, (_, i) => hex64(i.toString(16)));
  it("accepts 0, 1 and 10 distinct digests; the exhausted bank is valid", () => {
    expect(parseA2Bank(A2_BANK_PREFIX)).toEqual([]);
    expect(parseA2Bank(`${A2_BANK_PREFIX}${hex64("a")}`)).toEqual([hex64("a")]);
    expect(parseA2Bank(`${A2_BANK_PREFIX}${ten.join(",")}`)?.length).toBe(10);
    expect(serializeA2Bank([])).toBe(A2_BANK_PREFIX);
    expect(isValidA2Bank(A2_BANK_PREFIX)).toBe(true);
  });

  it("refuses everything else (count, duplicates, case, length, separators, prefix, type)", () => {
    const bad: unknown[] = [
      `${A2_BANK_PREFIX}${[...ten, hex64("b")].join(",")}`,
      `${A2_BANK_PREFIX}${hex64("a")},${hex64("a")}`,
      `${A2_BANK_PREFIX}${hex64("A")}`,
      `${A2_BANK_PREFIX}${"a".repeat(63)}`,
      `${A2_BANK_PREFIX}${"a".repeat(65)}`,
      `${A2_BANK_PREFIX}${hex64("a")},`,
      `${A2_BANK_PREFIX},${hex64("a")}`,
      `${A2_BANK_PREFIX}${hex64("a")}, ${hex64("b")}`,
      `${A2_BANK_PREFIX} `,
      `${A2_BANK_PREFIX}\n`,
      `teka-rc1$${hex64("a")}`,
      `TEKA-RC2$${hex64("a")}`,
      `${A2_BANK_PREFIX}${hex64("g")}`,
      "",
      null,
      undefined,
      42,
    ];
    for (const v of bad) expect([String(v).slice(0, 12), parseA2Bank(v as string)]).toEqual([String(v).slice(0, 12), null]);
    expect(() => serializeA2Bank([hex64("a"), hex64("a")])).toThrow();
    expect(() => serializeA2Bank([...ten, hex64("b")])).toThrow();
    expect(() => serializeA2Bank(["xyz"])).toThrow();
  });

  it("the STORED value chooses the verifier: A2 prefix, legacy hex, anything else unknown", () => {
    expect(bankFormat(`${A2_BANK_PREFIX}${hex64("a")}`)).toBe("a2");
    expect(bankFormat(`${A2_BANK_PREFIX}corrupt`)).toBe("a2"); // prefix only: parseA2Bank decides validity
    expect(bankFormat("0123abcdef")).toBe("legacy");
    for (const v of ["", "[]", "$ba$xyz", "ABCDEF", "teka-rc2", null, undefined]) expect([String(v), bankFormat(v)]).toEqual([String(v), "unknown"]);
  });
});

describe("consumption: one digest, every stored digest compared, single use, account-bound (booleans only)", () => {
  it("a listed code matches in any accepted variant, leaves nine, and is never accepted again", () => {
    const { codes, stored } = newA2Bank(U1);
    const variants = [codes[3]!, codes[3]!.toUpperCase(), codes[3]!.replace(/-/g, ""), ` ${codes[3]!.replace(/-/g, " ")} `];
    expect(variants.every((v) => consumeA2Code(stored, U1, v).status === "matched")).toBe(true);
    const used = consumeA2Code(stored, U1, codes[3]!);
    if (used.status !== "matched") throw new Error("expected a match");
    expect(used.remaining === 9 && isValidA2Bank(used.stored)).toBe(true);
    expect(used.stored.includes(a2Digest(U1, codes[3]!.replace(/-/g, "")))).toBe(false);
    expect(consumeA2Code(used.stored, U1, codes[3]!).status === "no_match").toBe(true);
    expect(consumeA2Code(used.stored, U1, codes[4]!).status === "matched").toBe(true);
  });

  it("wrong, malformed or legacy-shaped input, another account's code, and a transplanted bank never match", () => {
    const a = newA2Bank(U1);
    const b = newA2Bank(U2);
    expect(consumeA2Code(a.stored, U1, b.codes[0]!).status === "no_match").toBe(true);
    expect(consumeA2Code(a.stored, U1, SENTINEL).status === "no_match").toBe(true);
    expect(consumeA2Code(a.stored, U1, "abCDe-12345").status === "malformed").toBe(true);
    expect(consumeA2Code(a.stored, U1, "").status === "malformed").toBe(true);
    // Bank of U1 copied onto U2: U1's codes do not verify for U2.
    expect(a.codes.every((c) => consumeA2Code(a.stored, U2, c).status === "no_match")).toBe(true);
  });

  it("the exhausted bank is valid but no code can match; consuming all ten leaves it; a corrupt bank fails closed", () => {
    const { codes, stored } = newA2Bank(U1);
    let bank = stored;
    for (const c of codes) {
      const r = consumeA2Code(bank, U1, c);
      if (r.status !== "matched") throw new Error("expected a match");
      bank = r.stored;
    }
    expect(bank === A2_BANK_PREFIX).toBe(true);
    expect(codes.every((c) => consumeA2Code(bank, U1, c).status === "no_match")).toBe(true);
    for (const corrupt of [`${A2_BANK_PREFIX}xyz`, `${A2_BANK_PREFIX}${hex64("a")},${hex64("a")}`]) {
      expect(consumeA2Code(corrupt, U1, codes[0]!).status).toBe("corrupt");
    }
    expect(consumeA2Code(stored, "not-a-uuid", codes[0]!).status).toBe("corrupt");
  });

  it("no early exit: every stored digest is compared with constantTimeEqual (static pin)", () => {
    const src = read("src/server/mfa/recovery-codes.ts").replace(/\s+/g, " ");
    const body = src.slice(src.indexOf("export function consumeA2Code"), src.indexOf("export async function readLegacyBank"));
    expect(body.includes("digests.forEach((d, i) => { if (constantTimeEqual(d, candidate) && matchedIndex === -1) matchedIndex = i; });")).toBe(true);
    expect(/\bbreak\b|\.find\(|\.some\(|\.indexOf\(candidate/.test(body)).toBe(false);
  });
});

describe("legacy bank reader and remaining counts (no 500 on an unreadable bank)", () => {
  it("legacy banks stay readable; an unreadable bank of either format counts as null", async () => {
    const codes = newLegacyRecoveryCodes();
    const legacy = await legacyBank(KEY, codes);
    expect(((await readLegacyBank(KEY, legacy)) ?? []).join() === codes.join()).toBe(true);
    expect(await readLegacyBank("x".repeat(48), legacy)).toBeNull();
    expect(await readLegacyBank(KEY, "abcd")).toBeNull();
    expect(await readLegacyBank(KEY, A2_BANK_PREFIX)).toBeNull();
    const a2 = newA2Bank(U1).stored;
    expect([await remainingRecoveryCodes(KEY, a2), await remainingRecoveryCodes(KEY, A2_BANK_PREFIX), await remainingRecoveryCodes(KEY, legacy)]).toEqual([10, 0, 10]);
    for (const v of [`${A2_BANK_PREFIX}xyz`, "abcd", "[]", "", null, undefined]) expect(await remainingRecoveryCodes(KEY, v)).toBeNull();
  });
});

describe("fixture-only operator path predicate (Root C1; FAKE classes, genuine-shaped strings)", () => {
  it("open only for the fictional_fixture class AND a lowercase .test address", () => {
    expect(operatorPathPermitted("fictional_fixture", "staff.a@exemple.test")).toBe(true);
    for (const cls of ["canonical_rehearsal", "canonical_local", "closed", "FICTIONAL_FIXTURE", "", null, undefined]) {
      expect([cls, operatorPathPermitted(cls, "staff.a@exemple.test")]).toEqual([cls, false]);
    }
    for (const email of ["owner@example.com", "owner@exemple.test.com", "STAFF@EXEMPLE.TEST", "a@.test", "a b@exemple.test", "", null]) {
      expect([email, operatorPathPermitted("fictional_fixture", email)]).toEqual([email, false]);
    }
  });

  const fakeTx = (answers: Record<string, unknown>[][]): { tx: Tx; calls: () => number } => {
    let n = 0;
    const tx = {
      execute: () => {
        const rows = answers[n] ?? [];
        n += 1;
        return Promise.resolve({ rows });
      },
    } as unknown as Tx;
    return { tx, calls: () => n };
  };

  it("the class is read from SQL each time; a missing helper or purpose table, or an unknown answer, is closed", async () => {
    expect(await mfaPurposeClass(fakeTx([[{ c: true, t: true }], [{ c: "fictional_fixture" }]]).tx)).toBe("fictional_fixture");
    expect(await mfaPurposeClass(fakeTx([[{ c: true, t: true }], [{ c: "canonical_rehearsal" }]]).tx)).toBe("canonical_rehearsal");
    expect(await mfaPurposeClass(fakeTx([[{ c: true, t: true }], [{ c: "something_else" }]]).tx)).toBe("closed");
    const missing = fakeTx([[{ c: false, t: false }]]);
    expect(await mfaPurposeClass(missing.tx)).toBe("closed");
    expect(missing.calls()).toBe(1); // the undefined helper is never called
    expect(await mfaPurposeClass(fakeTx([[{ c: true, t: false }]]).tx)).toBe("closed");
    expect(await mfaPurposeClass(fakeTx([[]]).tx)).toBe("closed");
  });

  it("a canonical-shaped class or a genuine address never opens it; a genuine address queries nothing", async () => {
    expect(await operatorPathOpen(fakeTx([[{ c: true, t: true }], [{ c: "fictional_fixture" }]]).tx, "staff.a@exemple.test")).toBe(true);
    expect(await operatorPathOpen(fakeTx([[{ c: true, t: true }], [{ c: "canonical_rehearsal" }]]).tx, "staff.a@exemple.test")).toBe(false);
    expect(await operatorPathOpen(fakeTx([[{ c: true, t: true }], [{ c: "canonical_local" }]]).tx, "staff.a@exemple.test")).toBe(false);
    const genuine = fakeTx([[{ c: true, t: true }], [{ c: "fictional_fixture" }]]);
    expect(await operatorPathOpen(genuine.tx, "owner@example.com")).toBe(false);
    expect(genuine.calls()).toBe(0);
  });
});
