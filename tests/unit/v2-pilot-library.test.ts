/** Pilot library: domain allowlist, the in-memory revision run, and source boundaries. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LIBRARY_DOMAINS, libraryDomainOf } from "@/components/v2/pilot-library/domains";
import { createRevisionRun } from "@/components/v2/pilot-library/revision";
import type { PilotRunSnapshot, PilotTransition } from "@/components/v2/pilot/types";
import { pilotLesson } from "@/shared/contracts/v2/pilot";

const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");

function lesson() {
  const raw = JSON.parse(read("content/v2/pilot/ps-les-mots-du-jardin.json")) as { lesson: unknown };
  const pin = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(pin);
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pin(x)]));
    if (typeof o.mediaId === "string" && !("sha256" in o)) o.sha256 = createHash("sha256").update(`${o.mediaId}@${String(o.version)}`).digest("hex");
    return o;
  };
  return { lessonId: "fx-library", version: 1, content: pilotLesson.parse(pin(raw.lesson)) };
}

describe("library domains", () => {
  it("allowlisted domain of the lesson's own grade only", () => {
    expect(libraryDomainOf(["LAN.VOC.PS.01"], "PS")).toBe("LAN");
    expect(libraryDomainOf(["MAT.CARD.GS.01"], "GS")).toBe("MAT");
    expect(libraryDomainOf(["LAN.VOC.PS.01"], "GS")).toBeNull();
    expect(libraryDomainOf(["LAN.VOC.PS.01", "LAN.VOC.MS.01"], "PS")).toBeNull();
    expect(libraryDomainOf(["ZZZ.VOC.PS.01"], "PS")).toBeNull();
    expect(libraryDomainOf([], "PS")).toBeNull();
  });

  it.each(["PS", "MS", "GS"])("C1.VIVRE is its own domain, for its own grade only (%s)", (grade) => {
    const ids = [`C1.VIVRE.${grade}.01`, `C1.VIVRE.${grade}.02`];
    expect(libraryDomainOf(ids, grade)).toBe("C1.VIVRE");
    const other = grade === "PS" ? "MS" : "PS";
    expect(libraryDomainOf(ids, other)).toBeNull();
    expect(libraryDomainOf([...ids, `C1.VIVRE.${other}.01`], grade)).toBeNull();
    for (const id of [`C1.BAD.${grade}.01`, `C1.VIVREX.${grade}.01`, `C2.VIVRE.${grade}.01`, `123.VIVRE.${grade}.01`, `C1.${grade}.01`, `C1.VIVRE.X.${grade}.01`]) {
      expect(libraryDomainOf([id], grade)).toBeNull();
      expect(libraryDomainOf([ids[0]!, id], grade)).toBeNull();
    }
  });

  it("keeps the shelf order, « Vivre ensemble » last", () => {
    expect(LIBRARY_DOMAINS.map((d) => d.code)).toEqual(["LAN", "MAT", "ART", "PHY", "TEM", "VIV", "EVAR", "C1.VIVRE"]);
    expect(LIBRARY_DOMAINS.find((d) => d.code === "C1.VIVRE")?.labelFr).toBe("Vivre ensemble");
  });
});

describe("revision run (memory only)", () => {
  it("plays to completion with the reference transitions; resend is idempotent; a new run starts afresh", async () => {
    const l = lesson();
    const run = createRevisionRun(l, "revision-1");
    let s: PilotRunSnapshot = run.snapshot;
    const send = async (transition: PilotTransition) => {
      const request = { key: s.key, revision: s.revision, sequence: s.sequence + 1, transition };
      const out = await run.onTransition(request);
      if (out.status !== "applied") throw new Error(out.status);
      expect(await run.onTransition(request)).toEqual(out);
      s = out.snapshot;
    };
    for (const a of l.content.activities) {
      if (a.kind !== "listen_and_choose") throw new Error("fixture expects listen_and_choose");
      await send({ type: "start", activityKey: a.key });
      await send({ type: "answer", activityKey: a.key, answer: { kind: "listen_and_choose", choiceKey: a.params.correctKey } });
      await send({ type: "advance", activityKey: a.key });
    }
    expect(s.stage).toBe("complete");
    expect(createRevisionRun(l, "revision-2").snapshot).toMatchObject({ stage: "intro", sequence: 0, activityIndex: 0 });
  });
});

describe("boundaries", () => {
  it("the library client never calls the pilot API, the network or browser storage", () => {
    const dir = "src/components/v2/pilot-library";
    for (const f of readdirSync(path.join(process.cwd(), dir))) {
      expect(read(`${dir}/${f}`)).not.toMatch(/fetch\(|createPilotTransport|\/api\/|localStorage|sessionStorage|sendBeacon|use server/);
    }
  });

  it("the server read model has no write", () => {
    expect(read("src/server/v2/pilot/library.ts")).not.toMatch(/\binsert into\b|\bupdate teka|\bdelete from\b|openPilotRun|pilotTransition\(/i);
  });

  it("the page is gated before params, session or family modules", () => {
    const src = read("src/app/app/pilote/[childId]/bibliotheque/page.tsx");
    const body = src.slice(src.indexOf("export default"));
    const gate = body.indexOf("if (!canUseV2Foundations()) notFound();");
    expect(gate).toBeGreaterThan(-1);
    for (const later of ["await params", "await searchParams", "loadFamilyContext", "import("]) expect(body.indexOf(later)).toBeGreaterThan(gate);
    expect(src).not.toMatch(/^import .*@\/server\/(pages|services|db|v2\/pilot)/m);
  });
});
