# G4 rights evidence: media components (Phase 06), 2026-12-07

Prepared by Claude Code (agent). **This is evidence gathering, not legal advice. It closes no gate.** G4 stays OPEN
until the owner decides, with counsel where wanted. It extends `docs/v2-december/RIGHTS-ASSESSMENT.md` and
`docs/v2-phase05c/evidence/media-rights-verification.md`. Upstream pages were all accessed **2026-12-07**. Quotes are
short extracts. Owner questions: `OWNER-RIGHTS-QUESTIONNAIRE.md` (French).

Scope: what Teka V2 serves is rendered WAV/MP3 audio and WebP pictures, with no engine, model, dataset or font file.
The audience is the pilot (at most five invited DRC households), later possibly paying subscribers.

## 1. Piper TTS engine (software)

**What runs.** The archived offline package set is
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-december-2026/audio-synthesis/py/`. It is used by
`synth-december.py` in `python:3.12-slim` with `--network none`.

| Package | Version | Declared licence (dist-info) |
| --- | --- | --- |
| `piper-tts` | 1.5.0 | `License: GPL-3.0-or-later`, `Home-page: http://github.com/OHF-voice/piper1-gpl`, author "The Home Assistant Authors"; `COPYING` = GNU GPL v3 (29 June 2007) present locally |
| bundled `espeakbridge.so` + `espeak-ng-data` (phonemizer, inside the `piper` package) | (in wheel) | covered by the wheel's GPL-3.0-or-later; espeak-ng upstream is GPL-3.0 |
| onnxruntime | 1.32.0 | MIT |
| numpy | 2.5.5 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 |
| lameenc (MP3 encoder) | 1.8.1 | LGPL-3.0 |
| flatbuffers 25.12.19 / protobuf 7.36.2 / packaging 26.4 / pathvalidate 3.3.1 | | Apache-2.0 / BSD-3 / Apache-2.0 OR BSD-2 / MIT |

**MIT and GPL.** The software used is the **GPL-3.0-or-later** successor, not the MIT original.
- `rhasspy/piper` is MIT. GitHub says it was "archived by the owner on Oct 6, 2025" and that "Development has moved:
  https://github.com/OHF-Voice/piper1-gpl". Source: https://github.com/rhasspy/piper
- Piper's own licensing page says: "The Piper engine is GPL-3.0-or-later." The page is silent on output audio.
  Source: https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md

**Output and software.** The GNU GPL FAQ says: "The output of a program is not, in general, covered by the copyright on
the code of the program." It also says "copyright law does not give you any say in the use of the output". The
exception is when a program copies its own text or artwork into its output, which does not apply to synthesized
speech. Source: https://www.gnu.org/licenses/gpl-faq.html (entries "Is there some way that I can GPL the output…" and
"In what cases is the output of a GPL program covered by the GPL too?").

**Obligations.** GPL obligations attach when the engine is conveyed. Teka never conveys it, because the audio is
rendered offline and only WAV/MP3 is served. The same holds for LGPL lameenc. If the engine were ever shipped (for
example TTS on a device or in a downloadable app), it would need its own compliance review. The engine needs no
attribution in the product.

**Uncertain.** Nothing material for the engine. The voice model (§2) is the real question.

## 2. Voice model `fr_FR-siwis-medium` (hifi92 fine-tune) and its training data

**What is used.** The local files are pinned in `docs/v2-december/tools/synth-december.py`:
- `voice.onnx` sha256 `b1d946fd68d0347155fa59bce0a018924abbef3c1561181db45ca463d83963ef`
- `voice.onnx.json` sha256 `df814aa3dfedd00510a07144442cc0a220ff21e43d03c3b078444fc0be68fc37`. I re-hashed the archived
  copy today and it matches.

The voice id is `piper.fr_FR-siwis-medium.hifi92-ft.cf910fb`, from Hugging Face `rhasspy/piper-voices` commit
`cf910fb59f1d79ab3b625a63993a108751c6c25d`. The archived config declares `"dataset": "siwis"`, `"piper_version":
"1.5.0"`, 22 050 Hz, one speaker. It contains no licence field. The September, October and December clips all use this
voice. Phase 05-B also recorded the 44 legacy pilot clips under this voice (`docs/v2-phase05b/evidence/legacy-audio-provenance.json`).

