# Teka Edu V2 media asset strategy

Phase 00 proposal · 2026-12-02. Owner requirements are original visuals, pre-generated French speech, provenance, accessible alternatives, human pronunciation review, and prior approval for external spending. Phase 00 produced specifications only.

## Repository evidence and storage

Legacy `content/monthly/2026-09/assets` includes manifest, source, specification and resized WebP files. `src/server/editorial/assets.ts` and `src/server/db/schema/editorial.ts` provide checks and digest-backed image records with PNG/JPEG/WebP support. The legacy assets are coupled to revision and offer rules, and the media contract has no audio support. Reuse image validation and digest patterns subject to tests. Build a V2 manifest and asset approval flow.

Use a stable asset ID and immutable revision with SHA-256 for source and each file. Store language/locale, purpose, source or creator, rights and allowed uses, attribution, generation/recording provenance, and version status. Include alternate text, transcript, pronunciation guidance where relevant, duration/dimensions, variants and checksums, review decisions and links to uses. Keep editable masters in restricted authoring storage. Keep optimized revisions in a durable Teka-only volume with DB metadata and a versioned manifest for restore reconciliation. Same bytes can share a blob across clearly distinct descriptors. Exact deduplication by hash is sufficient initially.

| Asset | Authoring and delivery |
| --- | --- |
| Illustration | Editable SVG or layered/raster master. Precompute WebP at widths such as 320/640/960 with PNG only where required. For SVG, restrict to first-party reviewed static geometry or rasterize. Reject script, external resources and active markup. Keep silhouettes identifiable at small sizes and avoid colour-only clues. |
| Speech | Author and review a French script. Keep lossless mono WAV masters. Produce mono MP3 as the compatibility rendition. Add Opus only if browser and byte evidence justify it. Test clean starts, ends and consistent listening level across clips. |
| Request handling | Verify file signature, full decode, extension, duration/dimensions, size, checksums, metadata, language, rights and review. Strip unintended metadata. Use same-origin transport and user-initiated playback with replay/control, range support and an accessible error state. Keep drafts access-controlled. Public-cache eligibility requires an explicit clean manifest flag and content-hashed URL. |

Use identifiable blocks of one instruction each. Record pronunciation of letter names and letter sounds separately. A French-fluent pedagogy reviewer listens to every sensitive item at actual playback speed in context. Check intended regional pronunciation, articulation, liaison, elision, syllable boundaries and absence of inserted vowel sounds in isolated phonemes. Record accept/rework with reviewer, date, asset version and reason. Use visual or transcript alternatives for instructions. If a listening assessment would be changed by a transcript, offer equivalent access to the lesson with practice-only attribution for the alternate task.

## French speech production options

