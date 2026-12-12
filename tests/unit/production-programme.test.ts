/**
 * Phase 09-A review #15 MAJOR-1: `run.ts pilot-programme` (the production path for the pilot programme row, through
 * teka-dbops.sh migrator): strict parsing and value validation, before any connection. The database behaviour is in
 * tests/integration/production-programme.test.ts and the operator rig (operator.sh b2_programme_*).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { missingPairs } from "../../scripts/db/production/allow-missing-from-package";
import { parseAllowances, PROGRAMME_WINDOW, requireCoverage, validateExtension, validateProgramme } from "../../scripts/db/production/programme-lib";
import { parseCommand } from "../../scripts/db/production/run-lib";

const EXT = ["pilot-programme", "extend", "--last-lesson-date", "2026-09-30", "--recorded-by", "operateur", "--reference", "paquet septembre"];
const REC = ["pilot-programme", "record", "--starts-on", "2026-12-15", "--recorded-by", "operateur", "--reference", "decision 2026-12-11"];

describe("run.ts pilot-programme", () => {
  it("parses record (dry run by default), remove and verify", () => {
    expect(parseCommand(REC)).toEqual({
      op: "pilot-programme",
      programme: { action: "record", execute: false, startsOn: "2026-12-15", recordedBy: "operateur", reference: "decision 2026-12-11", allowMissing: [], allowShrink: false },
    });
    // Fix check 10-A MAJOR-1: no default last date in the command (the recorded one is kept); explicit flags only.
    expect(parseCommand(REC)).not.toHaveProperty("programme.lastLessonDate");
    expect(parseCommand([...REC, "--allow-missing", "GS:2026-09-15", "--allow-shrink"])).toMatchObject({ programme: { allowMissing: ["GS:2026-09-15"], allowShrink: true } });
    expect(parseCommand([...REC, "--last-lesson-date", "2027-07-02"])).toMatchObject({ programme: { action: "record", lastLessonDate: "2027-07-02" } });
    expect(parseCommand([...REC, "--execute"])).toMatchObject({ programme: { action: "record", execute: true } });
    expect(parseCommand(["pilot-programme", "remove"])).toEqual({ op: "pilot-programme", programme: { action: "remove", execute: false } });
    expect(parseCommand(["pilot-programme", "remove", "--execute"])).toEqual({ op: "pilot-programme", programme: { action: "remove", execute: true } });
    expect(parseCommand(["pilot-programme", "verify"])).toEqual({ op: "pilot-programme", programme: { action: "verify", execute: false } });
    expect(PROGRAMME_WINDOW).toEqual({ first: "2026-09-01", last: "2026-09-11", schoolYearLast: "2027-07-02" });
    // Phase 10-A: extend (the last lesson date only).
    expect(parseCommand(EXT)).toEqual({ op: "pilot-programme", programme: { action: "extend", execute: false, lastLessonDate: "2026-09-30", recordedBy: "operateur", reference: "paquet septembre", allowMissing: [] } });
    // TD-88: repeatable and comma-separated; normalised to one sorted (date, then PS/MS/GS) distinct list.
    expect(parseCommand([...EXT, "--allow-missing", "GS:2026-09-15,PS:2026-09-14", "--allow-missing", "PS:2026-09-15"])).toMatchObject({
      programme: { action: "extend", allowMissing: ["PS:2026-09-14", "PS:2026-09-15", "GS:2026-09-15"] },
    });
    expect(parseCommand([...EXT, "--execute"])).toMatchObject({ programme: { action: "extend", execute: true } });
  });

  it("refuses bad shapes and values before any connection, without echoing them", () => {
    const bad: string[][] = [
      ["pilot-programme"],
      ["pilot-programme", "drop"],
      ["pilot-programme", "verify", "--execute"],
      ["pilot-programme", "remove", "--starts-on", "2026-12-15"],
      ["pilot-programme", "record", "--starts-on", "2026-12-15", "--recorded-by", "x"],
      [...REC, "--starts-on", "2026-12-16"],
      REC.map((a) => (a === "2026-12-15" ? "2026-09-05" : a)),
      REC.map((a) => (a === "2026-12-15" ? "2026-02-30" : a)),
      REC.map((a) => (a === "2026-12-15" ? "2027-09-01" : a)),
      REC.map((a) => (a === "operateur" ? "   " : a)),
      REC.map((a) => (a === "decision 2026-12-11" ? "x\ty" : a)),
      REC.map((a) => (a === "operateur" ? "o".repeat(121) : a)),
      [...REC, "--last-lesson-date", "2026-09-10"],
      [...REC, "--last-lesson-date", "2027-07-05"],
      [...REC, "--last-lesson-date", "2026-13-01"],
      ["pilot-programme", "extend", "--recorded-by", "x", "--reference", "y"],
      ["pilot-programme", "extend", ...EXT.slice(2), "--starts-on", "2026-12-15"],
      EXT.map((a) => (a === "2026-09-30" ? "2026-09-05" : a)),
      EXT.map((a) => (a === "2026-09-30" ? "2027-08-01" : a)),
      EXT.map((a) => (a === "paquet septembre" ? "x\ty" : a)),
      ["pilot-programme", "remove", "--last-lesson-date", "2026-09-30"],
      [...REC, "--allow-shrink", "--allow-shrink"],
      [...EXT, "--allow-shrink"],
      [...EXT, "--allow-unpublished"],
      [...REC, "--allow-unpublished"],
      [...EXT, "--allow-missing"],
      [...EXT, "--allow-missing", "--execute"],
      [...EXT, "--allow-missing", "GS:2026-09-15", "--allow-missing", "GS:2026-09-15"],
      [...EXT, "--allow-missing", "GS:2026-09-15,GS:2026-09-15"],
      [...EXT, "--allow-missing", "gs:2026-09-15"],
      [...EXT, "--allow-missing", "CP:2026-09-15"],
      [...EXT, "--allow-missing", "GS:2026-09-31"],
      [...EXT, "--allow-missing", "GS:2026-09-11"],
      [...EXT, "--allow-missing", "GS:2027-07-05"],
      [...EXT, "--allow-missing", "GS:2026-09-15,"],
      [...EXT, "--allow-missing", "GS:2026-09-15 "],
      ["pilot-programme", "remove", "--allow-missing", "GS:2026-09-15"],
      ["pilot-programme", "verify", "--allow-missing", "GS:2026-09-15"],
    ];
    for (const argv of bad) {
      let msg = "";
      try {
        parseCommand(argv);
      } catch (e) {
        msg = (e as Error).message;
      }
      expect(msg, argv.join(" ")).toMatch(/^usage: /);
      expect(msg).not.toContain("x\ty");
    }
    expect(validateProgramme({ startsOn: "2026-12-15", recordedBy: "  a  ", reference: " b " })).toEqual({ startsOn: "2026-12-15", recordedBy: "a", reference: "b", allowMissing: [], allowShrink: false });
    expect(validateExtension({ lastLessonDate: "2027-07-02", recordedBy: " a ", reference: "b" })).toEqual({ lastLessonDate: "2027-07-02", recordedBy: "a", reference: "b", allowMissing: [] });
  });

  it("TD-88: --allow-unpublished is refused with the replacement named; allowances end on 2026-09-30", () => {
    expect(() => parseCommand([...EXT, "--allow-unpublished"])).toThrow(/withdrawn \(TD-88\).*--allow-missing GRADE:YYYY-MM-DD/);
    // Owner decision 2026-12-12: exceptions only for the September 2026 extension.
    expect(parseAllowances(["PS:2026-09-30"])).toEqual(["PS:2026-09-30"]);
    expect(() => parseAllowances(["PS:2026-10-01"])).toThrow(/September 2026 extension only/);
    expect(() => parseCommand([...EXT, "--allow-missing", "GS:2026-10-01"])).toThrow(/^usage: .*September 2026 extension only/);
  });

  it("TD-88: the missing set must EQUAL the allowed set (unlisted and stale pairs both refuse; no enrolled route refuses)", () => {
    const cov = { routes: 1, grades: ["GS"], missing: ["GS:2026-09-15", "GS:2026-09-17"], publishedThrough: "2026-09-16" };
    expect(() => requireCoverage(cov, ["GS:2026-09-15", "GS:2026-09-17"])).not.toThrow();
    expect(() => requireCoverage(cov, ["GS:2026-09-15"])).toThrow(/1 unpublished lesson day\(s\).*GS:2026-09-17/);
    expect(() => requireCoverage(cov, ["GS:2026-09-15", "GS:2026-09-17", "MS:2026-09-15"])).toThrow(/1 --allow-missing pair\(s\) are not missing.*MS:2026-09-15/);
    expect(() => requireCoverage(cov, [])).toThrow(/programme_unpublished/);
    expect(() => requireCoverage({ routes: 1, grades: ["GS"], missing: [], publishedThrough: "2026-09-30" }, [])).not.toThrow();
    expect(() => requireCoverage({ routes: 0, grades: [], missing: [], publishedThrough: null }, [])).toThrow(/programme_no_routes/);
  });

  it("TD-88: derives the September --allow-missing list from a package (eligible dates minus the package's editions)", () => {
    const eligible = ["2026-09-11", "2026-09-14", "2026-09-15", "2026-09-16", "2026-09-30"];
    const pkg = { editions: [{ grade: "PS", date: "2026-09-14" }, { grade: "GS", date: "2026-09-16" }, { grade: "MS", date: "2026-09-30" }] };
    expect(missingPairs(eligible, pkg, { after: "2026-09-11", to: "2026-09-30", grades: ["PS", "GS"] })).toEqual([
      "GS:2026-09-14",
      "PS:2026-09-15",
      "GS:2026-09-15",
      "PS:2026-09-16",
      "PS:2026-09-30",
      "GS:2026-09-30",
    ]);
    expect(() => missingPairs(eligible, { editions: [{ grade: "PS", date: "2026-09-13" }] }, { after: "2026-09-11", to: "2026-09-30", grades: ["PS"] })).toThrow(/not an eligible date/);
    expect(() => missingPairs(eligible, { editions: [{ grade: "PS", date: "2026-09-11" }] }, { after: "2026-09-11", to: "2026-09-30", grades: ["PS"] })).toThrow(/outside/);
  });

  it("locks the switch rows, checks current_user AND session_user, writes every column with parameters, never writes a switch", () => {
    const src = readFileSync(new URL("../../scripts/db/production/programme-lib.ts", import.meta.url), "utf8");
    expect(src).toContain("for share");
    expect(src).toMatch(/w\.cu !== "teka_migrator" \|\| w\.su !== "teka_migrator" \|\| w\.sup/);
    for (const c of ["first_lesson_date", "last_lesson_date", "starts_on", "recorded_by", "reference", "recorded_at"]) expect(src).toContain(`${c} = excluded.${c}`);
    expect(src).not.toMatch(/(update|insert into|delete from)\s+teka_v2\w*\.runtime_toggle/i);
  });
});
