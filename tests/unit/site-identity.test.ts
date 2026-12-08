/**
 * TEKA-V2-P07B1 §6: the whole-site Oka identity is an explicit deployment setting (TEKA_V2_SITE_IDENTITY=oka), default
 * off, and is no longer implied by the local fixture build. Pins: exact value only; the fixture flags alone do not turn
 * it on; the root layout reads siteIdentity() and no longer reads canUseV2Foundations(); production deploy files never
 * set it, and the release tool's container check would classify the variable as an unrecorded V2 setting.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { siteIdentity, SITE_IDENTITY_OKA } from "@/server/config/site-identity";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("siteIdentity", () => {
  it("is off by default", () => {
    expect(siteIdentity({})).toBe("per_household");
  });
  it("is on only for the exact value", () => {
    expect(SITE_IDENTITY_OKA).toBe("oka");
    expect(siteIdentity({ TEKA_V2_SITE_IDENTITY: "oka" })).toBe("oka");
    for (const v of ["", "OKA", " oka", "oka ", "1", "true", "on", "v2", "Oka"]) expect(siteIdentity({ TEKA_V2_SITE_IDENTITY: v })).toBe("per_household");
  });
  it("is not implied by the local fixture build", () => {
    const fixture = { TEKA_ENV: "test", TEKA_V2_FOUNDATION: "fixture", DATABASE_URL: "postgres://u:p@127.0.0.1:45530/teka_test_x" };
    expect(siteIdentity(fixture)).toBe("per_household");
    expect(siteIdentity({ ...fixture, TEKA_V2_SITE_IDENTITY: "oka" })).toBe("oka");
  });
  it("never throws on odd input", () => {
    expect(siteIdentity(null as unknown as Record<string, string>)).toBe("per_household");
    const hostile = new Proxy({}, { get() { throw new Error("boom"); } });
    expect(siteIdentity(hostile)).toBe("per_household");
  });
  it("the root layout uses the explicit setting, not the fixture capability", () => {
    const layout = read("src/app/layout.tsx");
    expect(layout).toContain('data-theme={siteIdentity() === "oka" ? "oka" : undefined}');
    expect(layout).not.toContain("canUseV2Foundations");
  });
  it("no production deploy file sets it", () => {
    for (const f of ["deploy/ovh/compose.v2-release.yaml", "deploy/ovh/web/teka-release.sh"]) expect(read(f)).not.toContain("TEKA_V2_SITE_IDENTITY");
  });
});

describe("parsePilotJournalFilters (07-B.1 journal page)", async () => {
  const { parsePilotJournalFilters } = await import("@/server/v2/pilot/journal");
  it("keeps only exact known values and ignores everything else", () => {
    expect(parsePilotJournalFilters({})).toEqual({ kind: null, grade: null, month: null });
    expect(parsePilotJournalFilters({ type: "withdrawn", classe: "MS", mois: "2026-10" })).toEqual({ kind: "withdrawn", grade: "MS", month: "2026-10" });
    expect(parsePilotJournalFilters({ type: "draft", classe: "ms", mois: "2026-13" })).toEqual({ kind: null, grade: null, month: null });
    expect(parsePilotJournalFilters({ type: ["published", "withdrawn"], classe: "P S", mois: "2026-1" })).toEqual({ kind: null, grade: null, month: null });
    expect(parsePilotJournalFilters({ type: "published'; drop table x;--" })).toEqual({ kind: null, grade: null, month: null });
  });
});
