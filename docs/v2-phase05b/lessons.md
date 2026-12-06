# Phase 05-B version 2 lessons: educator report and builder

Written 2026-12-05. **Draft: not reviewed, not approved, not released.** The builder's `check` and `build` passed;
its unit test, type check and lint have not been run. The six new pictures were looked at by the assistant (not an
educator review). **No recording has been listened to.** No product code or database was changed for this work.

Source of the wording: [editions.json](../../content/v2/phase05b/editions.json). Reasons refer to
[educator-corrections.md](../v2-phase05/educator-corrections.md). Approved version 1 lessons stay unchanged; each
item below becomes `version: 2` of the same lesson.

## What changes, for the educator

### Demonstration gave away a scored answer (A1–A7)

| Reason | Grade, date, lesson | Change in version 2 | Intro picture |
| --- | --- | --- | --- |
| A1 | PS 03, `LSN2-PS-9001` | `ecoute-pomme` example is *la chaise* | reused chair |
| A2 | MS 03, `LSN2-MS-9001` | `tri-1` sorts orange and goat; `tri-2` example is the pineapple | new orange/goat `@3`; reused pineapple |
| A3 | MS 07, `LSN2-MS-9005` | `ms0907-1` example: lighting the lamp at night | new |
| A4 | MS 09, `LSN2-MS-9013` | `ms0909-1` example: the girl reads on the mat | reused |
| A5 | MS 14, `LSN2-MS-9016` | examples are the ladle and the socks | new ladle; reused socks |
| A6 | GS 08, `LSN2-GS-9012` | `gs-b2-0908-1` example is bread | new |
| A7 | PS 08, `LSN2-PS-9012` | both intros use a red cloth | new |

The corrections draft asked for new pictures of the chair, pineapple and socks. The plan reuses existing ones
instead; please confirm they suit.

The draft also names the orange/goat picture `@2`. That number is already taken in the runtime by a picture showing
the old answers, so the corrected picture is **`MED2-PILOT-ART-DEMO-MS-GROUPING@3`**.

### The cue did not require what the lesson states (B1–B3, C)

| Reason | Lesson | Change |
| --- | --- | --- |
| B1 | MS 22, `LSN2-MS-9022` | `ms0922-2` and `-3` get a fourth picture (boy running near the house); labels follow position |
| B2 | GS 16, `LSN2-GS-9018` | prompts `-1`, `-2` no longer follow picture order; help `-1` reworded |
| B3 | GS 10, `LSN2-GS-9014` | `gs-b2-0910-3` asks which picture shows Moïse is hungry; retry reworded |
| C | MS 10, `LSN2-MS-9014` | *Touche l’objet qui est grand et rond.* |
| C | MS 04, `LSN2-MS-9004` | intro pictures show two children (reused); prompts become adult-led |

### Adult-led prompts

The prompts now say what the child does with an adult and end with *touche « J’ai fini »*. The screen records
participation only; it does not observe the action or the speech.

| Grade | Dates (September) |
| --- | --- |
| PS | 11, 14, 24 |
| MS | 04, 17, 18, 29 |
| GS | 07, 11, 22, 25 |

MS 04 appears in both tables. In total there are 22 version 2 lessons.

### Questions for the reviewer

- B1: in `ms0922-2` and `-3` the action is running in every choice, so they test who and where only.
- MS 04: intro recordings still name Nino and Sara. Check that the reused pictures fit.
- Adult-led wording: is each prompt short enough to follow, and is an adult realistically present?

Review rubric: see the end of [educator-corrections.md](../v2-phase05/educator-corrections.md).
Reviewer: ______  Date: ______  Decision per lesson: keep / revise / reject

## Media state and provenance

| Item | State |
| --- | --- |
| 6 new pictures (WebP) and 46 recordings (WAV) | In `content/v2/phase05b/generated/`, listed in `manifest.json`, named `<sha256>.webp` / `.wav`. All marked `isolated_evaluation_only`. |
| Automated file checks | Passed: request id, version, alt text or transcript; SHA-256, size, container header, picture dimensions, complete PCM length. |
| Listening | **Not performed.** Reading every sample is not listening approval. |
| Educator and rights review of new media | Pending. |
| Unchanged and reused media | Version and SHA-256 copied from [fixture-edition-use.json](../v2-phase05/evidence/fixture-edition-use.json). Their bytes were not re-read here. |
| 44 legacy recordings | Provenance resolved from Phase 03 ([evidence](evidence/legacy-audio-provenance.json)). Release rights pending. |

## Points to check by eye and ear

- Orange/goat picture: the orange sits above the basket; the alt text says *à côté du panier*.
- `BOY-RUN-HOUSE`: leafy bushes are on the left. Confirm they do not read as a tree.
- GS 25, activity 3: the manifest phonemes join *parce que…* to *Ensuite*. Listen for the missing pause.

## Builder

```sh
bash /private/tmp/teka-v2-phase05b.Wl0K8L/build-editions.sh check --assets content/v2/phase05b/generated/manifest.json
bash /private/tmp/teka-v2-phase05b.Wl0K8L/build-editions.sh build --assets content/v2/phase05b/generated/manifest.json
```

`build` writes `content/v2/phase05b/generated/lessons.json` and refuses while any ref lacks a digest. For each of
the 22 editions it holds a pinned `teka-v2-pilot-fixture/1` object (`fixture`), the digest of the version 1 source
file, a content digest and a pending human review. `packNotes` groups the lessons and reviewer checks. MS 22
choice order, labels and correct keys are enforced.

The fixtures are provisional pilot-only candidates. `release` is always `none`.

## Not done

- Unit test (`tests/unit/v2-phase05b.test.ts`), type check and lint not run.
- Nothing staged to a media store, published, approved or released. Nothing committed.
