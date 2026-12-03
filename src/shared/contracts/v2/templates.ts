/**
 * TEKA-V2-P02-A typed, versioned activity-template registry.
 *
 * A template is code-reviewed behaviour plus a STRICT parameter schema; lessons only supply typed
 * parameters (plain French text and pinned media references), never HTML, scripts, styles or URLs.
 * A template id is "<key>@<version>": a changed parameter shape is a new version, and existing
 * lessons keep validating against the version they name. One template serves many lessons.
 *
 * Built-in templates (registry "teka-v2-templates/1"):
 * - listen_and_choose@1   (O) hear a French prompt, choose one of 2-4 illustrated answers.
 * - guided_practice@1     (O, P) adult-modelled steps with an optional illustration.
 * - offscreen_observation@1 (X) an off-screen situation the adult observes; nothing is scored.
 */
import { z } from "zod";
import { duplicatesOf, safeText } from "./common";
import type { EvidenceMode } from "./curriculum";
import { mediaRef, mediaRefKey, type MediaKind, type MediaRef } from "./media";

export const TEMPLATE_REGISTRY_VERSION = "teka-v2-templates/1" as const;
export const TEMPLATE_ID_RE = /^[a-z][a-z0-9_]{2,47}@[1-9]\d{0,3}$/;

export type TemplateMediaUse = { role: string; kind: MediaKind; ref: MediaRef };

export type TemplateDefinition<Id extends string, P extends z.ZodType> = {
  id: Id;
  key: string;
  version: number;
  labelFr: string;
  /** Objective evidence modes this template can legitimately serve. */
  evidenceModes: readonly EvidenceMode[];
  params: P;
  /** Every media reference in the params, with the kind it must resolve to. */
  mediaUses: (params: z.output<P>) => TemplateMediaUse[];
};

function defineTemplate<const Id extends string, P extends z.ZodType>(def: TemplateDefinition<Id, P>): TemplateDefinition<Id, P> {
  if (!TEMPLATE_ID_RE.test(def.id) || def.id !== `${def.key}@${def.version}`) throw new Error(`invalid template id ${def.id}`);
  return def;
}

/* ------------------------------------------------------------------ listen_and_choose@1 */

export const listenAndChooseParams = z
  .strictObject({
    promptFr: safeText(160),
    promptAudio: mediaRef,
    choices: z.array(z.strictObject({ labelFr: safeText(60), illustration: mediaRef })).min(2).max(4),
    correctIndex: z.number().int().min(0).max(3),
  })
  .superRefine((p, ctx) => {
    if (p.correctIndex >= p.choices.length) ctx.addIssue({ code: "custom", path: ["correctIndex"], message: "correct_index_out_of_range" });
    if (duplicatesOf(p.choices.map((c) => mediaRefKey(c.illustration))).length > 0) ctx.addIssue({ code: "custom", path: ["choices"], message: "duplicate_choice_media" });
    if (duplicatesOf(p.choices.map((c) => c.labelFr)).length > 0) ctx.addIssue({ code: "custom", path: ["choices"], message: "duplicate_choice_label" });
  });

export const LISTEN_AND_CHOOSE = defineTemplate({
  id: "listen_and_choose@1",
  key: "listen_and_choose",
  version: 1,
  labelFr: "Écouter et choisir",
  evidenceModes: ["O"],
  params: listenAndChooseParams,
  mediaUses: (p) => [
    { role: "prompt_audio", kind: "audio", ref: p.promptAudio },
    ...p.choices.map((c, i) => ({ role: `choice_${i}`, kind: "illustration" as const, ref: c.illustration })),
  ],
});

/* ------------------------------------------------------------------ guided_practice@1 */

export const guidedPracticeParams = z.strictObject({
  modelFr: safeText(300),
  steps: z.array(safeText(200)).min(1).max(6),
  adultPromptFr: safeText(200),
  illustration: mediaRef.nullable(),
});

export const GUIDED_PRACTICE = defineTemplate({
  id: "guided_practice@1",
  key: "guided_practice",
  version: 1,
  labelFr: "Pratique guidée",
  evidenceModes: ["O", "P"],
  params: guidedPracticeParams,
  mediaUses: (p) => (p.illustration ? [{ role: "illustration", kind: "illustration", ref: p.illustration }] : []),
});

/* ------------------------------------------------------------------ offscreen_observation@1 */

export const offscreenObservationParams = z.strictObject({
  situationFr: safeText(300),
  watchForFr: z.array(safeText(160)).min(1).max(3),
  safetyFr: safeText(200),
});

export const OFFSCREEN_OBSERVATION = defineTemplate({
  id: "offscreen_observation@1",
  key: "offscreen_observation",
  version: 1,
  labelFr: "Observation hors écran",
  evidenceModes: ["X"],
  params: offscreenObservationParams,
  mediaUses: () => [],
});

/* ------------------------------------------------------------------ registry */

export const TEMPLATE_REGISTRY = {
  [LISTEN_AND_CHOOSE.id]: LISTEN_AND_CHOOSE,
  [GUIDED_PRACTICE.id]: GUIDED_PRACTICE,
  [OFFSCREEN_OBSERVATION.id]: OFFSCREEN_OBSERVATION,
} as const;
export type TemplateId = keyof typeof TEMPLATE_REGISTRY;
export const TEMPLATE_IDS = Object.keys(TEMPLATE_REGISTRY) as TemplateId[];

export function isTemplateId(value: string): value is TemplateId {
  return Object.prototype.hasOwnProperty.call(TEMPLATE_REGISTRY, value);
}

/** Validate raw params against a registered template; returns issue codes (empty = valid). */
export function templateParamsIssues(id: string, params: unknown): string[] {
  if (!isTemplateId(id)) return [`unknown_template:${id}`];
  const r = TEMPLATE_REGISTRY[id].params.safeParse(params);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.map(String).join(".") || "params"}:${i.message}`);
}
