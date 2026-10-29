/**
 * TEST-ONLY synthetic editorial package (Phase 3D.2) - FICTIONAL, NOT owner-approved content,
 * NOT a monthly lesson authoring. Every lesson is generated mechanically from the REAL planned
 * tags of its slot (the sealed projection) so that the contract and the matrix rules hold; the
 * texts are neutral placeholders labelled « [FICTIF] ». They exist only to exercise the editorial
 * workflow in strictly disposable teka_test_* / teka_e2e_* databases, where SQL alone accepts
 * them (content_origin 'fictional_fixture', decided by a 'fixture_authorization'). They are
 * never imported into teka_dev: canonical imports are refused in Phase 3D.
 *
 * The only illustration bytes used are the accepted original Phase 2 image
 * public/media/family-play-480.webp (Root's decoder review); no new lesson illustration is
 * generated.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { AssetInput } from "@/shared/contracts/editorial";
import { FIXTURE_NOTICE, LESSON_SCHEMA, type LessonContent, type SlotTag } from "@/shared/contracts/lesson";

type Act = LessonContent["activities"][number];
type Link = Act["competencies"][number];

const ROOT = path.resolve(import.meta.dirname, "../../..");

/** The accepted original image (37 134 bytes), reused for the fictional review only. */
export function fixtureAsset(): AssetInput & { bytes: Buffer } {
  const bytes = readFileSync(path.join(ROOT, "public/media/family-play-480.webp"));
  return {
    bytes,
    mediaSha256: createHash("sha256").update(bytes).digest("hex"),
    mediaType: "image/webp",
    bytesBase64: bytes.toString("base64"),
    altFr: "[FICTIF] Un adulte et un enfant jouent ensemble à la maison.",
    provenanceKind: "codex_generated",
    provenanceReference: "[FICTIF] Image originale acceptée de la phase 2 (public/media/family-play-480.webp), réutilisée pour la revue fictive.",
    licence: null,
  };
}

/**
 * Phase 3D.3: a SECOND, different accepted original image (the 800 px rendition of the same Phase 2
 * scene, public/media/family-play-800.webp: other bytes, other SHA-256), so that two different
 * illustrations can share one place (lesson or activity), as the accepted contract allows.
 */
export function secondFixtureAsset(): AssetInput & { bytes: Buffer } {
  const bytes = readFileSync(path.join(ROOT, "public/media/family-play-800.webp"));
  return {
    bytes,
    mediaSha256: createHash("sha256").update(bytes).digest("hex"),
    mediaType: "image/webp",
    bytesBase64: bytes.toString("base64"),
    altFr: "[FICTIF] Deuxième image de la même scène : un adulte et un enfant jouent ensemble.",
    provenanceKind: "codex_generated",
    provenanceReference: "[FICTIF] Image originale acceptée de la phase 2 (public/media/family-play-800.webp), réutilisée pour la revue fictive.",
    licence: null,
  };
}

const COMMON = {
  englishParentBridge: null,
  printerFreeVariant: "[FICTIF] Aucune impression nécessaire.",
  fatigueAndStop: "[FICTIF] Raccourcir ou s’arrêter au moindre signe de fatigue.",
  screenUse: "[FICTIF] Aucun écran pour l’enfant.",
  screenAway: "[FICTIF] L’écran reste hors de la vue de l’enfant.",
  limitations: "[FICTIF] Contenu de test, sans valeur pédagogique.",
  practice: "[FICTIF] Pratique de test.",
  entryCheck: "[FICTIF] Vérification d’entrée de test.",
  childSentence: "[FICTIF] Phrase de test.",
  goals: [{ fr: "[FICTIF] Objectif de test." }],
  materials: [{ item: "[FICTIF] Objet de test", qty: "1", safety: "Grand objet seulement" }],
  preparation: { minutes: 2, steps: ["[FICTIF] Préparer le coin de jeu."] },
  difficultyVariants: { easier: "[FICTIF] Plus simple.", harder: "[FICTIF] Plus difficile." },
  safety: ["[FICTIF] Aucun petit objet."],
};

function act(index: number, kind: Act["kind"], minutes: number, links: Link[], optional = false): Act {
  return {
    index,
    kind,
    title: `[FICTIF] Activité ${index}`,
    minutes,
    optional,
    adultGuided: kind !== "play",
    steps: ["[FICTIF] Étape de test."],
    expectedChildAction: "[FICTIF] Action attendue de test.",
    dialogue: [{ parentFr: "[FICTIF] Question ?", expectedChild: "[FICTIF] Réponse.", recastFr: "[FICTIF] Reformulation." }],
    competencies: links,
  };
}

