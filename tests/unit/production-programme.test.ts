/**
 * Phase 09-A review #15 MAJOR-1: `run.ts pilot-programme` (the production path for the pilot programme row, through
 * teka-dbops.sh migrator): strict parsing and value validation, before any connection. The database behaviour is in
 * tests/integration/production-programme.test.ts and the operator rig (operator.sh b2_programme_*).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PROGRAMME_WINDOW, validateProgramme } from "../../scripts/db/production/programme-lib";
import { parseCommand } from "../../scripts/db/production/run-lib";

const REC = ["pilot-programme", "record", "--starts-on", "2026-12-15", "--recorded-by", "operateur", "--reference", "decision 2026-12-11"];

describe("run.ts pilot-programme", () => {
  it("parses record (dry run by default), remove and verify", () => {
    expect(parseCommand(REC)).toEqual({
      op: "pilot-programme",
      programme: { action: "record", execute: false, startsOn: "2026-12-15", recordedBy: "operateur", reference: "decision 2026-12-11" },
    });
    expect(parseCommand([...REC, "--execute"])).toMatchObject({ programme: { action: "record", execute: true } });
    expect(parseCommand(["pilot-programme", "remove"])).toEqual({ op: "pilot-programme", programme: { action: "remove", execute: false } });
    expect(parseCommand(["pilot-programme", "remove", "--execute"])).toEqual({ op: "pilot-programme", programme: { action: "remove", execute: true } });
    expect(parseCommand(["pilot-programme", "verify"])).toEqual({ op: "pilot-programme", programme: { action: "verify", execute: false } });
    expect(PROGRAMME_WINDOW).toEqual({ first: "2026-09-01", last: "2026-09-11" });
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
    expect(validateProgramme({ startsOn: "2026-12-15", recordedBy: "  a  ", reference: " b " })).toEqual({ startsOn: "2026-12-15", recordedBy: "a", reference: "b" });
  });

  it("locks the switch rows, checks current_user AND session_user, writes every column with parameters, never writes a switch", () => {
    const src = readFileSync(new URL("../../scripts/db/production/programme-lib.ts", import.meta.url), "utf8");
    expect(src).toContain("for share");
    expect(src).toMatch(/w\.cu !== "teka_migrator" \|\| w\.su !== "teka_migrator" \|\| w\.sup/);
    for (const c of ["first_lesson_date", "last_lesson_date", "starts_on", "recorded_by", "reference", "recorded_at"]) expect(src).toContain(`${c} = excluded.${c}`);
    expect(src).not.toMatch(/(update|insert into|delete from)\s+teka_v2\w*\.runtime_toggle/i);
  });
});
