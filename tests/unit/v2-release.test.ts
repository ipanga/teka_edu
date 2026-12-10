/**
 * TEKA-V2-P05B: the release capability is closed by default and the clock has no fallback date.
 * Fake transaction only: no database. The SQL of migration 0026 (RLS, triggers) is NOT exercised here.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import type { ContextTx } from "@/server/db/context";
import { canUseV2, canUseV2Foundations, canUseV2Release } from "@/server/v2/feature";
import { pilotClock } from "@/server/v2/release/clock";

const URL_OK = "postgres://teka_app:x@127.0.0.1:5433/teka_test_v2abc1";
const RELEASE = { TEKA_V2_RELEASE: "canonical_pilot", TEKA_V2_RELEASE_CONFIRM: "invited_households_only" };
const PROD = { ...RELEASE, TEKA_ENV: "production" };
const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";

function fakeTx(...answers: unknown[][]) {
  const execute = vi.fn();
  for (const rows of answers) execute.mockResolvedValueOnce({ rows });
  return { tx: { execute } as unknown as ContextTx, execute };
}

describe("release capability", () => {
  it("is closed by default and with any partial or inexact opt-in", () => {
    for (const env of [
      {},
      { TEKA_ENV: "production" },
      { TEKA_ENV: "production", TEKA_V2_RELEASE: "canonical_pilot" },
      { TEKA_ENV: "production", TEKA_V2_RELEASE_CONFIRM: "invited_households_only" },
      { ...PROD, TEKA_V2_RELEASE: "canonical_pilot " },
      { ...PROD, TEKA_ENV: "local" },
      { ...PROD, TEKA_V2_FOUNDATION: "fixture" },
      { ...RELEASE, TEKA_ENV: "test" },
    ]) {
      expect(canUseV2Release(env)).toBe(false);
      expect(canUseV2(env)).toBe(false);
    }
  });

  it("opens only with both exact values, and never opens the fixture path in production", () => {
    expect(canUseV2Release(PROD)).toBe(true);
    expect(canUseV2Release({ ...RELEASE, TEKA_ENV: "test", DATABASE_URL: URL_OK })).toBe(true);
    expect(canUseV2Foundations(PROD)).toBe(false);
  });
});

describe("canonical shared media bundle", () => {
  it("needs the exact reviewed digest; unset or malformed means no common assets", async () => {
    const { loadPilotMediaIndex } = await import("@/server/v2/pilot/media");
    const root = mkdtempSync(path.join(tmpdir(), "teka-release-common-"));
    try {
      const asset = {
        mediaId: "MED2-COMMON-0001",
        version: 1,
        sha256: "a".repeat(64),
        bytes: 100,
        releaseEligibility: "invited_household_pilot",
        kind: "illustration",
        mime: "image/png",
        altFr: "Une mascotte",
        widthPx: 128,
        heightPx: 128,
      };
      const manifest = JSON.stringify({ schema: "teka-v2-release-media/1", assets: [asset] });
      writeFileSync(path.join(root, "manifest.json"), manifest);
      const digest = createHash("sha256").update(manifest).digest("hex");
      const REL = { ...PROD, TEKA_V2_RELEASE_MEDIA_ROOT: root };
      expect(await loadPilotMediaIndex(REL)).toMatchObject({ ok: false, reason: "root_unset" });
      for (const bad of ["", digest.toUpperCase(), "abc"]) {
        expect(await loadPilotMediaIndex({ ...REL, TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256: bad })).toMatchObject({ ok: false, reason: "root_unset" });
      }
      expect(await loadPilotMediaIndex({ ...REL, TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256: "0".repeat(64) })).toMatchObject({ ok: false, reason: "manifest_invalid", issues: ["sha256:not_approved"] });
      expect((await loadPilotMediaIndex({ ...REL, TEKA_V2_RELEASE_COMMON_MANIFEST_SHA256: digest })).ok).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("pilot clock", () => {
  it("is closed, without any query, when no capability is on", async () => {
    const { tx, execute } = fakeTx();
    expect(await pilotClock(tx, HOUSEHOLD, { TEKA_ENV: "production" })).toBeNull();
    expect(execute).not.toHaveBeenCalled();
  });

  it("is closed without the release schema or without a current invitation", async () => {
    expect(await pilotClock(fakeTx([{ ok: false }]).tx, HOUSEHOLD, PROD)).toBeNull();
    expect(await pilotClock(fakeTx([{ ok: true }], []).tx, HOUSEHOLD, PROD)).toBeNull();
  });

  it("answers the household zone's civil date from the instant (Kinshasa / Lubumbashi midnight)", async () => {
    const at = Date.parse("2027-01-10T22:30:00Z");
    const kin = await pilotClock(fakeTx([{ ok: true }], [{ time_zone: "Africa/Kinshasa" }]).tx, HOUSEHOLD, PROD, at);
    const lub = await pilotClock(fakeTx([{ ok: true }], [{ time_zone: "Africa/Lubumbashi" }]).tx, HOUSEHOLD, PROD, at);
    expect(kin).toEqual({ mode: "canonical", day: "2027-01-10", timeZone: "Africa/Kinshasa", programme: null });
    expect(lub).toEqual({ mode: "canonical", day: "2027-01-11", timeZone: "Africa/Lubumbashi", programme: null });
  });

  // TEKA-V2-P09A (migration 0032): the pilot programme row adds the household's pilot day; an unreadable table closes.
  it("carries the pilot day of a recorded programme; an unreadable programme table is closed", async () => {
    const at = Date.parse("2026-12-16T10:00:00Z"); // Wednesday
    const row = [{ first_lesson_date: "2026-09-01", last_lesson_date: "2026-09-11", starts_on: "2026-12-14" }];
    const invited = [{ time_zone: "Africa/Kinshasa", invited_at: new Date("2026-12-01T08:00:00Z") }];
    const c = await pilotClock(fakeTx([{ ok: true, programme: "readable" }], invited, row).tx, HOUSEHOLD, PROD, at);
    expect(c).toEqual({ mode: "canonical", day: "2026-12-16", timeZone: "Africa/Kinshasa", programme: { pilotDay: 3, firstLessonDate: "2026-09-01", lastLessonDate: "2026-09-11", notAfter: "2026-12-16" } });
    const late = [{ time_zone: "Africa/Kinshasa", invited_at: "2026-12-16T07:00:00Z" }];
    expect((await pilotClock(fakeTx([{ ok: true, programme: "readable" }], late, row).tx, HOUSEHOLD, PROD, at))?.mode).toBe("canonical");
    expect(await pilotClock(fakeTx([{ ok: true, programme: "readable" }], late, row).tx, HOUSEHOLD, PROD, at)).toMatchObject({ programme: { pilotDay: 1 } });
    expect(await pilotClock(fakeTx([{ ok: true, programme: "readable" }], invited, []).tx, HOUSEHOLD, PROD, at)).toMatchObject({ programme: null });
    // Before starts_on the pilot day is 0: the family code closes the view (review 11 m3).
    const ahead = [{ first_lesson_date: "2026-09-01", last_lesson_date: "2026-09-11", starts_on: "2026-12-17" }];
    expect(await pilotClock(fakeTx([{ ok: true, programme: "readable" }], invited, ahead).tx, HOUSEHOLD, PROD, at)).toMatchObject({ programme: { pilotDay: 0 } });
    // Review 11 m2: to_regclass is only reached once USAGE on the schema is known (it raises without USAGE on PG17).
    const probe = fakeTx([{ ok: false, programme: "absent" }]);
    expect(await pilotClock(probe.tx, HOUSEHOLD, PROD, at)).toBeNull();
    const first: unknown = probe.execute.mock.calls[0]?.[0];
    if (!(first instanceof SQL)) throw new Error("expected the presence query");
    expect(new PgDialect().sqlToQuery(first).sql.replace(/\s+/g, " ")).toMatch(/case when not s\.ok then 'absent' when pg_catalog\.to_regclass/);
    const { tx, execute } = fakeTx([{ ok: true, programme: "unreadable" }]);
    expect(await pilotClock(tx, HOUSEHOLD, PROD, at)).toBeNull();
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("canonical admission asks the database read switch (family_read; family_progress too for writes)", async () => {
    const dialect = new PgDialect();
    const query = async (write?: boolean) => {
      const f = fakeTx([{ ok: true }], [{ time_zone: "Africa/Kinshasa" }]);
      await pilotClock(f.tx, HOUSEHOLD, PROD, Date.parse("2027-01-10T10:00:00Z"), write);
      const admission: unknown = f.execute.mock.calls[1]?.[0];
      if (!(admission instanceof SQL)) throw new Error("expected the admission query to be the second execute call");
      return dialect.sqlToQuery(admission);
    };
    const read = await query();
    expect(read.sql).toContain("teka_v2_pilot.family_open(");
    expect(read.params).toEqual([HOUSEHOLD, false]);
    expect((await query(true)).params).toEqual([HOUSEHOLD, true]);
  });

  it("keeps the fixture day for the fixture capability, without a query", async () => {
    const { tx, execute } = fakeTx();
    expect(await pilotClock(tx, HOUSEHOLD, { TEKA_V2_FOUNDATION: "fixture", TEKA_ENV: "test", DATABASE_URL: URL_OK })).toEqual({ mode: "fixture", day: "2026-09-03", timeZone: null });
    expect(execute).not.toHaveBeenCalled();
  });
});
