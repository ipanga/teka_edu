/**
 * Phase 09-A review #15 MAJOR-1: `run.ts pilot-programme` (the production path for the pilot programme row, through
 * teka-dbops.sh migrator): strict parsing and value validation, before any connection. The database behaviour is in
 * tests/integration/production-programme.test.ts and the operator rig (operator.sh b2_programme_*).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { missingPairs } from "../../scripts/db/production/allow-missing-from-package";
import { ALLOWANCE_DECISIONS, allowanceBound, parseAllowances, PROGRAMME_WINDOW, requireCoverage, validateExtension, validateProgramme } from "../../scripts/db/production/programme-lib";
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

  describe("owner decision 2026-12-20: a later allowance bound only through a cited, recorded owner decision", () => {
    // The household's October extension (enrolled grade PS), as the owner will run it.
    const OCT = ["PS:2026-10-02", "PS:2026-10-06", "PS:2026-10-13", "PS:2026-10-15", "PS:2026-10-16", "PS:2026-10-20", "PS:2026-10-21", "PS:2026-10-22", "PS:2026-10-26", "PS:2026-10-29"];
    const OCT_EXT = ["pilot-programme", "extend", "--last-lesson-date", "2026-10-30", "--recorded-by", "operateur", "--allow-missing", OCT.join(",")];
    const ref = (r: string) => [...OCT_EXT, "--reference", r];
    const usage = (argv: string[]) => {
      try {
        parseCommand(argv);
        return "ok";
      } catch (e) {
        return (e as Error).message;
      }
    };

    it("the decision table is exactly the two owner decisions, never past the last school day", () => {
      expect(ALLOWANCE_DECISIONS).toEqual({ "2026-12-12": "2026-09-30", "2026-12-20": "2027-07-02" });
      expect(Object.isFrozen(ALLOWANCE_DECISIONS)).toBe(true);
      for (const last of Object.values(ALLOWANCE_DECISIONS)) expect(last <= PROGRAMME_WINDOW.schoolYearLast).toBe(true);
      expect(allowanceBound("paquet septembre")).toEqual({ decision: "2026-12-12", last: "2026-09-30" });
      expect(allowanceBound("x owner-decision:2026-12-20 y")).toEqual({ decision: "2026-12-20", last: "2027-07-02" });
      // The same decision cited twice is one citation.
      expect(allowanceBound("owner-decision:2026-12-20 / owner-decision:2026-12-20")).toEqual({ decision: "2026-12-20", last: "2027-07-02" });
    });

    it("September stays accepted with or without a citation (default bound unchanged)", () => {
      expect(parseCommand([...EXT, "--allow-missing", "PS:2026-09-30"])).toMatchObject({ programme: { allowMissing: ["PS:2026-09-30"], reference: "paquet septembre" } });
      expect(usage([...EXT.slice(0, -1), "owner-decision:2026-12-12 paquet", "--allow-missing", "PS:2026-09-30"])).toBe("ok");
      expect(usage([...EXT.slice(0, -1), "owner-decision:2026-12-20 paquet", "--allow-missing", "PS:2026-09-30"])).toBe("ok");
    });

    it("the October list is accepted ONLY with the 2026-12-20 decision cited in --reference", () => {
      const ok = parseCommand(ref("owner-decision:2026-12-20 octobre 2026 PS"));
      expect(ok).toEqual({
        op: "pilot-programme",
        programme: { action: "extend", execute: false, lastLessonDate: "2026-10-30", recordedBy: "operateur", reference: "owner-decision:2026-12-20 octobre 2026 PS", allowMissing: OCT },
      });
      // No citation: the default (September only) refuses, naming how to cite a decision.
      expect(usage(ref("paquet octobre"))).toMatch(/^usage: .*September 2026 extension only.*owner-decision:YYYY-MM-DD/);
      // Citing the September decision explicitly: refused too.
      expect(usage(ref("owner-decision:2026-12-12 paquet octobre"))).toMatch(/^usage: .*September 2026 extension only/);
      // record follows the same rule.
      expect(usage([...REC.slice(0, -1), "owner-decision:2026-12-20", "--last-lesson-date", "2026-10-30", "--allow-missing", OCT.join(",")])).toBe("ok");
      expect(usage([...REC, "--last-lesson-date", "2026-10-30", "--allow-missing", OCT.join(",")])).toMatch(/^usage: .*September 2026 extension only/);
    });

    it("a citation of an unrecorded decision, or two decisions, is refused (also without allowances)", () => {
      for (const r of ["owner-decision:2026-12-21 octobre", "owner-decision:2027-01-05", "owner-decision:2026-12-20 owner-decision:2026-12-12"]) {
        expect(usage(ref(r)), r).toMatch(/^usage: .*(not recorded|more than one owner decision)/);
        expect(usage([...EXT.slice(0, -1), r]), r).toMatch(/^usage: /);
      }
      // Only a whole-token citation counts: these are not citations (default bound, October refused).
      for (const r of ["xowner-decision:2026-12-20", "not-owner-decision:2026-12-20", "owner-decision:2026-12-200"]) {
        expect(allowanceBound(r), r).toEqual({ decision: "2026-12-12", last: "2026-09-30" });
        expect(usage(ref(r)), r).toMatch(/^usage: .*September 2026 extension only/);
      }
      expect(allowanceBound("(owner-decision:2026-12-20)")).toEqual({ decision: "2026-12-20", last: "2027-07-02" });
      expect(() => allowanceBound("owner-decision:2026-12-21")).toThrow(/not recorded \(recorded: 2026-12-12, 2026-12-20\)/);
      // The refusal never echoes the reference text.
      expect(usage(ref("owner-decision:2026-12-21 SECRET-TEXT"))).not.toContain("SECRET-TEXT");
    });

    it("a date after the last school day is refused even with the decision", () => {
      expect(usage([...ref("owner-decision:2026-12-20"), "--allow-missing", "PS:2027-07-05"])).toMatch(/^usage: .*within 2026-09-12 … 2027-07-02/);
      expect(usage(["pilot-programme", "extend", "--last-lesson-date", "2027-07-05", "--recorded-by", "o", "--reference", "owner-decision:2026-12-20"])).toMatch(/^usage: .*--last-lesson-date must be within/);
      expect(parseAllowances(["PS:2027-07-02"], allowanceBound("owner-decision:2026-12-20"))).toEqual(["PS:2027-07-02"]);
    });

    it("a wrong or missing list is still refused by the exact-equality rule (database set vs list)", () => {
      const cov = { routes: 1, grades: ["PS"], missing: OCT, publishedThrough: "2026-10-30" };
      expect(() => requireCoverage(cov, OCT)).not.toThrow();
      expect(() => requireCoverage(cov, [])).toThrow(/10 unpublished lesson day\(s\)/);
      expect(() => requireCoverage(cov, OCT.slice(1))).toThrow(/1 unpublished lesson day\(s\).*PS:2026-10-02/);
      expect(() => requireCoverage(cov, [...OCT, "PS:2026-10-01"])).toThrow(/1 --allow-missing pair\(s\) are not missing.*PS:2026-10-01/);
      expect(() => requireCoverage(cov, [...OCT.slice(1), "PS:2026-10-05"])).toThrow(/programme_unpublished/);
    });

    it("the package list helper uses the decision bound", () => {
      const eligible = ["2026-09-30", "2026-10-01", "2026-10-02"];
      const pkg = { editions: [{ grade: "PS", date: "2026-10-01" }] };
      expect(() => missingPairs(eligible, pkg, { after: "2026-09-30", to: "2026-10-02", grades: ["PS"] })).toThrow(/September 2026 extension only/);
      expect(missingPairs(eligible, pkg, { after: "2026-09-30", to: "2026-10-02", grades: ["PS"], bound: allowanceBound("owner-decision:2026-12-20") })).toEqual(["PS:2026-10-02"]);
    });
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
