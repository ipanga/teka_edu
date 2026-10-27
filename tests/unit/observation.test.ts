/**
 * Phase 3C.3 observation request contract (src/shared/contracts/observation.ts): strict body,
 * the four independent dimensions, and the private note counted in Unicode code points exactly
 * like PostgreSQL char_length (CHECK observation_note_check).
 */
import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "@/server/services/observations";
import { isLearningDay, isLearningUtcMicros } from "@/shared/contracts/learning-dates";
import { codePoints, NOTE_MAX_CODE_POINTS, normaliseNote, recordObservationBody } from "@/shared/contracts/observation";

const base = {
  competencyId: "TK-PS-MTH-QTY-03",
  observedOn: "2026-10-23",
  kind: "spontaneous",
  concept: "developing",
  comprehension: "understood",
  production: "words",
  help: "prompted",
  evidenceScope: "home",
};
const codes = (r: ReturnType<typeof recordObservationBody.safeParse>) => (r.success ? [] : r.error.issues.map((i) => i.message));

describe("recordObservationBody", () => {
  it("accepts the minimal body; refuses unknown fields, unknown values and impossible days", () => {
    expect(recordObservationBody.safeParse(base).success).toBe(true);
    expect(recordObservationBody.safeParse({ ...base, recordedAt: "2026-10-23T00:00:00Z" }).success).toBe(false);
    expect(recordObservationBody.safeParse({ ...base, recordedByUserId: "x" }).success).toBe(false);
    expect(recordObservationBody.safeParse({ ...base, concept: "mastered" }).success).toBe(false);
    expect(recordObservationBody.safeParse({ ...base, production: "mixed" }).success).toBe(false);
    expect(recordObservationBody.safeParse({ ...base, observedOn: "2026-02-30" }).success).toBe(false);
  });

  it("counts the note in code points (an emoji outside the BMP is ONE), 280 accepted and 281 refused", () => {
    const emoji = "🙂".repeat(NOTE_MAX_CODE_POINTS);
    expect([emoji.length, codePoints(emoji)]).toEqual([560, 280]);
    expect(recordObservationBody.safeParse({ ...base, note: emoji }).success).toBe(true);
    expect(codes(recordObservationBody.safeParse({ ...base, note: `${emoji}é` }))).toEqual(["note_too_long"]);
  });

  it("normalises CRLF and edges, blank is no note; control characters and lone surrogates are refused", () => {
    expect(normaliseNote("  a\r\nb\rc  ")).toBe("a\nb\nc");
    expect(normaliseNote(" \n\t ")).toBeNull();
    const parsed = recordObservationBody.parse({ ...base, note: "\tTrès bien\r\n" });
    expect(parsed.note).toBe("Très bien");
    expect(codes(recordObservationBody.safeParse({ ...base, note: "Bien\u0007" }))).toEqual(["note_invalid"]);
    expect(codes(recordObservationBody.safeParse({ ...base, note: "Bien \ud83d fin" }))).toEqual(["note_invalid"]);
  });
});

describe("history cursor", () => {
  it("round-trips and refuses anything else", () => {
    const c = { o: "2026-10-20", r: "2026-10-27T10:11:12.123456Z", i: "0f8fad5b-d9cb-469f-a165-70867728950e" };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
    for (const bad of ["", "bm9wZQ", Buffer.from('["2026-10-20","x","y"]').toString("base64url")]) expect(decodeCursor(bad)).toBeNull();
  });

  // C3-CURSOR-CALENDAR-VALIDATION: shapes that pass a regex but that PostgreSQL cannot cast.
  it("refuses impossible days, months, hours, minutes, seconds and year 0000 in either field; keeps all six microsecond digits as text", () => {
    const i = "0f8fad5b-d9cb-469f-a165-70867728950e";
    const craft = (o: string, r: string) => Buffer.from(JSON.stringify([o, r, i]), "utf8").toString("base64url");
    const r = "2026-10-27T10:11:12.123456Z";
    for (const [o, rr] of [
      ["2026-02-30", r],
      ["2026-13-01", r],
      ["0000-01-01", r],
      ["2026-10-20", "2026-02-30T10:11:12.123456Z"],
      ["2026-10-20", "2026-13-01T10:11:12.123456Z"],
      ["2026-10-20", "2026-10-27T25:11:12.123456Z"],
      ["2026-10-20", "2026-10-27T24:00:00.000000Z"],
      ["2026-10-20", "2026-10-27T10:60:12.123456Z"],
      ["2026-10-20", "2026-10-27T10:11:60.123456Z"],
      ["2026-10-20", "0000-01-01T00:00:00.000000Z"],
      ["2026-10-20", "2026-10-27T10:11:12.123Z"],
    ] as const) {
      expect(decodeCursor(craft(o, rr)), `${o} ${rr}`).toBeNull();
    }
    expect(decodeCursor(craft("2026-10-20", "2026-10-27T10:11:12.999999Z"))?.r).toBe("2026-10-27T10:11:12.999999Z");
    expect(decodeCursor(craft("0001-01-01", "9999-12-31T23:59:59.000001Z"))).toEqual({ o: "0001-01-01", r: "9999-12-31T23:59:59.000001Z", i });
  });
});

describe("learning dates (PostgreSQL-castable, checked before SQL)", () => {
  it("a real calendar day of year 0001-9999; a UTC microsecond timestamp with in-range fields", () => {
    for (const d of ["0001-01-01", "2024-02-29", "2026-10-23", "9999-12-31"]) expect(isLearningDay(d), d).toBe(true);
    for (const d of ["0000-01-01", "0000-12-31", "2026-02-29", "2026-02-30", "2026-13-01", "2026-00-10", "2026-10-00", "26-10-23", "2026-10-23T00:00:00Z"]) expect(isLearningDay(d), d).toBe(false);
    expect(isLearningUtcMicros("2026-10-27T00:00:00.000000Z")).toBe(true);
    expect(isLearningUtcMicros("2026-10-27T23:59:59.999999Z")).toBe(true);
    for (const t of ["2026-10-27T24:00:00.000000Z", "2026-10-27T23:60:00.000000Z", "2026-10-27T23:59:60.000000Z", "0000-01-01T00:00:00.000000Z", "2026-10-27T23:59:59.999999+01:00"]) {
      expect(isLearningUtcMicros(t), t).toBe(false);
    }
    expect(recordObservationBody.safeParse({ ...base, observedOn: "0000-01-01" }).success).toBe(false);
  });
});
