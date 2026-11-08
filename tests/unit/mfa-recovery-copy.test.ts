/**
 * Phase 4 Stage 4.0, Root C2: the MFA recovery copy tells the truth in every context. The
 * default E2E database is a fictional fixture (operatorPath true); the GENUINE branches
 * (operatorPath false: canonical-shaped database or a non-.test address) are pinned here on
 * the component source: no replacement button, no promise of any operator or human
 * verification, the intentional all-factor-loss lockout stated, A2 self-recovery for staff.
 * The server enforces all of it independently (the PG suite); this only pins the wording.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { messageFor } from "@/shared/i18n/fr";

const ROOT = path.resolve(import.meta.dirname, "../..");
const flat = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8").replace(/\s+/g, " ");
const between = (text: string, start: string, end: string) => {
  const i = text.indexOf(start);
  expect(i).toBeGreaterThan(-1);
  const j = text.indexOf(end, i + start.length);
  expect(j).toBeGreaterThan(i);
  return text.slice(i, j);
};
const PROMISES = /équipe Teka (vérifie|autorise)|vérifie (d’abord )?votre identité|Contactez l’équipe|autoris(e|er) le remplacement/;

describe("genuine context (operatorPath false): no operator promise, no replacement button", () => {
  const flow = flat("src/components/mfa/MfaFlow.tsx");

  it("LostStep: the genuine branch states the intentional lockout and offers no replacement", () => {
    const genuine = between(flow, "if (!state.operatorPath) {", "Environnement de test fictif");
    expect(genuine.includes("ne peut pas être rétabli depuis ce site")).toBe(true);
    expect(genuine.includes("Ce blocage est volontaire")).toBe(true);
    expect([genuine.includes("Remplacer mon application"), genuine.includes("replace()"), PROMISES.test(genuine)]).toEqual([false, false, false]);
  });

  it("needs_authorization: the operator texts render only when the server derived the path", () => {
    const view = between(flow, 'case "needs_authorization":', 'case "cancelled":');
    expect(view.includes("return view.operatorPath ? (")).toBe(true);
    const genuine = view.slice(view.indexOf(") : ("));
    expect(genuine.includes("ne peut pas être rétabli depuis ce site")).toBe(true);
    expect(genuine.includes("générez de nouveaux codes de récupération")).toBe(true);
    expect(PROMISES.test(genuine)).toBe(false);
    // The fixture branch is labelled as fictional.
    expect(view.slice(0, view.indexOf(") : (")).includes("Environnement de test fictif")).toBe(true);
  });

  it("CodeStep, uncertain recovery, one-time codes and account help: A2 self-recovery for staff, honest lockout, no promise", () => {
    expect(flow.includes("seul un code de récupération actuel (25 caractères) le permet ; un ancien code à 10 caractères n’est plus accepté.")).toBe(true);
    expect(flow.includes("seul un code de récupération actuel (25 caractères) est accepté.")).toBe(true);
    const codes = flat("src/components/mfa/OneTimeCodes.tsx");
    expect(codes.includes("l’un de ces codes suffit, avec votre mot de passe, pour enregistrer vous-même une nouvelle application")).toBe(true);
    expect(codes.includes("l’accès ne pourra pas être rétabli depuis ce site")).toBe(true);
    const help = between(flat("src/components/account/AccountSettings.tsx"), "function RecoveryHelp", "function DataSection");
    expect(help.includes("un code de récupération actuel (25 caractères)")).toBe(true);
    expect(help.split("l’accès ne peut pas être rétabli depuis ce site").length - 1).toBe(2); // staff and non-staff
    for (const text of [flow.slice(flow.indexOf("function CodeStep")), codes, help]) expect(PROMISES.test(text.replace(/Environnement de test fictif[^<]*/g, ""))).toBe(false);
  });

  it("the catalogue message for the 409 is true in both contexts (no operator promise)", () => {
    const m = messageFor("mfa_replacement_requires_authorization");
    expect([m.includes("25 caractères"), m.includes("ancien code"), PROMISES.test(m)]).toEqual([true, true, false]);
  });

  it("the MFA state contract carries the server-derived operatorPath (display only)", () => {
    const contract = flat("src/shared/contracts/mfa.ts");
    expect(contract.includes("operatorPath: z.boolean(),")).toBe(true);
    expect(flat("src/server/mfa/service.ts").includes("operatorPath: await operatorPathOpen(t.tx, row.email),")).toBe(true);
  });
});
