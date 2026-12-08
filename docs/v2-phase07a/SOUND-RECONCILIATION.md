# Phase 07-A: sound documentation reconciliation (2026-12-08)

Scope: `docs/v2-phase06/SOUND-REGISTRY.md` and `DEMANDE-ENREGISTREMENTS.md` compared with the committed registry
outputs in `docs/v2-phase06/sound-registry/` (summary schema `teka-v2-sound-registry-summary/1`, TSV, lock, sources)
and the full registry in `teka_edu-evidence/sound-registry-v2/sound-registry.json` (sha256
`e306ef1f7d1a917d06bbdcddd342d1fb1de32d7a8f61243166c0812c9c4f2bc6`, 9,831,714 bytes, equal to the digest in the
summary). Only document counts and wording were changed. The registry, its builder and its inputs were not changed or
rebuilt; no classification was changed. Approval states are unchanged: release, rights and educational approval
« none »; nothing listened to by this work.

## Expected totals: confirmed

| Count | Expected | Registry (summary `counts`) |
| --- | ---: | ---: |
| distinct audio files | 4,499 | 4,499 (TSV 4,499 rows; lock 4,499 rows) |
| sound-sensitive | 230 | 230 |
| recording requests | 27 | 27 |
| blocking requests | 18 | 18 (`blocks_item`); 8 `owner_decision`, 1 `upgrade` |

Other registry counts: 4,436 in use, 63 not used; 4,788 media references, 4,715 usages, 43 files shared across months;
4,440 Piper, 59 unconfirmed, 0 recorded, 0 licensed; 270 listening-required; 67 flagged (16 phoneme stand-in,
6 real-sound stand-in, 45 needs-sound-asset); 1 file with a decision (listening and educator OK). Files per month
1,012 / 952 / 894 / 900 / 792 (Sep / Oct / Nov / Dec / Jan; a shared file counts in each month).

## Stale counts and wording (fixed in this branch)

| Document | Was | Now (registry) |
| --- | --- | --- |
| SOUND-REGISTRY.md title, scope | September to December 2026 | September 2026 to January 2027 |
| SOUND-REGISTRY.md files table | full registry `sound-registry-v1/`, 8.1 MB, 3,720 entries; « the 20 recording requests » | `sound-registry-v2/`, 9.8 MB, 4,499 entries; 27 requests; note that `v1/` is the superseded build |
| SOUND-REGISTRY.md build commands | `--full-out $E/sound-registry-v1`; « once content/v2/january exists » | `--full-out $E/sound-registry-v2`; January is in `sources.json` |
| SOUND-REGISTRY.md warnings | 0 | 7 (January needs rows with no target → `REQ-UNMATCHED-…`) |
| SOUND-REGISTRY.md dedup | 3,924 refs, 3,870 usages, 3,720 files, 25 shared | 4,788, 4,715, 4,499, 43 |
| SOUND-REGISTRY.md source kinds | Piper 3,663; unconfirmed 57 | 4,440; 59 (57 September + 2 November) |
| SOUND-REGISTRY.md sound-sensitive | 187 (77 syllables, 73 onomatopoeia, 18 letters…; 4 months) | 230 (97 / 90 / 21 / 10 / 5 / 6 / 1; by month 5 / 47 / 59 / 78 / 45) |
| SOUND-REGISTRY.md counts | 3,720 files, 217 listening-required, 50 flagged, 20 requests (13 blocking), 4-month table | 4,499, 270, 67, 27 (18 blocking), 5-month table |
| SOUND-REGISTRY.md evidence list | `v2-november-2026/media-root-v3` | `media-root-v5` (as in `sources.json`) + `v2-january-2027/media-root-v1` |
| DEMANDE-ENREGISTREMENTS.md | « Les 187 clips sensibles » | 230 (187 Sep–Dec + 43 new in January) |
| DEMANDE §1 REQ-PHON-S | 12 clips; lessons Dec only | 13 stand-ins; + GS 01-26 (gs0126-1) as linked by the registry |
| DEMANDE §3–4 lesson columns | November/December only | January usages added (tam-tam, bell, whistle, maracas, body percussion, goat, dog) |
| DEMANDE §5 | « Aucun élément noté de janvier ne dépend d’un son manquant »; status column « à enregistrer » | conflict stated (below); status column replaced by the registry request id |
| OPEN-GATES.md G5c | « none blocks a scored January item » | the registry's 6 blocking January items, kept blocked until decided |
| AUDIO-SOUND-CATEGORIES.md | « the 83 sensitive clips » (reads as global) | « the 83 December 2026 sensitive clips (all months: 230) » |

Already consistent: `docs/v2-phase06/README.md` (4,499 / 230 / 27 / 18) and OPEN-GATES G5b (4,499; 230 = 187 + 43).

## Inconsistent classifications (reported, not changed)

1. **January model-word needs become « phoneme » blocking requests.** The five January needs of kind `phoneme` that
   match no target (gs0108-3 rhyme model words, ps0115-1 « pain »/« main », ps0115-2 « chat »/« chapeau »/
   « chaussettes », gs0126-2 initial [t] words, ms0128-3 « poule »/« boule », « poussin »/« coussin ») become
   `REQ-UNMATCHED-…` with category `phoneme` and effect `blocks_item`. They are whole-word human recordings, closer to
   `minimal_pair`; the January sheets say the scored items stay on whole words or voice imitation. The DEMANDE and
   OPEN-GATES text said no January scored item was blocked. **Rule applied: the affected scored items stay blocked**
   until the owner and the educational review decide.
2. **gs0126-1 is linked to REQ-PHON-S** (isolated [s:]) although its need asks for whole words with initial [m] and
   [s] (« maman », « moto », « soleil », « salade »…); REQ-PHON-M is not linked. One need, one partial target.
