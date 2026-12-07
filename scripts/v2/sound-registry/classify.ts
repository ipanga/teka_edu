/**
 * Sound-registry classification (pure). Three layers:
 *  1. autoDetect(): an exact port of build-review-hub.py audio_categories(), so the registry's "soundSensitive" set is
 *     the review hub's priority-1 queue (187 clips on 2026-12-07);
 *  2. classify(): one primary pedagogical category among the ten, plus tags, from the text, the role and the lesson
 *     objectives that use the clip;
 *  3. the curated RECORDING_TARGETS catalogue: what must be recorded (phonemes, minimal pairs, real instrument and
 *     animal sounds), matched from the months' needs-sound-asset.tsv specs and from TTS stand-ins found in the text.
 * Everything here is automatic and must be confirmed by a listener; nothing is an approval.
 */
import type { SoundCategory } from "../../../src/shared/contracts/v2/sound-registry";

/* ------------------------------------------------------------------ 1. review-hub detection (port) */

const PHONEME_RE = /^(s{3,}|m{3,}|f{3,}|r{3,}|z{3,}|j{3,}|v{3,}|ch|ch{2,}h*|chh+)$/i;
export const ONOMATOPOEIA = new Set([
  "boum", "ding", "tchic", "tuut", "tuuut", "miaou", "cot-cot", "bêê", "cui-cui", "chut", "wouf", "meuh", "coin-coin",
  "cocorico", "vroum", "toc", "plouf", "tic-tac", "hihan", "groin",
]);
const QUOTED_RE = /«\s*([^»]{1,40}?)\s*»/g;
const W = "[\\p{L}\\p{N}_]"; // Python 3 str patterns: \w is Unicode-aware
const SYLLABLE_WORDS_RE = /^[a-zàâçéèêëîïôûùüÿœ]+(-[a-zàâçéèêëîïôûùüÿœ]+)+$/;
const PRONOUN_SUFFIX_RE = /-(moi|toi|nous|vous|le|la|les|lui|leur|en|y|il|elle|on|ce)$/;
const SYLLABLE_HINT_RE = new RegExp(`syllabe|(?<!${W})tapes?(?!${W})|tape dans`, "iu");
const LETTER_RE = new RegExp(`(?<!${W})(la lettre|le son)\\s+«?\\s*[a-z](?!${W})`, "iu");

export type AutoDetection = "instruction" | "syllables" | "onomatopoeia" | "phoneme" | "letter";

/** Quoted fragments of a French text, each split like the hub does (on , ! ? . … and following spaces). */
export function quotedParts(text: string): string[] {
  const parts: string[] = [];
  for (const m of text.matchAll(QUOTED_RE)) {
    for (const p of (m[1] ?? "").trim().toLowerCase().split(/[,!?.…]\s*/u)) {
      const t = p.trim();
      if (t) parts.push(t);
    }
  }
  return parts;
}

export function autoDetect(text: string | null): AutoDetection[] {
  const cats = new Set<AutoDetection>();
  const t = text ?? "";
  for (const part of quotedParts(t)) {
    if (PHONEME_RE.test(part)) cats.add("phoneme");
    else if (ONOMATOPOEIA.has(part) || ONOMATOPOEIA.has(part.replace(/(.)\1+/gu, "$1"))) cats.add("onomatopoeia");
    else if (SYLLABLE_WORDS_RE.test(part) && !ONOMATOPOEIA.has(part) && !PRONOUN_SUFFIX_RE.test(part)) cats.add("syllables");
  }
  if (SYLLABLE_HINT_RE.test(t)) cats.add("syllables");
  if (LETTER_RE.test(t)) cats.add("letter");
  return cats.size ? [...cats].sort() : ["instruction"];
}

/** Hub merge rule over all texts of one file: union, "instruction" dropped when anything else is present. */
export function autoDetectAll(texts: readonly string[]): AutoDetection[] {
  const cats = new Set<AutoDetection>();
  for (const t of texts) for (const c of autoDetect(t)) cats.add(c);
  if (cats.size > 1) cats.delete("instruction");
  return [...cats].sort();
}

