# V2 Phase 04: September package and reusable templates (technical plan)

Status: design only. No lesson content or application code changed, and nothing was run. Line-level claims come from reading the source.

## 1. Scope from the coverage matrix

`SEPTEMBER-COVERAGE.tsv` is complete: 66 rows, 22 dates × PS/MS/GS, batches 1–5 (15, 15, 15, 15, 6 lessons). Columns used here: `grade, date, batch, title, objective_ids, mechanic, approval_status, proposed_media`.

| Matrix mechanic | Rows | Delivered by |
| --- | --- | --- |
| `current:listen_and_choose` | 27 | exists |
| `current:sort_by_group` | 9 | exists |
| `current:compare_quantities` | 5 | exists |
| `proposed:order_sequence` | 5 | new, §5.1 |
| `proposed:place_one_each` (3), `proposed:build_collection` (3) | 6 | new `place_items`, §5.2 |
| `proposed:match_equal_sets` | 3 | new `match_quantity`, §5.3 |
| `registry-only:guided_practice@1` | 11 | new pilot renderer, §5.4. The Phase 02 template exists, the pilot player cannot play it |

25 of the 66 rows cannot be authored until §5 lands. The other 41 can.

## 2. What blocks 66 assignments today

Storage already fits. `0025` allows any September date, and one `grade + date + slot` route per lesson key. Use slot 1. **No migration is needed.**

| Where | Assumption | Minimum additive change |
| --- | --- | --- |
| `pilot-transport.ts:32` `PILOT_FIXTURE_DAY` | one day, "2026-09-03" | control date, §4 |
| `pilot-transport.ts:303` `date.source: "fixture"` | one source | add `"control"` |
| `family.ts` `pilotDayFor`, `writeScope`, `lockRoute` | the run's date is the fixture day | use the edition's `assignment_date`, checked against the window (§7) |
| `family.ts` `plansFor` | in-progress runs of **any date** override `bySlot[slot]`, then the date filter drops them | filter attempts by `assignment_date`. Otherwise a run left open on another day hides today's lesson |
| `family.ts` `endOtherRuns` | matches on slot only | match date and slot. Otherwise opening one date **ends progress on another** |
| `media.ts` `routeDay`, `pilotMediaGrant` | grant covers the fixture day and attempted editions | grant covers the availability window (§7) and attempted editions |
| `authoring.ts:46` `PILOT_MAX_VERSIONS = 64` | fewer than 66 | keep it. Validate per batch (≤15), aggregate in the month validator |
| `authoring.ts:281-302, 791` reference package | exactly 3, all September | leave unchanged as the regression package |
| `authoring.ts:49` `PILOT_KIND_EVIDENCE` | three kinds, all `O` | add the new kinds (§5) |
| media manifest: 512 assets, 256 KiB (`media.ts:55-56`) | pilot size. September is likely above 512 (estimate, about 12 per lesson) | 2048 assets, 1 MiB; cache the parsed index by manifest mtime and size. Per-file byte verification stays |
| media requests / index: 1024 entries, 512 KiB per file | one file for 3 lessons | one requests file and one index per batch |
| `editorial.ts:54, 561`, `pedagogie/pilote/page.tsx:70` | September window; default draft date and calendar v1 | window stays. Default date comes from the selected matrix row |

The `plansFor` and `endOtherRuns` rows are prerequisites: fix and test them before a second date is published.

## 3. Package, validator, batch publishing

### 3.1 Files

`pilotContentPath` accepts flat `content/v2/pilot/<kebab>.json` only. Keep that guard and use name prefixes.

- `sep-month.json`, new schema `teka-v2-month/1`: `{month, calendar, releaseId, batches:[{batch, manifest}], assignments:[{grade, date, batch, lessonId, version, source}], preserved:[{lessonId, version, contentSha256}]}`.
- `sep-batch-N.json`: an ordinary `teka-v2-pilot-package/1` manifest with its own `mediaRequests` and `mediaIndex`. `versionsPerGrade` is set from the batch's real counts.
- One lesson file each, `teka-v2-pilot-fixture/1`, unchanged shape.