**Upstream model card.** https://huggingface.co/rhasspy/piper-voices/blob/main/fr/fr_FR/siwis/medium/MODEL_CARD
- Dataset URL: https://datashare.is.ed.ac.uk/handle/10283/2353. Licence: "CC-BY 4.0".
- Training: "Finetuned from the U.S. English hifi_tts_92 base model". That base is Hi-Fi TTS reader 92.
- The repository metadata licence tag is `mit` (https://huggingface.co/rhasspy/piper-voices). The README says nothing
  further about voice licensing.

**Maintainer guidance.** https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md
- "This is not legal advice, and nobody involved in Piper is a lawyer."
- "The Piper project grants no license over voice models." and "A voice's rights come from its training data and from
  the person who trained it."
- "Whether a trained model is a derivative work of its recordings is unsettled." The page adds that Piper "takes no
  position on it".
- `fr_FR-siwis-medium` sits in the hifi_tts_92 table with licence "CC BY 4.0". The base was trained "from scratch on
  reader 92 (Cori Samuel)". "Every voice in this group therefore carries an attribution requirement for Hi-Fi TTS".
- The page has no section on generated audio.

**Training datasets.**
- *SIWIS French Speech Synthesis Database*, by Junichi Yamagishi, Pierre-Edouard Honnet, Philip Garner and Alexandros
  Lazaridis. University of Edinburgh, CSTR, available 2017-02-06, DOI https://doi.org/10.7488/ds/1705. Catalogue:
  https://datashare.ed.ac.uk/items/1de74991-eede-4b48-8fbe-6c2abaed88d8. The recordings were "uttered by a professional
  French voice talent", who is not named. The deposited end-user licence is
  https://datashare.ed.ac.uk/bitstreams/d7204860-2dc9-48e6-bb9a-604a3a49d9ce/download, which is **CC BY 4.0**. Its
  §3(a)(1) asks you to keep the creator's identification, notices and licence link and to indicate changes. The
  catalogue page itself says nothing on commercial use. The dataset is not from Idiap: the catalogue names Edinburgh
  CSTR as publisher. Idiap authors appear in the author list.
- *Hi-Fi Multi-Speaker English TTS Dataset (Hi-Fi TTS)*, OpenSLR 109 (https://www.openslr.org/109/), licence CC BY 4.0.
  Requested citation: Bakhturina, E., Lavrukhin, V., Ginsburg, B., & Zhang, Y. (2021), arXiv:2104.01497.
- CC BY 4.0 permits commercial use subject to attribution. §2(b)(1) says that publicity, privacy and similar
  personality rights are **not licensed**. Source: https://creativecommons.org/licenses/by/4.0/legalcode.en

**What this permits, as far as the sources go.** Commercial use of the *datasets* is allowed under CC BY 4.0 with
attribution. No source states a licence over the *checkpoint* or its *output* beyond the MIT repository tag. The
maintainer disclaims any licence over models and calls the derivative-work question unsettled.

**Obligations (prudent reading).** Teka needs a credits notice naming both datasets. A draft already exists in
`docs/v2-phase05/rights-and-capacity.md` §2: title, authors, DOI/URL, CC BY 4.0, "modified: synthesized", and no
endorsement by the performers. It is not yet published anywhere.

**Uncertain (cannot be settled from public sources).**
- Whether the MIT tag on the repository is a grant from the person who trained this checkpoint, and whether it covers
  commercial use of the output.
- Whether output of a model trained on CC BY recordings carries the CC BY conditions at all. Piper calls this
  unsettled. Attributing anyway costs nothing.
- Voice and likeness or personality rights of the SIWIS speaker (unnamed) and of Hi-Fi TTS reader 92, in the DRC and
  in any later territory. CC BY 4.0 expressly does not license these.

## 3. Geist font (letter and numeral cards)

**What is used.** `node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf`, shipped in `next` 16.4.5,
125 956 bytes, sha256 `bde046ddd9f20be35b0bd56cc79eb752b967fb6661a3fe76cb067bb09f871d76`. It is used by
`docs/v2-december/tools/make-local-art.py` and `docs/v2-october/tools/make-local-art.py` through Pillow
`ImageFont.truetype`. The rendered cards ship and the font does not.

**Licence found locally.** The font file's own name table, decoded today, contains:
- Copyright: "Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font.git)"
- Version "1.800". Designers "Basement.studio, Vercel, Andrés Briganti, Guido Ferreyra, Mateo Zaragoza".
- Licence description: "This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is
  available with a FAQ at: https://openfontlicense.org"

The sibling `LICENSE` in that folder is MPL-2.0 and covers the `@vercel/og` code, not the font. **The full OFL 1.1 text
is not present locally.** The font only points to it.

**Upstream.** https://github.com/vercel/geist-font/blob/main/LICENSE.txt says "licensed under the SIL Open Font
License, Version 1.1". It gives the copyright as "(c) 2023 Vercel, in collaboration with basement.studio" and lists no
Reserved Font Name. The OFL preamble says the licence "does not apply to any document created using the fonts or their
derivatives". Condition 5 says the same of "any document created using the Font Software".

**What this permits.** Rendered images (PNG/WebP letter cards) are documents created with the font. They are not bound
by the OFL and need no attribution. Attribution is optional.

**Obligations.** None for the images. The OFL text only has to travel with the font if the font file itself is
redistributed, and Teka does not do that. For the record, the agent can save a copy of the OFL 1.1 text and the
upstream `LICENSE.txt` next to the card evidence. That step is housekeeping and is not a rights condition.

**Uncertain.** Nothing material.

## 4. AI illustrations: OpenAI image generation via the ChatGPT subscription (Codex CLI)

**What is used.** The September library (Phase 02/04/05-B), October (18 pictures) and December (28 pictures, batch
`DEC-ILLUS-01`, 2026-12-06) pictures were generated with OpenAI's built-in image generation through Codex CLI on the
owner's ChatGPT subscription, with no API key. `docs/v2-december/media/generated-art.json` stores per picture the
brief, the original file path and sha256 (for example `f4b7cbb6…a51a9` for `MED2-DEC-ART-BALL-IN-BASKET`, 1254×1254),
`verifiedAgainstOriginal: true` and the conversion ("Pillow 11.3.0 ImageOps.fit square Lanczos, WebP q90"). Originals
are archived in `teka_edu-evidence` (`sources/codex-originals/`, see `DECEMBER-MEDIA-INVENTORY.md`).

**Observed today.** That original PNG contains a `caBX` chunk (21 881 bytes), which is the C2PA provenance manifest. The
served WebP derivatives are produced by Pillow and should be assumed not to carry it. The archived originals do carry it.

**Terms.** OpenAI Terms of Use, "Effective: January 1, 2026" (the previous version was effective December 11, 2024).
Source: https://openai.com/policies/terms-of-use/
- Ownership: "you (a) retain your ownership rights in Input and (b) own the Output. We hereby assign to you all our
  right, title, and interest, if any, in and to Output."
- Similarity: Output "may not be unique and other users may receive similar output". The assignment does not cover
  other users' output.
- Restrictions relevant here: users may not "Represent that Output was human-generated when it was not", and may not
  "Use Output to develop models that compete with OpenAI". These terms contain no ban on commercial or educational use.
- Scope: these terms cover "services for individuals". ChatGPT Enterprise/business services fall under separate
  Business Terms, and EEA/Switzerland/UK users fall under separate terms. **Which set applies depends on the owner's
  plan.**
- Service Terms (last updated November 13, 2026), https://openai.com/policies/service-terms/: §4 Codex says output "may
  be subject to third party licenses". The context is generated code. The page has no image-output section and says
  nothing on C2PA.

**What this permits.** As between OpenAI and the owner, the owner owns the pictures. The terms contain nothing that
bars a paid children's education product. Pictures must not be presented as hand-drawn.

**Uncertain.**
- Whether copyright subsists in purely AI-generated pictures under DRC (or other) law. "If any" in the assignment
  reflects this. The practical effect is weaker protection against copying, not a restriction on Teka.
- Third-party similarity, meaning that a picture closely resembles an existing protected work or character. This
  cannot be established by an agent. The briefs are generic objects and scenes with no brands or characters, and every
  picture is reviewed visually under G5d.
- Reference images. Some Phase 05-B pictures used earlier approved pictures as style or composition references
  (`docs/v2-phase05b/READINESS.md`). Only the owner knows whether any outside image was ever supplied to ChatGPT/Codex.
- Plan and account holder at generation time, which decides individual or Business terms.

**Evidence kept.** Briefs and prompts, original PNGs with sha256 (with C2PA), converted bytes with sha256, the
conversion recipe, generation dates and batch receipts.

## 5. Pillow (rendering and conversion)

Pillow 11.3.0, metadata `License-Expression: MIT-CMU`, LICENSE file present
(`~/Library/Python/3.9/lib/python/site-packages/pillow-11.3.0.dist-info/`). The licence governs the library. Images
produced with it are the user's output and carry no Pillow condition. The same reasoning applies as for the GPL FAQ
above, and a fortiori, because MIT-CMU is permissive. The locally drawn cards (geometric shapes, cube towers, strips) are
project-authored, deterministic and use no third-party input except the Geist glyphs (§3). Composites inherit the
status of the library pictures they reuse, by recorded hash.

## 6. External third-party illustration or sound libraries

I searched for stock or library names in `docs/`, `src/` and `public/`: freepik, pixabay, openmoji, twemoji, noto,
unsplash, freesound, flaticon, undraw, openclipart, wikimedia, kenney, shutterstock and zapsplat. **No hit refers to an
asset source.** The only match was "undrawn" in `UI-D1-D5.md` (a CSS note). Inventories checked:
`docs/v2-december/media/{illustration-library.tsv (298 rows), generated-art.json, local-art.json, audio-inventory.tsv}`,
`docs/v2-october/media/{illustration-new.tsv, illustration-reuse.tsv, audio-inventory.tsv, needs-sound-asset.tsv}`,
`docs/design/ILLUSTRATION_GUIDELINES.md`, which says "No stock imagery", and the Phase 05/05-B/05-C provenance notes.
- Pictures come from two sources: Codex/ChatGPT generation (§4) and local Pillow rendering (§5). The exception is the
  **Oka mascot and the restored Phase 01 interface art**, whose author chain is not documented in the repository.
- Audio is all Piper with the single pinned voice (§2). No recorded or library sound effects ship. The real sounds and
  phonemes still needed (G5c, `needs-sound-asset.tsv`) have no source yet, and nothing was bought or downloaded.
- The app ships no web fonts. `src/` has no `.ttf/.woff`, and the CSS uses font variables. The only image files in
  `src/` are `src/app/icon.svg` and `src/components/v2/pilot/ui-check.svg`, which are project interface files.
- The Lessac-derived voice, which allows non-commercial use only, is recorded as **local evaluation only**. The
  Phase 05 digest join found no Lessac clip among the V2 pins.

**Conclusion.** No external third-party asset library was found in use. Oka and Phase 01 art are the open item.

## Summary table

| Item | Established (from sources above) | Needs the owner | Needs counsel (if the owner wants certainty) |
| --- | --- | --- | --- |
| Piper engine 1.5.0 | GPL-3.0-or-later; output not covered (GPL FAQ); never conveyed; no attribution needed | Confirm the engine will never ship in an app or on a device | Only if the engine is ever distributed |
| Other Python packages | Permissive or LGPL; only output ships | none | none |
| Voice checkpoint `cf910fb` | Hashes pinned; repo tag MIT; maintainer grants no model licence; derivative status unsettled | Choose the voice path (synthetic / recorded adult / both); optionally ask the maintainer in writing | Whether MIT tag plus CC BY data suffices for paid use of output |
| SIWIS + Hi-Fi TTS data | CC BY 4.0; commercial use allowed with attribution; personality rights excluded (§2(b)(1)) | Approve a visible credits page | Performer voice/likeness rights in DRC and target territories |
| Geist font | OFL 1.1 (embedded statement + upstream); images not covered by OFL; no attribution needed | none | none |
| OpenAI pictures | ToU 2026-01-01: output assigned to user; similarity disclaimer; no human-made claim allowed; originals + hashes + C2PA kept | Plan/account holder at generation; any outside reference image ever supplied; accept an "illustrations created with AI" credit | Copyright in AI output under DRC law; any similarity dispute |
| Pillow / local cards | Output unencumbered; project-authored | none | none |
| Oka + Phase 01 art | Not documented | Who created it and on what terms | Only if an outside creator was involved without written terms |
| External libraries | None found | Confirm none were added outside the repository | none |
| Territory and commercial model | n/a | Territories (DRC only or more) and free or paid | Depends on the answers |

G4 remains **OPEN**. Nothing here is a clearance.

## Phase 06-C re-verification and question triage (2026-12-07)

This section was added by Claude Code (agent) on 2026-12-07 and keeps everything above. It is self-review, not
independent review. It is not legal advice and closes no gate: **G4 stays OPEN**. Every source below was fetched again
on **2026-12-07**. Quotes are short exact extracts, as returned by the fetch tool.

### Sources re-fetched

| # | URL | Relevant clause (short quote) | Bears on |
| --- | --- | --- | --- |
| S1 | https://github.com/rhasspy/piper | "This repository was archived by the owner on Oct 6, 2025."; "Development has moved: https://github.com/OHF-Voice/piper1-gpl"; MIT | engine lineage |
| S2 | https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md | "The Piper engine is GPL-3.0-or-later."; "The Piper project makes no license grant of its own over voice models."; silent on output audio | engine, voice |
| S3 | https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md | "This is not legal advice, and nobody involved in Piper is a lawyer."; "The Piper project grants no license over voice models."; "Whether a trained model is a derivative work of its recordings is unsettled."; "Every voice in this group therefore carries an attribution requirement for Hi-Fi TTS" (fr_FR-siwis-medium listed, CC BY 4.0) | voice, attribution |
| S4 | https://www.gnu.org/licenses/gpl-faq.html | "The output of a program is not, in general, covered by the copyright on the code of the program."; "copyright law does not give you any say in the use of the output" | engine output |
| S5 | https://huggingface.co/rhasspy/piper-voices/blob/main/fr/fr_FR/siwis/medium/MODEL_CARD | Dataset https://datashare.is.ed.ac.uk/handle/10283/2353, License "CC-BY 4.0"; fine-tuned from hifi_tts_92 (reader Cori Samuel) | voice |
| S6 | https://huggingface.co/rhasspy/piper-voices | "License: mit". There is no other voice licensing text. | voice |
| S7 | https://datashare.ed.ac.uk/handle/10283/2353 | SIWIS: Yamagishi, Honnet, Garner, Lazaridis; Edinburgh CSTR; available 2017-02-06; DOI 10.7488/ds/1705; "uttered by a professional French voice talent" | attribution, personality |
| S8 | https://datashare.ed.ac.uk/bitstreams/d7204860-2dc9-48e6-bb9a-604a3a49d9ce/download | End-user licence = "Creative Commons Attribution 4.0 International Public License" | voice data |
| S9 | https://www.openslr.org/109/ | "License: CC BY 4.0"; citation Bakhturina et al. 2021 (arXiv:2104.01497); "speech from 10 speakers"; audio based on LibriVox audiobooks | base data |
| S10 | https://creativecommons.org/licenses/by/4.0/legalcode.en | §2(b)(1) "Moral rights, such as the right of integrity, are not licensed" (publicity and privacy rights excluded too); §3(a)(1) "indicate if You modified the Licensed Material"; §3(a)(2) "in any reasonable manner based on the medium, means, and context" | attribution, personality |
| S11 | https://github.com/vercel/geist-font/blob/main/LICENSE.txt | "Copyright (c) 2023 Vercel, in collaboration with basement.studio"; "licensed under the SIL Open Font License, Version 1.1"; no Reserved Font Name | font |
| S12 | https://openfontlicense.org/open-font-license-official-text/ | Preamble: "The requirement for fonts to remain under this license does not apply to any document created using the fonts" | font output |
| S13 | https://openai.com/policies/terms-of-use/ | "Effective: January 1, 2026"; you "own the Output"; "all our right, title, and interest, if any, in and to Output"; "other users may receive similar output"; may not "Represent that Output was human-generated when it was not" | AI pictures |
| S14 | https://openai.com/policies/business-terms/ | Effective January 1, 2026. Customer "owns all Output. OpenAI hereby assigns to Customer all OpenAI's right, title, and interest, if any, in and to Output" (covers ChatGPT Enterprise/Business) | AI pictures (Q1) |
| S15 | https://openai.com/policies/eu-terms-of-use/ | "Updated: January 16, 2026"; "We hereby assign to you all our right, title, and interest, if any, in and to Output." | AI pictures (Q1) |
| S16 | https://openai.com/policies/usage-policies/ | "Effective: November 20, 2026". Minors: services must not be used to "endanger anyone under 18" and must not expose minors to "age-inappropriate content". No general AI-labelling requirement. No rule specific to commercial or educational image use. | AI pictures (Q4), children |

`openai.com/policies/service-terms/` was not re-fetched in 06-C. The Phase 06 reading above, which found no
image-output section, stands.

### New observations

- **The ownership result does not depend on the OpenAI plan.** The individual Terms of Use (S13), the Business Terms
  (S14) and the EU Terms (S15) all assign output to the user or customer. The assignment carries the same "if any"
  limitation in each.
- **No AI disclosure obligation was found.** The only constraint is the S13 prohibition on claiming human authorship.
  S16 adds child-safety rules on content, and the Teka pictures are benign scenes. The pictures still need the G5d
  visual review.
- **The voice maintainer's position is already in writing.** S2 and S3 say there is no licence over models and no
  position on derivative status. A private request to the maintainer would not add a licence.
- **Hi-Fi TTS has a LibriVox source (S9).** The Hi-Fi TTS audio is derived from LibriVox audiobooks. This agent did not
  verify the LibriVox terms. The point does not change the analysis, because S9 licenses the dataset as CC BY 4.0 and
  personality rights stay excluded under S10.
- **The Oka and Phase 01 interface art provenance is still undocumented.** A further search in
  `docs/design/ILLUSTRATION_GUIDELINES.md`, `docs/media/illustration-batches.json` and the Git log found no author.

### Triage of the 10 questions in `OWNER-RIGHTS-QUESTIONNAIRE.md`

| Q | Topic | Status | Reason |
| --- | --- | --- | --- |
| 1 | ChatGPT account type | **RÉSOLU PAR LES PREUVES** (immaterial) | The S13, S14 and S15 terms all assign the output, so the conclusion is the same whichever plan was used. The fact itself is still unrecorded and has an optional line in the French questionnaire. |
| 2 | External reference images | Owner needed (bloc A) | This is a fact that only the owner knows. Input rights are not assigned by OpenAI. |
| 3 | Oka and Phase 01 art | Owner needed (bloc B) | There is no provenance in the repository. |
| 4 | "Created with AI" mention | **RÉSOLU PAR LES PREUVES** (obligation). The optional line moves to bloc C. | No disclosure duty was found (S13, S16). The only duty is not to claim human authorship. Approving the line is part of bloc C. |
| 5 | Voice path | Owner needed (bloc D) | This is a business decision. The model licence and personality rights are unresolved (S3, S6, S10). |
| 6 | Credits page | Owner needed (bloc C) | The attribution text is drafted (S3, S7, S9, S10) but has not been deployed. Publishing it needs approval. |
| 7 | Write to the voice maintainer | **RÉSOLU PAR LES PREUVES** (no longer needed) | The maintainer's position is published in S2 and S3. A request would only repeat it. |
| 8 | Territories | Owner needed (bloc E) | This is a business decision. Personality rights and AI copyright vary by country. |
| 9 | Business model | Owner needed (bloc E) | This is a business decision. Licences permit commercial use, but exposure grows when the product is paid. |
| 10 | Counsel | Owner needed (bloc F) | This is the owner's risk decision. Counsel is prudent before any public or paid release. |

The owner's decisions are now in **`QUESTIONNAIRE-DROITS.md`** (French, blocs A to F, all boxes empty). No owner
answer, approval or decision is recorded or assumed here. The attribution text there is a draft and has not been
deployed. G4 remains **OPEN**.
