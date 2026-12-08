/**
 * TEKA-V2-P07B1 enrollment stream: the canonical class rule (TD-1, src/server/services/child-class.ts) and the identity of
 * the 0028 emergency down script (docs/v2-phase07b1/enrollment/rollback-0028.sql).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ARCHIVED_CLASS_HIDDEN, classLabel, managedByV2Message, NO_CLASSES, v1LevelSuperseded, type ChildClasses } from "@/server/services/child-class";

const classes = (entries: [string, "PS" | "MS" | "GS"][], v2Household = entries.length > 0): ChildClasses => ({
  byChild: new Map(entries.map(([id, grade]) => [id, { grade, academicYearId: "2026-2027" }])),
  v2Household,
});

describe("canonical class (TD-1)", () => {
  it("the open V2 class wins over the V1 level: a V2 Moyenne Section child with a V1 placeholder PS reads « Moyenne Section »", () => {
    const c = classes([
      ["bisi", "MS"],
      ["kito", "GS"],
    ]);
    expect(classLabel(c, { id: "bisi", archived: false, v1Level: "PS" })).toBe("Moyenne Section");
    expect(classLabel(c, { id: "kito", archived: false, v1Level: "PS" })).toBe("Grande Section");
  });

  it("without a V2 class: the V1 level (V1 households unchanged), else « Sans inscription »", () => {
    expect(classLabel(NO_CLASSES, { id: "a", archived: false, v1Level: "PS" })).toBe("Petite Section");
    expect(classLabel(NO_CLASSES, { id: "a", archived: false, v1Level: "GS" })).toBe("Grande Section");
    expect(classLabel(NO_CLASSES, { id: "a", archived: false, v1Level: null })).toBe("Sans inscription");
    expect(classLabel(NO_CLASSES, { id: "a", archived: true, v1Level: "PS" })).toBe("Petite Section");
  });

  it("an archived child of a V2 household (its sidecar is not readable) never shows a possible placeholder level", () => {
    expect(classLabel(classes([["other", "PS"]]), { id: "gone", archived: true, v1Level: "PS" })).toBe(ARCHIVED_CLASS_HIDDEN);
  });

  it("the V1 level is superseded exactly when an open V2 class differs from it", () => {
    expect(v1LevelSuperseded({ grade: "MS" }, "PS")).toBe(true);
    expect(v1LevelSuperseded({ grade: "GS" }, "PS")).toBe(true);
    expect(v1LevelSuperseded({ grade: "PS" }, "PS")).toBe(false);
    expect(v1LevelSuperseded(null, "PS")).toBe(false);
    expect(v1LevelSuperseded(undefined, null)).toBe(false);
    expect(v1LevelSuperseded({ grade: "MS" }, null)).toBe(true);
    expect(managedByV2Message("Bisi", "MS")).toContain("Bisi (Moyenne Section)");
  });
});

describe("docs/v2-phase07b1/enrollment/rollback-0028.sql identifies 0028 by its digest", () => {
  it("the hash literal of the down script is the SHA-256 of the 0028 file, and the journal 'when' matches", () => {
    const root = path.resolve(import.meta.dirname, "../..");
    const sql = readFileSync(path.join(root, "src/server/db/migrations/0028_v2_resume_and_history.sql"), "utf8");
    const down = readFileSync(path.join(root, "docs/v2-phase07b1/enrollment/rollback-0028.sql"), "utf8");
    const journal = JSON.parse(readFileSync(path.join(root, "src/server/db/migrations/meta/_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
    const want = createHash("sha256").update(sql).digest("hex");
    expect(down.match(/'([0-9a-f]{64})'/g)).toEqual([`'${want}'`]);
    const when = journal.entries.find((e) => e.tag === "0028_v2_resume_and_history")!.when;
    expect(down.match(/created_at = (\d+)/g)?.every((m) => m === `created_at = ${when}`)).toBe(true);
  });
});