export const SOUND_SENSITIVE: ReadonlySet<AutoDetection> = new Set(["phoneme", "onomatopoeia", "syllables", "letter"]);

/* ------------------------------------------------------------------ 2. pedagogical category */

export function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}

/** Candidate words of a text: quoted fragments plus the comma list after « Écoute : ». */
function candidateWords(text: string): string[] {
  const out = [...text.matchAll(QUOTED_RE)].map((m) => (m[1] ?? "").trim().toLowerCase());
  const list = /[ÉE]coute\s*:\s*([^.?!]+)/u.exec(text);
  if (list?.[1] && !list[1].includes("«")) for (const w of list[1].split(",")) out.push(w.trim().toLowerCase());
  return out.filter((w) => w.length >= 3 && w.split(/\s+/u).length <= 3);
}

/** Crude written-to-oral shape: double letters collapsed, final silent -e/-es/-s/-x/-t dropped per word. */
function oralShape(w: string): string {
  return w
    .replace(/(.)\1+/gu, "$1")
    .split(/\s+/u)
    .map((x) => (x.length > 2 ? x.replace(/(es|e|s|x|t)$/u, "") : x))
    .join(" ");
}

/** Two near-identical words or short phrases (one or two letters apart), e.g. poisson/poussin, les bols/les balles. */
export function minimalPairIn(text: string): [string, string] | null {
  const words = [...new Set(candidateWords(text))].filter((w) => !ONOMATOPOEIA.has(w) && !PHONEME_RE.test(w));
  for (let i = 0; i < words.length; i++)
    for (let j = i + 1; j < words.length; j++) {
      const a = words[i]!, b = words[j]!;
      const sa = oralShape(a), sb = oralShape(b);
      if (sa !== sb && Math.abs(sa.length - sb.length) <= 2 && levenshtein(sa, sb) <= 2 && Math.min(sa.length, sb.length) >= 3) return [a, b];
    }
  return null;
}