Naming rules:

- `lessonId` is assigned once in the month manifest, in the reserved 9xxx block, and never derived from the date at read time. The existing `…-9001` ids stay.
- Activity keys must be **unique per grade within a requests file**, because usage tags are `<GRADE>:<activityKey>:<role>` (`ambiguous_media_usage_tag`). Use e.g. `d0904-1`. Existing keys do not change.
- The database `lesson_key` maps 1:1 to `lessonId`. Its route is immutable, so moving a published lesson to another date needs a new key. Confirm the key the editorial flow used for the three pilots before seeding.

### 3.2 Read-only month validator

New `src/server/v2/pilot/month.ts` and `scripts/v2/month.ts check|report [--batch N]`. Like `pilot.ts`: offline, no database, network or env, no writes, non-zero exit on any issue. It reuses `checkPilotPackage` per batch, then checks:

1. The calendar yields exactly 22 eligible September dates, and `grades × dates` equals the 66 assignment keys: no gap, duplicate or extra.
2. Each assignment matches its fixture (grade, `plannedDate`, id, version) and appears in exactly one batch manifest.
3. Each assignment matches the TSV row: title, objective ids, batch, mechanic. `registry-only:guided_practice@1` and `proposed:X` map through the table in §1.
4. Ids, titles and (mediaId, version) → digest and kind are consistent **across** batches.
5. The `preserved` identities match (§8).
6. Existing per-lesson rules: objective grade, introduce month, evidence mode, transcripts, alt text, group quantities.

A partial month is reported as `missing:<grade>:<date>`. `--batch N` checks one batch without requiring the others. The report lists each approval axis separately (§9) and derives no overall "approved". The TSV is an input to check against and is never rewritten.

### 3.3 Isolated batch publishing

- Same gates as today: V2 fixture flag, test/ci, disposable `fictional_fixture` database, toggles, MFA staff. Never `teka_v2` writes, never `publish_release`. Published Phase 02 releases and all V1 and production publication paths stay untouched.
- Drafts: one `lesson_edition` per lesson through the existing draft path.
- Publication: one additive route taking an `editorial_owner` decision that lists, **per edition**, `editionId, reviewedSha256, expectedVisibleEditionId, resumePolicy`, plus the existing scope and attestations. One transaction, all or nothing, entries applied in route order to avoid lock inversion. It writes the same `edition_event` rows as single publication and rechecks `checkPilotDraft` for each. No "publish month" or implicit selection.
- Re-running is refused by the compare-and-set, never duplicated. Rollback of one lesson is the existing withdrawal.

## 4. Clean V2 date control

- One server module `pilot/day.ts`: `pilotControlDay(env)`. Reads `TEKA_V2_PILOT_DAY` only when `canUseV2Foundations(env)` holds; strict ISO civil date; unset means `2026-09-03`; set but invalid means closed, not a silent default.
- `family.ts` and `media.ts` both use it. No client parameter, query, header, device clock, or the V1 learning clock.
- Non-eligible day: no "today" plan. The library still lists earlier eligible dates.
- A real civil clock for V2 is a later, separate decision.

## 5. New reusable interactions

Common rules: each is a new variant of `pilotActivity` with the existing `activityCommon` fields (intro, prompt, help, positive, retry, each text plus audio). Strict params, no score, timer or attempt limit. The server rechecks every answer with `checkPilotAnswer`. Every gesture is a tap, click, Enter or Space; drag is never required. Targets are at least 48 px, focus is visible, state changes are announced in a polite live region, colour is never the only cue, reduced motion is honoured. Adding union variants leaves existing descriptors and their hashes unchanged.

### 5.1 `order_sequence`

- Params: `{ steps: [{key, labelFr, illustration}] (2–4, listed in correct order), startOrder: key[] }`.
- Answer: `{kind, orderedKeys: key[]}`. Correct only for the exact order.
- Vocabulary and gestures: *carte, place, d'abord, ensuite, enfin*. « Touche une image, puis touche sa place. » Tap a card (selected), tap a numbered slot. Tapping a filled slot returns the card. « Vérifier » is enabled when all slots are filled.
- Accessibility: slots named « Place 2 sur 4, vide » or with the card label; order follows reading order in portrait and landscape.
- Authoring checks: unique keys, labels and art; `startOrder` is a permutation and **not** the solved order (never shuffled at runtime); the order must be unambiguous from the pictures (human review). PS rows use 2–3 steps.

