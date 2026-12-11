# Teka Edu V2 monthly content production workflow

Complete and review the annual competency distribution first. After the authorized PS/MS/GS pilot, produce September for all three grades as the first end-to-end package. Gate scaling on complete September review and publication rehearsal. Then proceed through October, November, December, January, February, March, April, May, June and the partial closing month. Each package requires authorization in the applicable content phase. The current phase produces the blueprint and workflow.

**Ownership and rules (owner directive 2026-12-06).** Claude Code plans and produces each monthly package (PS, MS
and GS) after the owner authorizes that content phase; bulk production is never started inside a technical phase.
Follow the Cycle 1 curriculum mapping and the versioned DRC calendar, month by month from 1 September to the
configured year end. Preserve September's 66 grade/date assignments and their corrected historical editions; reuse
established mechanics and the media registry for October onward. Lessons stay interactive, illustrated and French
audio-guided, startable with minimal adult preparation, with no routine printouts or special materials. Keep
physical or screen-unassessable competencies explicitly separate from digitally assessed ones. Late joiners reach
current-period activities without completing the earlier backlog; revision is offered, never forced. Illustrations
follow the brief-and-batch procedure in [`TEKA_EDU_V2_MEDIA_ASSET_STRATEGY.md`](TEKA_EDU_V2_MEDIA_ASSET_STRATEGY.md);
a package whose required art is missing is `WAITING_FOR_ILLUSTRATIONS`, not shipped with placeholders.

## Package contract

| Section | Required contents |
| --- | --- |
| Release descriptor | Package ID and immutable revision, prior compatible release, curriculum release, grade references, month and active calendar version, approvers, validation reports and signed publication intent. |
| Coverage matrix | For every applicable grade objective, source anchor, prerequisite, introduced/practiced/consolidated/revisited stage, qualified independent items available, open gap, evidence boundary and reviewer disposition. Keep lived objectives visible. |
| Reusable catalog | New or existing immutable lesson/step, item bank and template/schema versions, accessibility alternatives, item ordering, accommodations, intended evidence and test fixtures. |
| Daily plans | Exactly one logical plan per eligible grade/date using versioned plan definitions. Include grade applicability, learning purpose, pinned lesson versions or approved alternatives, activity count and a configurable duration range. Use configurable ceilings validated on each grade. Include neutral stop/resume and revision based on prerequisites. |
| Calendar assignments | Versioned list of ISO dates by grade with profile digest and exclusion reasons. Validate complete coverage, duplicates, orphan or wrong-grade plans, skipped holiday dates and migration to a newer calendar. |
| Media | IDs, variant and file digests, readable rights and attribution, language/script and pronunciation notes, dimensions/duration, alt text, answer disclosure, per-hash review and use manifest. |
| Evidence | Validator output, authorized approval events, independent QA commands and results, device/input matrix, release performance, publish and rollback rehearsal. Exclude raw child identifiers/voice recordings. |

## Production and acceptance

1. Import the reviewed competency distribution and verified calendar. Pick the smallest reusable set that supports new objectives plus different independent practice items and spaced revisits. Calculate cost from new lesson versions, unique items/clips/visuals, reuse and reviewer throughput. Compare initial estimates with pilot effort. A date assignment can reuse an approved plan or component. September's 66 grade/date assignments are a scheduling requirement.
2. Write instructions for a child who starts immediately. No mandatory prep, printouts or materials. Validate French, conceptual load, contextual familiarity, layout, no answer leakage, neutral feedback, replayability and the alternative route. Lived objectives may be explained or modeled, with separate explicit evidence boundaries.
3. Create question banks with distinct exemplars, controlled distractors and explanations. Use the approved grade-specific design. Preview unsupported accessibility states, keyboard and single-pointer alternatives, tested touch sizes, low connectivity, interrupted audio, exercise resume and non-punitive exit.
4. Review curriculum, phonology and audio, art and accessibility individually at the delivered version. Validate source coverage and approved assets, check playable dates for every grade, and test actual bytes/performance and language interactions on target devices. Record approvals per role and item risk. A changed hash returns the relevant asset to review. [QA criteria](TEKA_EDU_V2_QAQC_ACCEPTANCE_CRITERIA.md)
5. Stage the exact immutable package. Exercise publish, unauthorized access, retirement, stale client, convergent retry, progress continuity and rollback with isolated fixtures. An authorized publisher atomically switches the eligible grade/date release pointer set. Existing sessions keep their pinned content. Rollback moves pointers to a compatible approved release, or makes the affected suggestions unavailable when unsafe. Preserve authorized history and audit every action. Withdraw an unsafe asset from new starts immediately and scope existing-session intervention under the release incident procedure.
6. Record post-publication date and media checks, open issues by grade, coverage deltas, actual production/review time and effort to reuse next month. Amend future distributions through review and versioning. Keep revisions free of forced catch-up or compliance-based play rewards.

