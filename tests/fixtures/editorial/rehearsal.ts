/**
 * TEST-ONLY canonical-SHAPED SYNTHETIC rehearsal package (Phase 3E, Root gate 05 item 2) - NOT a
 * genuine lesson, NOT a monthly authoring, NOT pedagogical evidence and NOT an owner decision.
 *
 * A FRESH, separate builder (it does not strip or convert the [FICTIF] fixture builder of
 * package.ts): every lesson is generated mechanically from the REAL planned tags of its slot so that
 * the canonical contract (teka-lesson-rules/2) holds; `contentOrigin` is "canonical", there is no
 * fixtureNotice, the title starts with the reserved label « [ESSAI SYNTHÉTIQUE] » and no text ever
 * carries « [FICTIF] ». Such content is accepted ONLY by a strictly disposable database SEALED
 * canonical_rehearsal (migration 0022), where every decision is a SIMULATED rehearsal_authorization
 * and every declaration a synthetic_simulation. It can never be imported into canonical_local (SQL
 * refuses the reserved marker there) and is never promoted or exported.
 *
 * The only illustration bytes are the accepted original Phase 2 image (as for the fixtures); its
 * descriptor here carries rehearsal-labelled alt text and provenance. No new illustration.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { AssetInput } from "@/shared/contracts/editorial";
import { LESSON_SCHEMA, type LessonContent, type SlotTag } from "@/shared/contracts/lesson";
import { REHEARSAL_PREFIX } from "@/shared/contracts/provenance";

type Act = LessonContent["activities"][number];
type Link = Act["competencies"][number];

const ROOT = path.resolve(import.meta.dirname, "../../..");
const R = REHEARSAL_PREFIX;

/** Owner words / declarations of the rehearsal always start with the reserved label (SQL requires it). */
export const REHEARSAL_OWNER_WORDS = `${R}Autorisation simulée de répétition : ce n’est pas une acceptation réelle par la personne responsable du contenu.`;
export const rehearsalDeclaration = (gate: string) => `${R}Déclaration simulée du contrôle ${gate} ; aucun travail humain réel, aucune validation pédagogique.`;
export const REHEARSAL_EVIDENCE_REFERENCE = `${R}Rapport de répétition synthétique (aucune revue réelle)`;
/** The described work of a rehearsal declaration (stored in its server-hashed review document). */
export const REHEARSAL_WORK = `${R}Contrôle simulé de répétition : aucun travail humain réel n’a eu lieu, aucune validation pédagogique.`;

/** The accepted original image, described for the rehearsal (same bytes as the fixture, another descriptor). */
export function rehearsalAsset(): AssetInput & { bytes: Buffer } {
  const bytes = readFileSync(path.join(ROOT, "public/media/family-play-480.webp"));
  return {
    bytes,
    mediaSha256: createHash("sha256").update(bytes).digest("hex"),
    mediaType: "image/webp",
    bytesBase64: bytes.toString("base64"),
    altFr: `${R}Un adulte et un enfant jouent ensemble à la maison.`,
    provenanceKind: "codex_generated",
    provenanceReference: `${R}Image originale acceptée de la phase 2 (public/media/family-play-480.webp), réutilisée pour la répétition.`,
    licence: null,
  };
}

const TEXT = {
  englishParentBridge: null,
  printerFreeVariant: "Essai synthétique : aucune impression nécessaire.",
  fatigueAndStop: "Essai synthétique : raccourcir ou s’arrêter au moindre signe de fatigue.",
  screenUse: "Essai synthétique : aucun écran pour l’enfant.",
  screenAway: "Essai synthétique : l’écran reste hors de la vue de l’enfant.",
  limitations: "Essai synthétique de répétition, sans valeur pédagogique.",
  practice: "Essai synthétique : pratique de répétition.",
  entryCheck: "Essai synthétique : vérification d’entrée.",
  childSentence: "Essai synthétique : phrase de l’enfant.",
  materials: [{ item: "Objet de répétition", qty: "1", safety: "Grand objet seulement" }],
  preparation: { minutes: 2, steps: ["Essai synthétique : préparer le coin de jeu."] },
  difficultyVariants: { easier: "Essai synthétique : plus simple.", harder: "Essai synthétique : plus difficile." },
  safety: ["Essai synthétique : aucun petit objet."],
};

function act(index: number, kind: Act["kind"], minutes: number, links: Link[]): Act {
  return {
    index,
    kind,
    title: `Activité de répétition ${index}`,
    minutes,
    optional: false,
    adultGuided: kind !== "play",
    steps: ["Essai synthétique : étape."],
    expectedChildAction: "Essai synthétique : action attendue.",
    dialogue: [{ parentFr: "Essai : question ?", expectedChild: "Essai : réponse.", recastFr: "Essai : reformulation." }],
    competencies: links,
  };
}