| Option | Evaluation |
| --- | --- |
| Adult French recording | Preferred for phonemes, syllables, story acting and samples where warmth or accent matters. Requires recording time, consistent setup, speaker release and human review. Use permitted adult recordings for Phase 01. |
| Local Piper with a documented French voice | Batch offline for ordinary instructions if quality passes. Pin engine and model version. Confirm voice/model and dataset rights plus attribution from the specific card. French Siwis is a candidate. Local `say` executable was present in the audit, but installed voices, rights for published output and resultant pronunciation are unverified. [Piper engine](https://github.com/OHF-Voice/piper1-gpl) · [Siwis model card](https://huggingface.co/rhasspy/piper-voices/blob/0c9c5d340496a47205a799eb046aab69334a88e9/fr/fr_FR/siwis/medium/MODEL_CARD) |
| Hosted Azure Speech | Official voice list includes French voices. Evaluate only for offline batches after owner approval, terms/output rights review and budget cap. Send reviewed generic scripts only. Approve a French voice based on a listening comparison, with fallback to adult recording for sensitive sounds. [Azure French voices](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=text-to-speech) |

No external calls during play. Phase 01 verifies tool availability locally and documents what was used. At Phase 04 compare clips for intelligibility with a small PS/MS/GS script suite and check desktop, touch and playback failure states. Runtime has no speech generation cost.

## Media request manifest examples

Every request records asset ID, target lesson/skill, educational purpose, script or visual brief, dimensions/duration, source/delivery formats, locale, alternate text/transcript, owner/reviewer, rights/provenance, production status and acceptance criteria.

| Stable ID | Purpose | Requirements and delivery | Acceptance |
| --- | --- | --- | --- |
| `mascot.teka.guide` | Shows how to start/replay and gives feedback. | Original mascot turnaround and neutral, greeting, retry and completion poses. Master SVG or PNG 1024×1024, WebP 320/640. | Recognizable at 100 CSS px, encouraging and distinct from references. Decorative states have no redundant alternative text. |
| `ps.objects.basket.three` | Supports early cardinality and mouse/touch targets. | Three independent common objects in distinguishable silhouettes and a container. Source SVG or PNG, each 512×512, WebP 320. | No hidden/overlapping objects or unintended count cues. Labels name depicted objects without revealing an answer. |
| `fr-FR.ps.guide.choose-picture` | Models a single-action instruction. | Generic script « Écoute, puis montre l’image. » WAV master, mono MP3 delivery, under 5 seconds. Transcript equals clip. | Audible on default laptop speakers. Clear pacing, no clipping, ready to replay. |
| `fr-FR.gs.syllable.sample` | Tests reviewed spoken syllable matching. | Content reviewer supplies target and distractor script plus pronunciation guidance. One clip per item, WAV to mono MP3. | No added schwa, prosodic cue, or differing loudness that gives away the answer. French reviewer approves every delivered clip before use. |

Original illustrations can be produced programmatically when suitable. Send manifest requests to Codex or another approved producer when additional illustration or audio tools are needed. A missing required asset blocks acceptance of its activity.

## Cycle 1 production readiness

Use approved grade-specific wording, reusable stock art and shared clips only where pedagogical intent and transcript match. The Hi-Fi TTS-derived SIWIS checkpoint is first for local evaluation. Release gating includes an exact lineage and a rights record that covers the checkpoint, performer, distribution and actual output. The Lessac lineage is restricted to local evaluation. Regenerated bytes require new human review. Sensitive phonology can use appropriately released adult French recording. [French audio quality](TEKA_EDU_V2_FRENCH_AUDIO_QUALITY_STANDARD.md) · [Monthly production](TEKA_EDU_V2_MONTHLY_CONTENT_PRODUCTION_WORKFLOW.md)

## Illustration production (canonical procedure, owner directive 2026-12-06)

Claude Code owns need assessment, briefs, batching, processing, integration and QA. Codex or ChatGPT only
generates the pixels. This replaces the Codex-supervised steps of `docs/DEVELOPMENT_WORKFLOW.md` §0.4.

**Art direction (fixed).** Universe *Le jardin d'Oka*, mascot Oka, the owner-restored Claude Code Phase 01 interface
(cream background, yellow navigation, rounded brown outlines, green play controls, navy text) and the approved
classroom-picture-card illustration library. Images look like professionally illustrated preschool books and
traditional classroom cards: warm, clear, uncluttered, recognizable at small sizes, culturally appropriate for
children in the DRC, pedagogically exact. Never reproduce protected characters or recognizable commercial artwork.
No redesign, no new artistic direction, no generic decorative AI art where a precise teaching image is needed.

**1. Reuse first.** For each lesson: state the objective and the visual content it needs; search the registry
(`content/v2/**/manifest.json`, the media review catalogue, `docs/design/ILLUSTRATION_GUIDELINES.md`); reuse any
suitable approved asset; use deterministic SVG/HTML for shapes, numerals, counting tokens and interface graphics
when pedagogically adequate; request only what is genuinely missing and educationally necessary.

**2. Batch request.** Consolidate missing items into a batch in the pending manifest
`docs/media/illustration-batches.json` (status `DRAFT` → `REQUESTED` → `DELIVERED` → `INTEGRATED`, or
`WAITING_FOR_ILLUSTRATIONS`). Each request is self-contained and in English, and contains: batch ID; grade (PS, MS,
GS); lesson IDs; learning objective; exact description; approved style references (repository paths, attached as a
contact sheet); required visual distinctions; composition and background; transparency; aspect ratio and output
size; suggested filename and destination; educational constraints; visual QA acceptance criteria.
Multiple-choice answers get equal scale, detail and salience so the art never gives the answer away. Counting
images show every object distinct and countable. Vocabulary and phonology images are unambiguous. Narrative
sequences keep characters and settings consistent across scenes.

**3. Generation route.** Use an available, already-authenticated Codex or ChatGPT image capability. The Codex CLI is
not assumed to generate images. If no direct route exists, Claude Code prepares one ready-to-paste English prompt
per batch plus the reference contact sheet, and the owner submits it. No paid API, no purchased credits, no browser
automation workarounds.

**4. Usage limit.** If generation is blocked by an exhausted allowance: tell the owner; mark the batch
`WAITING_FOR_ILLUSTRATIONS` with prompts, references and the reset time if actually shown; do not retry while the
limit holds; continue unrelated work; pause only dependent lessons. Temporary development placeholders must be
labelled as such and are refused by the release validators. On resumption, generate only the missing items.

**5. Integration and QA (Claude Code).** Visual and pedagogical inspection; crop and normalize; transparency where
required; WebP conversion and compression; responsive widths; naming; SHA-256 of raw source and every rendition;
provenance (tool, account type, date, prompt, references) and rights status; lesson and manifest wiring; browser
verification at PC and small viewports. Approved hashes and historical editions are never altered; a changed image
is a new version that returns to review. Qualified educator review and owner artistic acceptance remain human gates.