3. **Request effect is per request, not per usage.** REQ-INST-TAMTAM / CLOCHE / SIFFLET are `blocks_item` because of
   GS 12-14 (grave/aigu), but their January usages are « after the voice imitation; the scored item stays on the
   voice imitation ». The DEMANDE table now says this per lesson.
4. **Stand-in detection adds usages that no needs row names**: PS 01-08 ps0108-3 appears under TAMTAM, CLOCHE and
   SIFFLET from the text rule only.
5. **Sound-sensitive detection misses quoted syllables**: MED2-JAN-V-MS-0107-1-INTRO (« Pous, sin », « loup ») and
   MED2-OCT-V-GS-1022-1-PROMPT (« pa », « nier ») are `instruction`, not `syllable` (seen in the voice comparison).
6. **Phoneme stand-ins are letter names.** espeak-ng phonemizes « sss » as `ɛsɛsɛs` and « ch » as `seaʃ`: the 16
   flagged clips say « S S S » / « C H », not [s:] / [ʃ:]. The flag and the blocking are right; the wording « la
   synthèse dit « sss » » understated the problem (DEMANDE now says so).

## Incomplete provenance (reported, not changed)

1. **Contradictory provenance note in the full registry.** All 4,431 entries that do have a synthesis record also
   carry `note: "not found in the checked synthesis receipts: exact source unconfirmed"`. Cause: the fallback in
   `scripts/v2/sound-registry/build.ts` line 299 (`prov?.note ?? "not found…"`) applies when the record has no note.
   Builder fix needed (code change, outside this documentation pass), then rebuild and `--check`.
2. **Two November clips listed as unconfirmed have a record.** `MED2-NOV-V-GS-1113-1-INTRO@2` (`42635a25…`) and
   `-POS@2` (`e173b343…`) are in `evidence:v2-november-2026/audio-ws/november-audio-phaseF.json`, which `sources.json`
   does not list (phase C is not listed either). Adding it would turn them into `piper-tts`.
3. **Stale location string.** `fullRegistry.location` is hard-coded `evidence:sound-registry-v1/` in
   `scripts/v2/sound-registry.ts:166`; the digest matches the file in `sound-registry-v2/`.
4. **Noise settings are not per clip.** 2,715 entries take noise 0.44 / 0.32 from the tool (`settingsFromTool`),
   because the month records store only `lengthScale`. Acceptable while every tool is identical; a future synthesis
   should record all synthesis parameters per clip (the audio standard asks for « model/config digest, runtime/
   synthesis version, pronunciation override »).
5. **Nine December r3 clips** have no archived per-clip record (already stated in SOUND-REGISTRY.md).
6. **57 September « unconfirmed » files** (46 legacy MP3 + 11 WAV): origin still open (rights-and-capacity.md).

## No-cost real-sound sources: candidates for owner approval (research only)

Nothing was downloaded, purchased or approved. Pages read on 2026-12-07 (DEMANDE table) and re-checked 2026-12-08
where marked. Not legal advice. Every external file needs its own archived licence page, uploader, date and sha256
(DEMANDE « Preuves à archiver »), and gate G5c.

| Source | Licence (as read) | Fit for animals / instruments / environment | Status |
| --- | --- | --- | --- |
| Freesound, filtered to CC0 (`f=license:"Creative Commons 0"`) | per file; FAQ re-read 2026-12-08: under CC0 « you can do pretty much what you want with the sound », may be used commercially, no attribution, cannot claim authorship | animals (goat, dog, chick, cat, birds), bell, maracas, whistle, claps, courtyard ambience | **first candidate**; check each file page; avoid files with voices or music; exclude CC BY-NC and Sampling+ |
| Sonniss GameAudioGDC bundles | licence v2.0 effective 2026-08-27 (re-read 2026-12-08): commercial use in finished products, no attribution; no redistribution as sound effects; no AI training | instruments, objects, some animals and ambiences | **candidate**; archive the licence version of the download day |
| Kenney audio packs | CC0 (« public domain licensed (CC0) ») | objects, UI sounds; few or no animals | complement |
| US National Park Service sound gallery | public domain (credit requested), third-party credits per file | natural ambiences, some animals | possible; check each file's credit line |
| Pixabay sound effects | Pixabay licence (not CC0): commercial use in a new work; no standalone redistribution | broad | second choice (weaker uploader provenance) |
| Mixkit sound effects | « Sound Effects Free License »; terms page not readable by the tool on 2026-12-08 | broad | **unverified**: read in a browser before considering |
| Wikimedia Commons / Lingua Libre | CC BY-SA (checked files) | IPA phonemes (not a French voice), French words (identifiable volunteers) | only if the owner accepts attribution + share-alike (question 4); not recommended for phonemes |
| BBC Sound Effects (RemArc), xeno-canto NC files, Zapsplat (licence page 403) | non-commercial or paid / unverified | — | excluded or unverified |

**Recommendation (unchanged).** Record the phonemes ([s:], [ʃ:], [m:], /p/) and the word pairs / model words with a
**consenting adult French speaker** (written release: use in Teka, unlimited duration, editing allowed, no model
training), following the common specification in DEMANDE. Prefer local recordings of real instruments and animals
(common in the DRC); otherwise Freesound CC0 first, Sonniss for instruments, Kenney as complement.

**Blocked activities stay blocked.** Every scored item tied to a `blocks_item` request (phonemes GS 10-12, 10-30,
12-03, 12-15, 12-30; word pairs MS 11-11, GS 11-04, 11-13, 11-27; grave/aigu GS 12-14; the six January items above)
remains unpublishable for that part until the sound exists and passes listening, or the owner rewrites the item. No
voice choice from the Phase 07-A comparison changes this.