## French narration: pronunciation control (proposed by Phase 08.2 speech stream; owner adoption pending)

Applies to every narrated clip of a month package, before any listening session. Details:
`docs/v2-phase08.2/FRENCH-SPEECH-ARCHITECTURE.md` and `docs/v2-phase08.2/PRONUNCIATION-RULES.md`.

1. **Render only through the rule pipeline.** Month tools must call `teka_audio` (planner + versioned rules + lexicon +
   adapter). Raw espeak-ng default phonemes per sentence are not allowed: this is how the 128 incorrect « plus »
   requests of Sep–Jan were produced.
2. **Occurrence inventory first.** Run the « plus » inventory (`teka_audio.plus_inventory`) and the lingref engine
   (`teka_audio.lingref`) on the month's texts. Each occurrence must have a context class, an expected form and a rule
   id. Ambiguous or new classes are resolved by the editor and a French-fluent reviewer **before** rendering. There is
   never a global word replacement.
3. **Request diff.** Every rule, lexicon or policy change ships with a request diff over all texts already produced
   (`probe/request_dump.py` old vs new code). It must touch only the intended items, and approved sets need an explicit
   listed defect.
4. **Adapter guarantees.** Phoneme IDs fed to the voice are asserted, stored in provenance and hashed. An unknown
   symbol, a dropped symbol or a discarded override stops the render.
5. **Known model artefacts.** A phrase-final [ply] is written `plyː` (the siwis voice adds an [s] to a bare final [ply]).
   New artefacts found by the verifier go into the rule registry with a test.
6. **Verification order.** Automated verification (QA decider + « plus » verifier) → risk-based acceptance
   (`teka_audio_qa/autoaccept.py`) → human listening ONLY for the critical-exception queue → owner decision on those.
   Each step is bound to the exact sha256. An acceptance never transfers to a regenerated file.
7. **Corrections.** Only affected items are regenerated, as new versions (`id@n+1`, a unique version per attempt, ≤ 2
   attempts). Identical requests are grouped. Historical files are never overwritten (`teka_audio.selective`,
   `teka_audio.versions`).
8. **Owner feedback becomes fixtures.** Each owner listening comment about a pronunciation is added to
   `config/plus-owner-statements.json` (or the matching fixture file) and tested.
   Owner inconsistencies are asked back as questions, not encoded as rules.

## Monthly audio acceptance (owner directive 2026-12-11, binding; supersedes the 08.3 sampling proposal)

Applies to Sept 2026 – Jan 2027, every new month, the pilot and every later correction. Policy and evidence:
`docs/v2-phase09a1/AUDIO-ACCEPTANCE-POLICY.md`; engine `tools/audio-qa/teka_audio_qa/autoaccept.py`; builder
`tools/audio-qa/scripts/acceptance_state_09a1.py`; release gate `scripts/v2/release-candidate/audio_acceptance_gate.py`.

1. Generate with the TEKA speech engine (phoneme control, rule registry, « plus » policy, approved name references);
   record request, phoneme ids and provenance for every file.
2. Run the full automated QA (words, phones, alignment, signal) and the « plus » verifier on every new sha256.
3. Build the acceptance state. Each file gets exactly one state: HUMAN_ACCEPTED (genuine in-page listening with recorded
   playback), AUTO_ACCEPTED (ordinary audio, no consequential automated finding), HUMAN_REVIEW_REQUIRED (critical
   exception), REGENERATION_REQUIRED (consequential automated defect, human refusal or open correction report),
   BLOCKED (integrity failure or failed critical regeneration).
4. REGENERATION_REQUIRED: targeted correction (current rules, markup override where the request is wrong), bounded
   regeneration (≤ 3 attempts, new versions `id@n+1`, never overwrite), re-verification of the new bytes, then the
   engine decides again. Still defective after the bound → HUMAN_REVIEW_REQUIRED.
5. Freeze the candidate manifest, then build the exception list with `--owner-policy
   docs/v2-phase09a2/OWNER-GENERAL-APPROVAL-2026-12-11.json` (policy 2.x, owner decision 2026-12-11, permanent): inconclusive
   warnings and clean critical content are covered by the owner's general approval (`OWNER_POLICY_ACCEPTED`); only
   genuinely consequential unresolved items remain, each with reason, expected form, evidence and proposed correction.
   Do not send listening queues to the owner; correct, replace or exclude the activity/lesson instead.
6. Release only lessons whose every audio file is HUMAN_ACCEPTED, AUTO_ACCEPTED or OWNER_POLICY_ACCEPTED in the frozen state
   (audio gate, enforced by the signed publication operator);
   lessons with open items are excluded, not blocking. AUTO_ACCEPTED is publication eligibility only: educator, rights,
   owner acceptance and the production authorizations remain separate.
7. After release, defects are reported on the corrections page; an open report blocks the bytes and starts step 4; the
   corrected lesson is published as a new edition (content-only), history kept.