### 5.2 `place_items` (structured counting and manipulation)

- Params: `{ mode: "one_each" | "build_count", item: {labelFr, illustration}, supply: int ≤ 12, targets: [{key, labelFr, illustration}] (one_each: 1–5; build_count: exactly 1), count?: 1–10, model?: illustration }`.
- Answer: `{kind, placed: [{targetKey, count}]}`. `one_each`: every target has exactly 1. `build_count`: the target has exactly `count`.
- Vocabulary and gestures: *un, chacun, encore, enlève, assez, autant*. Tap « Ajouter » on the supply then a target (one target: a single tap adds). Tap a placed item to remove it. « Vérifier » is always available, so the child decides when it is enough.
- Accessibility: real buttons « Ajouter une graine au plateau » and « Enlever une graine »; live count per target. The count is announced to assistive technology but shown on screen only if the reviewer accepts that it does not give the answer away.
- Authoring checks: `supply` exceeds the correct total so stopping is meaningful; `supply ≥ targets` for `one_each`; `count` present iff `build_count`; `count` consistent with prompt text and any model art; quantity range per grade matches the matrix intent; fixed anchor layouts from `layout.ts`.

### 5.3 `match_quantity` (small, reuses compare rendering)

- Params: `{ model: group, options: group[2–3] }`, group = `{key, labelFr, illustration, quantity 1–10, distribution?}`.
- Answer: `{kind, groupKey}`. Vocabulary: *autant, pareil*. One tap on a group.
- Checks: exactly one option equals the model's quantity; option quantities distinct; the matching option's layout differs from the model's; labels must not state the number.

### 5.4 `guided_practice` (pilot renderer)

- Params: `{ steps: safeText[1–6] with audio, adultPromptFr, illustration? }`. Answer `{kind, done: true}`. Gestures: « Écouter », « Suivant », « Nous l'avons fait ».
- Evidence `O` or `P`. Completion records participation only, never correctness, speech or mastery, and the parent text says so. No microphone.
- `positiveFr` and `retryFr` stay required by the common fields; the retry clip is unused. Prefer that over loosening the common shape.

Evidence modes: `order_sequence`, `place_items`, `match_quantity` serve `O`. Each of the 25 rows still needs its objective's evidence mode confirmed by the validator.

Touch points per kind: contract and media uses, `checkPilotAnswer`, transport `pilotAnswer`, player component and pure state reducer, authoring (request roles, evidence map, preview), editorial preview, tests.

### 5.5 Preserving progress

- Activity-level progress, replay rows and history work unchanged for new kinds: stages and transitions are the same.
- Today partial placements are local and lost on reload. For `sort_by_group`, `order_sequence` and `place_items`, add an optional `draft` (keys and counts only) to the stored snapshot and a `save_draft` transition: practice stage only, same cursor, revision +1, validated against the activity, cleared on advance. Send it on pause, exit and page hide, not on every tap.
- This fits `teka-v2-pilot-progress/1` in SQL (≤16 KiB, history kind `progressed`) with no migration. The application schema is strict, so older code cannot read a row holding `draft`: deploy readers first, and treat rollback as needing a fresh disposable database.
- It is a separate step after the new kinds; the kinds do not depend on it.

## 6. Media authorisation and pins

Keep the current model:

- Lesson refs pin `(mediaId, version, sha256)` inside the edition content, which the database digest binds. Changed bytes mean a new media version **and** a new lesson version. Never repin a published edition.
- Bytes are served only by `/api/v2/pilot/media/<sha256>?child=` after `child:read`, when a re-validated entitled edition pins that digest and a manifest alias matches ref, kind and digest. Reads stay digest-verified, private, no-store.
- Entitled editions: visible editions of the child's own route within the window (§7), plus attempted editions (existing 32 limit). Replace the day equality with a date range, with `limit` raised to the window size (≤22). Never "any digest in the manifest".
- The runtime manifest says `isolated_evaluation_only`: availability, not approval. Rights and human approval live in the Phase 02 `mediaMetadata` index. Publish-check requires approved entries; the manifest never implies them.
- One monthly manifest is assembled offline from batch outputs. Aliases sharing a digest must agree, as now.