const NAMING_RE = /^(Touche|Montre)\s+(le|la|l’|l'|les|un|une)\s*[\p{L}-]+(\s[\p{L}-]+)?\s*\.$/u;
const PRECEDENCE: SoundCategory[] = ["phoneme", "minimal_pair", "letter_name", "syllable", "onomatopoeia", "vocabulary", "feedback", "instruction"];

export type ClassifyInput = {
  texts: readonly string[];
  roles: readonly string[];
  objectiveIds: readonly string[];
  /** Linked to a phoneme-kind row of needs-sound-asset.tsv (human voice model words). */
  phonemeNeed: boolean;
};

export function classify(input: ClassifyInput): { category: SoundCategory; tags: SoundCategory[]; auto: AutoDetection[] } {
  const auto = autoDetectAll(input.texts);
  const tags = new Set<SoundCategory>();
  if (auto.includes("phoneme")) tags.add("phoneme");
  if (auto.includes("letter")) tags.add("letter_name");
  if (auto.includes("syllables")) tags.add("syllable");
  if (auto.includes("onomatopoeia")) tags.add("onomatopoeia");
  const phonObjective = input.objectiveIds.some((o) => /^LAN\.(PHON|ARTIC)\./.test(o));
  if (input.phonemeNeed || (phonObjective && input.texts.some((t) => minimalPairIn(t)))) tags.add("minimal_pair");
  const vocObjective = input.objectiveIds.some((o) => /^LAN\.(VOC|PHON)\./.test(o));
  if (input.roles.some((r) => r === "PROMPT") && input.texts.some((t) => NAMING_RE.test(t.trim())) && vocObjective) tags.add("vocabulary");
  // The speech function of the clip is always a tag: feedback when every use is a POS/RETRY clip, otherwise narration.
  const feedbackOnly = input.roles.length > 0 && input.roles.every((r) => r === "POS" || r === "RETRY");
  tags.add(feedbackOnly ? "feedback" : "instruction");
  const category = PRECEDENCE.find((c) => tags.has(c)) ?? "instruction";
  return { category, tags: PRECEDENCE.filter((c) => tags.has(c)), auto };
}

/* ------------------------------------------------------------------ 3. recording targets */

export type RecordingTarget = {
  id: string;
  category: SoundCategory;
  labelFr: string;
  recordFr: string;
  durationMs: { min: number; max: number };
  /** Matches the English spec of a needs-sound-asset.tsv row. */
  need?: RegExp;
  /** When it matches a need row, no later target is tried for that row. */
  exclusive?: boolean;
  alternativesFr: string;
};

const ALT_VOICE =
  "1) Un adulte francophone de l’équipe enregistre (préféré, sans coût, consentement écrit). 2) Un·e enseignant·e partenaire enregistre en classe vide avec un téléphone en WAV. 3) À défaut : garder seulement le mot entier dit par la voix de synthèse et retirer le son isolé de l’objectif noté (décision de l’owner).";
const ALT_REAL =
  "1) Enregistrement local de l’objet ou de l’animal réel par l’équipe (préféré, sans coût). 2) Fichier CC0 / domaine public d’une bibliothèque choisie par l’owner, avec la page de licence archivée (porte G5c). 3) À défaut : garder l’imitation par la voix (onomatopée) et requalifier l’objectif en « convention » (décision de l’owner).";

export const RECORDING_TARGETS: readonly RecordingTarget[] = [
  { id: "REQ-AMB-COUR", category: "animal_environmental", labelFr: "Ambiance de cour le matin", recordFr: "Ambiance de cour au matin : poule qui caquette, chèvre qui bêle, oiseau qui chante ; sans voix humaine, sans moteur.", durationMs: { min: 6000, max: 8000 }, need: /ambience/i, exclusive: true, alternativesFr: ALT_REAL },
  { id: "REQ-INST-QUALITES", category: "musical_object", labelFr: "Paires de qualités sonores (fort/doux, grave/aigu)", recordFr: "Un même instrument joué fort puis doux ; un son grave (tam-tam) puis un son aigu (clochette) ; chaque son isolé, 1 à 2 s.", durationMs: { min: 1000, max: 2000 }, need: /contrasting qualities|loud \/ soft and high \/ low/i, exclusive: true, alternativesFr: ALT_REAL },
  { id: "REQ-PAIR-BALLE-POMME", category: "minimal_pair", labelFr: "« balle » / « pomme » (attaque [b] / [p])", recordFr: "« balle » … « pomme » (mots entiers, voix naturelle, articulés clairement, 1 s de silence entre les deux).", durationMs: { min: 2500, max: 4000 }, need: /balle.*pomme/i, exclusive: true, alternativesFr: ALT_VOICE },
  { id: "REQ-PAIR-B-MODELES", category: "minimal_pair", labelFr: "Mots modèles en [b] : « balle », « bébé », « bateau »", recordFr: "« balle » … « bébé » … « bateau » (attaque [b] bien voisée, pas de [p]).", durationMs: { min: 3500, max: 6000 }, need: /balle.*bébé.*bateau/i, exclusive: true, alternativesFr: ALT_VOICE },
  { id: "REQ-PAIR-POISSON-POUSSIN", category: "minimal_pair", labelFr: "« poisson » / « poussin »", recordFr: "« poisson » … « poussin » (lentement, clairement).", durationMs: { min: 2500, max: 4000 }, need: /poisson.*poussin/i, alternativesFr: ALT_VOICE },
  { id: "REQ-PAIR-BOUCHON-BOUTON", category: "minimal_pair", labelFr: "« bouchon » / « bouton »", recordFr: "« bouchon » … « bouton » (lentement, clairement).", durationMs: { min: 2500, max: 4000 }, need: /bouchon.*bouton/i, alternativesFr: ALT_VOICE },
  { id: "REQ-PAIR-BOIS-POSE", category: "minimal_pair", labelFr: "« Je bois » / « Je pose »", recordFr: "« Je bois. » … « Je pose. »", durationMs: { min: 2500, max: 4000 }, need: /je bois.*je pose/i, alternativesFr: ALT_VOICE },
  { id: "REQ-PAIR-PAIN-BAIN", category: "minimal_pair", labelFr: "« un pain » / « un bain »", recordFr: "« un pain » … « un bain » (attaques [p] / [b] nettes).", durationMs: { min: 2500, max: 4000 }, need: /un pain.*un bain/i, alternativesFr: ALT_VOICE },
  { id: "REQ-PHON-P", category: "phoneme", labelFr: "Son isolé /p/", recordFr: "/p/ seul (explosion des lèvres, sans voyelle « peu » après), 3 fois, environ 400 ms d’écart.", durationMs: { min: 1200, max: 2000 }, need: /\/p\//, alternativesFr: ALT_VOICE },
  { id: "REQ-PHON-M", category: "phoneme", labelFr: "Son isolé [m:] (« mmm »)", recordFr: "[m:] tenu, lèvres fermées, sans voyelle après : environ 600 ms à 1,5 s, 2 fois.", durationMs: { min: 600, max: 1500 }, need: /\/m\//, alternativesFr: ALT_VOICE },
  { id: "REQ-PHON-S", category: "phoneme", labelFr: "Son isolé [s:] (« sss »)", recordFr: "[s:] tenu (le serpent), sans voyelle après : 1,5 s.", durationMs: { min: 1000, max: 1500 }, need: /\[s:?\]|\/s\//, alternativesFr: ALT_VOICE },
  { id: "REQ-PHON-CH", category: "phoneme", labelFr: "Son isolé [ʃ:] (« ch »)", recordFr: "[ʃ:] tenu (« chut » sans le « ut »), sans voyelle après : 1,5 s.", durationMs: { min: 1000, max: 1500 }, need: /\[ʃ:?\]|\/ʃ\//, alternativesFr: ALT_VOICE },
  { id: "REQ-INST-TAMTAM", category: "musical_object", labelFr: "Tam-tam (djembé) : coups graves", recordFr: "Tam-tam / djembé : un coup grave isolé, puis deux coups (« boum, boum »).", durationMs: { min: 800, max: 2000 }, need: /tam-tam|djemb|drum/i, alternativesFr: ALT_REAL },
  { id: "REQ-INST-CLOCHE", category: "musical_object", labelFr: "Clochette : tintement aigu", recordFr: "Petite clochette à main : un tintement isolé, puis deux (« ding, ding »).", durationMs: { min: 800, max: 2000 }, need: /\bbells?\b/i, alternativesFr: ALT_REAL },
  { id: "REQ-INST-MARACAS", category: "musical_object", labelFr: "Maracas : secousse", recordFr: "Maracas : une secousse courte isolée, puis deux (« tchic, tchic »).", durationMs: { min: 500, max: 2000 }, need: /maracas/i, alternativesFr: ALT_REAL },
  { id: "REQ-INST-SIFFLET", category: "musical_object", labelFr: "Sifflet : court et long", recordFr: "Sifflet : un coup court (« tuut ») et un coup long (« tuuut », environ 1 s).", durationMs: { min: 400, max: 1500 }, need: /whistle/i, alternativesFr: ALT_REAL },
  { id: "REQ-CORPS-PERCUSSIONS", category: "musical_object", labelFr: "Percussions corporelles (mains, genoux)", recordFr: "Frappes de mains : trois fortes puis trois douces ; rapides puis lentes ; deux frappes de mains et une tape sur les genoux.", durationMs: { min: 3000, max: 8000 }, need: /hand claps|body percussion|claps?,/i, alternativesFr: ALT_REAL },
  { id: "REQ-ANIM-OISEAU", category: "animal_environmental", labelFr: "Chant d’oiseau (« cui-cui »)", recordFr: "Petit oiseau : pépiements courts.", durationMs: { min: 2000, max: 3000 }, need: /bird/i, alternativesFr: ALT_REAL },
  { id: "REQ-ANIM-CHEVRE", category: "animal_environmental", labelFr: "Chèvre qui bêle", recordFr: "Chèvre : un bêlement.", durationMs: { min: 1500, max: 2500 }, need: /goat/i, alternativesFr: ALT_REAL },
  { id: "REQ-ANIM-CHIEN", category: "animal_environmental", labelFr: "Chien qui aboie (non agressif)", recordFr: "Chien : deux aboiements, ton non agressif.", durationMs: { min: 1500, max: 2500 }, need: /\bdog\b/i, alternativesFr: ALT_REAL },
  { id: "REQ-ANIM-POULE", category: "animal_environmental", labelFr: "Poule qui caquette", recordFr: "Poule : caquètement court (« cot-cot »).", durationMs: { min: 1500, max: 2500 }, need: /\bhen\b/i, alternativesFr: ALT_REAL },
];

const TARGET_BY_ID = new Map(RECORDING_TARGETS.map((t) => [t.id, t]));
export function recordingTarget(id: string): RecordingTarget | undefined {
  return TARGET_BY_ID.get(id);
}

/** Targets named by one needs-sound-asset.tsv spec, in catalogue order (exclusive targets stop the search). */
export function targetsForNeed(spec: string): string[] {
  const out: string[] = [];
  for (const t of RECORDING_TARGETS) {
    if (!t.need?.test(spec)) continue;
    out.push(t.id);
    if (t.exclusive) break;
  }
  return out;
}

const PHONEME_TARGET: Record<string, string> = { s: "REQ-PHON-S", c: "REQ-PHON-CH", m: "REQ-PHON-M" };

/** Phoneme fragments of a text (« sss », « ch », « mmm », « fff »…) → recording targets (a new id for an unlisted sound). */
export function phonemeTargets(text: string): string[] {
  const out = new Set<string>();
  for (const part of quotedParts(text)) {
    if (!PHONEME_RE.test(part)) continue;
    const first = part[0]!.toLowerCase();
    out.add(PHONEME_TARGET[first] ?? `REQ-PHON-${first.toUpperCase()}`);
  }
  return [...out].sort();
}

const INSTRUMENT_WORDS: [RegExp, string][] = [
  [/tambour|tam-tam|djemb/iu, "REQ-INST-TAMTAM"],
  [/cloche|clochette|grelot/iu, "REQ-INST-CLOCHE"],
  [/maracas/iu, "REQ-INST-MARACAS"],
  [/sifflet/iu, "REQ-INST-SIFFLET"],
];
const SOUND_OF_RE = /(le|un) (son|bruit) (du|de la|de l’|des|d’un|d’une) (tambour|tam-tam|cloche|clochette|grelot|sifflet|maracas|djembé)/iu;
const QUALITY_RE = new RegExp(`(?<!${W})(grave|aigu|aiguë)(?!${W})`, "iu");

/**
 * TTS stand-ins for a REAL sound whose quality is the objective: an ART.SND item that asks to compare grave/aigu
 * (the voice cannot carry pitch of an instrument), or a text that says it plays « le son du tambour » while only a
 * synthetic voice is heard. Returns the instrument targets to request (drum, bell, whistle when unspecified).
 */
export function realSoundStandIn(text: string, objectiveIds: readonly string[]): { targets: string[]; reason: string } | null {
  const sndObjective = objectiveIds.some((o) => o.startsWith("ART.SND."));
  if (sndObjective && QUALITY_RE.test(text)) {
    return { targets: ["REQ-INST-CLOCHE", "REQ-INST-SIFFLET", "REQ-INST-TAMTAM"], reason: "grave/aigu compared with a synthetic voice: the child never hears an instrument pitch" };
  }
  const m = SOUND_OF_RE.exec(text);
  if (m) {
    const word = m[4]!;
    const hit = INSTRUMENT_WORDS.find(([re]) => re.test(word));
    if (hit) return { targets: [hit[1]], reason: `« ${m[0]} » is read by the synthetic voice instead of being heard` };
  }
  return null;
}