/** Every planned tag at least once over the activities; no duplicate per activity; each activity >= 1 tag. */
function spread(tags: readonly SlotTag[], slots: number): Link[][] {
  const links: Link[] = tags.map((t) => ({ tagKind: t.kind, competencyId: t.competencyId }));
  if (links.length === 0) throw new Error("a slot without any planned tag cannot carry a valid lesson");
  const out: Link[][] = Array.from({ length: slots }, () => []);
  links.forEach((l, i) => out[i % slots]!.push(l));
  for (let i = 0; i < slots; i++) if (out[i]!.length === 0) out[i]!.push(links[i % links.length]!);
  return out;
}

export type RehearsalOptions = {
  variant?: string;
  illustrations?: LessonContent["illustrations"];
  /** The evidence scope of an observation priority (context-guarded ids: home_preparatory). Default "home". */
  evidenceScopeOf?: (competencyId: string) => "home" | "home_preparatory" | "authentic";
};

/**
 * A canonical-shaped SYNTHETIC rehearsal lesson for (level, date) implementing EXACTLY the given
 * slot tags under teka-lesson-rules/2 (exact one-per-id records; on a consolidation slot the
 * observation priority is one of its review ids, TK-PED-ADD-0001). Same nominal shapes as the
 * fixture builder: PS 13 guided min within 45; GS 28 block min + 17 segment min.
 */
export function rehearsalLesson(level: "PS" | "GS", date: string, tags: readonly SlotTag[], opts: RehearsalOptions = {}): LessonContent {
  const ids = (k: SlotTag["kind"]) => [...new Set(tags.filter((t) => t.kind === k).map((t) => t.competencyId))];
  const focus = ids("focus");
  const review = ids("review");
  const observe = ids("observe");
  const consolidation = tags.length > 0 && tags.every((t) => t.kind === "review");
  const observable = consolidation ? review : [...observe, ...focus];
  if (observable.length === 0) throw new Error(`slot ${level} ${date} has no observable tag`);
  const parts = spread(tags, level === "PS" ? 4 : 3);
  const activities =
    level === "PS"
      ? [act(1, "micro_block", 4, parts[0]!), act(2, "micro_block", 3, parts[1]!), act(3, "play", 12, parts[2]!), act(4, "story", 3, parts[3]!)]
      : [act(1, "block", 10, parts[0]!), act(2, "block", 9, parts[1]!), act(3, "block", 9, parts[2]!)];
  const segments: LessonContent["segments"] =
    level === "PS"
      ? [
          { name: "Rituel d’ouverture", kind: "ritual", minutes: 2, adultGuided: true },
          { name: "Jeu libre", kind: "free_play", minutes: 10, adultGuided: false },
          { name: "Mouvement", kind: "movement", minutes: 5, adultGuided: false },
          { name: "Repos", kind: "rest", minutes: 5, adultGuided: false },
          { name: "Rituel de clôture", kind: "ritual", minutes: 1, adultGuided: true },
        ]
      : [
          { name: "Rituel d’ouverture", kind: "ritual", minutes: 3, adultGuided: true },
          { name: "Mouvement", kind: "movement", minutes: 4, adultGuided: false },
          { name: "Histoire et clôture", kind: "ritual", minutes: 6, adultGuided: true },
          { name: "Rangement", kind: "transition", minutes: 4, adultGuided: false },
        ];
  const scopeOf = opts.evidenceScopeOf ?? (() => "home" as const);
  const lesson: LessonContent = {
    schema: LESSON_SCHEMA,
    lessonId: `TK-LSN-${level}-${date}`,
    academicYear: "2026-2027",
    level,
    date,
    contentOrigin: "canonical",
    title: `${R}Guide de répétition ${level} ${date}${opts.variant ? ` (${opts.variant})` : ""}`,
    goals: [{ fr: "Essai synthétique : objectif de répétition." }],
    ...TEXT,
    competencyLinks: {
      focus,
      review,
      observe,
      readinessChecks: tags.filter((t) => t.readinessCheck).map((t) => ({ competencyId: t.competencyId, ifNotYetSeen: "Essai synthétique : si pas encore vu." })),
    },
    successIndicators: focus.map((id) => ({ competencyId: id, indicators: ["Essai : indicateur 1.", "Essai : indicateur 2."] })),
    segments,
    activities,
    embeddedRevision: review.map((id) => ({ competencyId: id, minutes: 2, how: "Essai synthétique : révision intégrée." })),
    observation: observable.slice(0, 1).map((id) => ({ competencyId: id, watchFor: "Essai synthétique : ce qu’on observe.", evidenceScope: scopeOf(id) })),
  };
  if (opts.illustrations) lesson.illustrations = opts.illustrations;
  return lesson;
}
