/**
 * TEKA-V2-P07C, owner decision 6: one neutral wording, used by the calendar, the library and the progress page, for a
 * lesson completed in an EARLIER class; the old « déjà terminé » / « terminé » rendering of earlier completion is gone.
 * (Behaviour: tests/integration/v2-pilot-family.test.ts « decision 6 ».)
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DONE_EARLIER_FR } from "../../src/components/v2/pilot-library/earlier";

const ROOT = path.resolve(import.meta.dirname, "../..");
const src = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("earlier-class marker", () => {
  it("is neutral wording, never « terminé »", () => {
    expect(DONE_EARLIER_FR).toBe("fait dans une classe précédente");
    expect(DONE_EARLIER_FR).not.toMatch(/termin|fini/i);
  });
  it.each(["src/app/app/pilote/calendrier/page.tsx", "src/app/app/pilote/progression/page.tsx", "src/components/v2/pilot-library/PilotLibrary.tsx"])("%s renders the shared marker and no earlier-completion « terminé »", (f) => {
    const s = src(f);
    expect(s).toContain("DONE_EARLIER_FR");
    expect(s).toContain("data-done-earlier");
    expect(s).not.toContain("déjà terminé dans une classe précédente");
    expect(s).not.toMatch(/doneEarlier \? "completed"/);
  });
  it("server statuses come from the current enrollment; earlier completion is only the marker", () => {
    const lib = src("src/server/v2/pilot/library.ts");
    expect(lib).toMatch(/const runs = await runsOf\(tx, scope, true\);\n\s+const ever = await runsOf\(tx, scope\);/);
    // TEKA-V2-P07D (review MAJOR-1): « completed » is the counted completion (COUNTED_DONE: completed and not all skipped).
    expect(lib).toContain("bool_or(${COUNTED_DONE} and a.enrollment_id = ${scope.enrollmentId}::uuid) as completed");
    expect(lib).toMatch(/const COUNTED_DONE = sql`\(a\.state = 'completed' and /);
  });
});
