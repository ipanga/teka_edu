/**
 * Admin remediation (owner directive §5.2 step 6, integration review): in the owner's decision form, local visibility is
 * a SEPARATE explicit choice with no default; the server contract, options and SQL are unchanged (the request still
 * carries `visibility: "family_app" | "hidden"`, a refusal still sends "hidden").
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined, replace: () => undefined }) }));

const { DecisionForm } = await import("@/components/editorial/DecisionForms");
const { EditorialActorScope } = await import("@/components/editorial/actor");
const ROOT = path.resolve(import.meta.dirname, "../..");

describe("DecisionForm: visibility is explicit", () => {
  it("renders the visibility select with NO pre-selected value, both existing options and an explanation of each", () => {
    const form = createElement(DecisionForm, { presentationId: "p", manifestSha256: "a".repeat(64), revisionNo: 1, scope: "fictional_fixture", lessons: [], staleHint: false });
    const html = renderToStaticMarkup(createElement(EditorialActorScope, { actor: "00000000-0000-4000-8000-000000000000", children: form }));
    const select = /<select[^>]*id="dec-vis"[^>]*>([\s\S]*?)<\/select>/.exec(html);
    expect(select, "dec-vis select").not.toBeNull();
    const options = [...select![1]!.matchAll(/<option([^>]*)>([^<]*)<\/option>/g)].map((m) => ({ attrs: m[1]!, label: m[2]! }));
    expect(options.map((o) => o.label)).toEqual(["Choisissez…", "Acceptée mais masquée aux familles", "Visible dans l’application des familles"]);
    // The empty placeholder is the selected one: nothing is published by leaving a default as it was.
    expect(options.filter((o) => /selected/.test(o.attrs)).map((o) => o.label)).toEqual(["Choisissez…"]);
    expect(html).toContain("sans valeur par défaut");
    expect(html).toContain("vous pourrez la rendre visible plus tard");
    expect(html).toContain("accepte ET publie localement");
    expect(html).not.toContain("Par défaut, une acceptation est publiée localement");
  });

  it("source pins: no default state, an explicit refusal before any request, and the request contract unchanged", () => {
    const src = readFileSync(path.join(ROOT, "src/components/editorial/DecisionForms.tsx"), "utf8");
    expect(src).toContain('const [visibility, setVisibility] = useState("");');
    expect(src).not.toContain('useState("family_app")');
    expect(src).toContain('const vis = decision === "rejected" ? "hidden" : visibility;');
    expect(src).toMatch(/if \(decision && decision !== "rejected" && vis !== "family_app" && vis !== "hidden"\)\s*errs\.push\(\{ field: "dec-vis"/);
    // The error check runs before a.send (the step-up and the editorial request are never started without a choice).
    expect(src.indexOf('field: "dec-vis"')).toBeLessThan(src.indexOf("`/api/v1/editorial/presentations/${presentationId}/decision`"));
    expect(src).toContain("visibility: vis, ownerWords: words");
  });
});