## 7. Library: cross-date availability without history writes

Assumption to confirm: "without history writes" means availability is computed and **listing or previewing writes nothing**. A child who explicitly starts a library lesson gets a normal attempt.

- Window: visible editions of the open enrollment's calendar version and grade with `max(2026-09-01, startDate) ≤ date ≤ control day`, on eligible dates. Future dates are never listed, opened or given media.
- Add `library: [{lessonVersionId, date, titleFr, run}]` to the child view (≤22 entries). `plans` stays "today", max 3.
- GET stays a pure read. No availability rows, "missed" markers, backfill, or rewritten dates. Open and transition accept an edition only if it is in the window, or has an existing run that the current closed/resume rules allow.
- An attempt keeps the lesson's route date as `assignment_date`; `started_at` records when it really happened. Do not present the route date as the day the child did it.
- RLS already limits family reads to the enrolled grade and calendar, so the date window is an application rule. State that in tests.
- If a preview that never writes is wanted instead, it is a local-only player mode; decide before building.

## 8. The three existing 3 September pilots

- Preserve `ps-les-mots-du-jardin.json`, `ms-le-panier-d-oka.json`, `gs-les-coquillages-d-oka.json` byte for byte, as `LSN2-{PS,MS,GS}-9001@1`. Include them in batch 1; do not regenerate or restyle them.
- Identity is content only: `contentSha256 = SHA-256(canonical {schema, lesson, pins})`. Date, path, formatting, batch and approval state are excluded. `sourceSha256` tracks bytes separately.
- Record the three `contentSha256` values in `sep-month.json` `preserved` from `scripts/v2/pilot.ts identity` before any other change. **Not recorded here:** the command was not approved to run in this session.
- The fixtures are `unpinned`. Pinning changes `contentSha256`, so record both the unpinned identity and, after pinning, the pinned one. The database digest (`teka_jsonb_sha256` of the pinned descriptor) is a third, different value; never compare across them.
- A manifest names one requests file, so copy the pilots' request entries verbatim (same refs, text and usage tags) into batch 1's file. Leave `media-requests.json` unchanged for the reference package. The validator checks that the copies match.

## 9. Independent approval states

Keep these as separate fields with separate actors. None implies another.

| Axis | Source of truth |
| --- | --- |
| Planned | matrix `approval_status` |
| Technically validated | validator and tests for an exact content digest |
| Pedagogical / language review | human record against `contentSha256` (not stored by the pilot today) |
| Media rights and human approval | `mediaMetadata` review lineage per (mediaId, version, sha256) |
| Release decision | owner; open for the three pilots |
| Fixture publication | `edition_event`, private evaluation only |

New content digest means content and technical states start again. New media version means its approval starts again. The batch report shows counts per axis with no merged status.

## 10. Delivery order and tests

1. Multi-date fixes (§2), control date, media window, library. Tests: a run open on 09-03 survives opening 09-04; today's plan is not hidden; no GET writes; future date refused for lesson and media; other grade, child and household refused.
2. Month validator and batch 1 manifests with the three preserved identities. Tests: 66-key coverage, duplicate, gap, drifted identity, manifest limits.
3. `order_sequence` and `place_items`, then `match_quantity` and `guided_practice`. Tests: answer checking, reducers, keyboard-only e2e, existing three hashes unchanged.
4. Batch publication route on a disposable database. Tests: all-or-nothing, stale digest, role refusals, no `teka_v2` or V1 change.
5. Draft persistence.

Open questions for the owner or coordinator: the library write meaning (§7); `lessonId` numbering and the database `lesson_key` of the existing pilots (§3.1); whether the count display in §5.2 is acceptable; who records pedagogical review, since the pilot stores none.