/** Distributes every tag over the activities (each tag at least once, no duplicate per activity, each activity >= 1). */
function spread(tags: readonly SlotTag[], slots: number): Link[][] {
  const links: Link[] = tags.map((t) => ({ tagKind: t.kind, competencyId: t.competencyId }));
  if (links.length === 0) throw new Error("a slot without any planned tag cannot carry a valid lesson");
  const out: Link[][] = Array.from({ length: slots }, () => []);
  links.forEach((l, i) => out[i % slots]!.push(l));
  for (let i = 0; i < slots; i++) if (out[i]!.length === 0) out[i]!.push(links[i % links.length]!);
  return out;
}

/**
 * A synthetic, contract-valid FICTIONAL lesson for (level, date) implementing EXACTLY the given
 * slot tags. PS: micro 4 + micro 3 + play 12 + story 3 with rituals 2 + 1 guided (13 min guided,
 * 45 min nominal); GS: blocks 10 + 9 + 9 (28 min) with 17 min of segments (45 min).
 */
export function syntheticLesson(level: "PS" | "GS", date: string, tags: readonly SlotTag[], opts: { variant?: string; illustrations?: LessonContent["illustrations"] } = {}): LessonContent {
  const ids = (k: SlotTag["kind"]) => [...new Set(tags.filter((t) => t.kind === k).map((t) => t.competencyId))];
  const focus = ids("focus");
  const review = ids("review");
  const observe = ids("observe");
  // A consolidation slot (review tags only) observes one of its review ids (finding D2-F1).
  const observable = focus.length + observe.length > 0 ? [...observe, ...focus] : review;
  if (observable.length === 0) throw new Error(`slot ${level} ${date} has no tag at all`);
  const parts = spread(tags, level === "PS" ? 4 : 3);
  const activities =
    level === "PS"
      ? [act(1, "micro_block", 4, parts[0]!), act(2, "micro_block", 3, parts[1]!), act(3, "play", 12, parts[2]!), act(4, "story", 3, parts[3]!)]
      : [act(1, "block", 10, parts[0]!), act(2, "block", 9, parts[1]!), act(3, "block", 9, parts[2]!)];
  const segments: LessonContent["segments"] =
    level === "PS"
      ? [
          { name: "[FICTIF] Rituel d’ouverture", kind: "ritual", minutes: 2, adultGuided: true },
          { name: "[FICTIF] Jeu libre", kind: "free_play", minutes: 10, adultGuided: false },
          { name: "[FICTIF] Mouvement", kind: "movement", minutes: 5, adultGuided: false },
          { name: "[FICTIF] Repos", kind: "rest", minutes: 5, adultGuided: false },
          { name: "[FICTIF] Rituel de clôture", kind: "ritual", minutes: 1, adultGuided: true },
        ]
      : [
          { name: "[FICTIF] Rituel d’ouverture", kind: "ritual", minutes: 3, adultGuided: true },
          { name: "[FICTIF] Mouvement", kind: "movement", minutes: 4, adultGuided: false },
          { name: "[FICTIF] Histoire et clôture", kind: "ritual", minutes: 6, adultGuided: true },
          { name: "[FICTIF] Rangement", kind: "transition", minutes: 4, adultGuided: false },
        ];
  const lesson: LessonContent = {
    schema: LESSON_SCHEMA,
    lessonId: `TK-LSN-${level}-${date}`,
    academicYear: "2026-2027",
    level,
    date,
    contentOrigin: "fictional_fixture",
    fixtureNotice: FIXTURE_NOTICE,
    title: `[FICTIF] Leçon de test ${level} ${date}${opts.variant ? ` (${opts.variant})` : ""}`,
    ...COMMON,
    competencyLinks: {
      focus,
      review,
      observe,
      readinessChecks: tags.filter((t) => t.readinessCheck).map((t) => ({ competencyId: t.competencyId, ifNotYetSeen: "[FICTIF] Si pas encore vu." })),
    },
    successIndicators: focus.map((id) => ({ competencyId: id, indicators: ["[FICTIF] Indicateur 1.", "[FICTIF] Indicateur 2."] })),
    segments,
    activities,
    embeddedRevision: review.map((id) => ({ competencyId: id, minutes: 2, how: "[FICTIF] Révision intégrée." })),
    observation: observable.slice(0, 1).map((id) => ({ competencyId: id, watchFor: "[FICTIF] Ce qu’on observe.", evidenceScope: "home" as const })),
  };
  if (opts.illustrations) lesson.illustrations = opts.illustrations;
  return lesson;
}
