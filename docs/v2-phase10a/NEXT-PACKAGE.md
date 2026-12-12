# Phase 10-A CONTENT: proposed next package, rest of September 2026 (2026-12-12)

## 0. Revision r2: AUDIO policy 2.6.2 (TD-86), this section SUPERSEDES §1 and the gate figures below

**r5 (2026-12-12, policy 2.6.5, final time-boxed round): `R2/release/package-sept-rest-r5/release` is THE FINAL package. It has 25 lessons: GS 6, MS 10, PS 9.** Under 2.6.5 (owner rule « numbers always block »), 2026-09-15-GS leaves: GS-0915-A2-HELP « Dis les jours » is heard « dix les jours ».

How it was built:
- from a CLEAN detached checkout of `f72517774cd99f6e487b019c7466413770183f48`, with `git status` empty; the checkout was removed afterwards;
- with `R2/release/build-package-r5.sh` (the command is in `R2/release/command-r5.txt`, sha256 `58dd4509…`);
- with `--freeze-sums R2/freeze-p10a-5/FREEZE.SHA256SUMS`, `--min-audio-policy 2.6`, sources r4;
- with the 25 `--only` / `--new-key` of `R2/release-only-r5.txt` (the r4 list without 2026-09-15-GS).

| | Value (r5) |
| --- | --- |
| releaseManifestSha256 | `e21bf7fe5450ebce661f7b21a1c98d6158c6211471cbea8e53e0db6c7c495fc1` |
| packageSha256 | `ca449e1f61c51f1eb088c11d6138ea014a1642a0211131c99533dc6258ae22ac` |
| mediaManifestSha256 | `c9d61dd59a60950ff3cf55f71a2604fa558ca5cd75f423add6cac0c98afbb76f` |
| audioGateSha256 | `ea8c049f0027f31833ca7766b5fe4e80d8b4a85ef9e0fcc42084a0fd9c48a014` (policy `teka-audio-acceptance/2.6.5`, `minPolicy` 2.6; 46/66 eligible) |
| acceptanceStateSha256 | `6aa919f475fcd68df9df2a90460b981d101f36f3f2479a11293833c6c49ce81d` |
| freeze FREEZE.SHA256SUMS | `351c06e1556665e572d70a225c5ae4987a517b05e8d0b3f6eaf42b1b4b965314` (`R2/freeze-p10a-5`) |
| Editions / media | 25 (GS 6, MS 10, PS 9), all versionNo 1. Media: 530 entries (370 audio, 160 illustrations), 497 files, 75 426 550 bytes |

**Diff versus r4:**
- the 2026-09-15-GS edition is removed, together with its 20 media entries used by no other edition;
- nothing is added, and no common entry changes sha256;
- the chosen corrected files are identical (`R2/choice5` = choice2).

**Checks:**
- `verify --ledger ledger-after-pilot.json`: ok, 25 appended.
- Simulated ledger `R2/release/ledger-after-sept-rest-r5.SIMULATED.json`: `08ed4d87…`, 24 → 49.
- media_rebind **0**: computed on r5; 49 id@version are shared with the pilot media manifest, all with identical sha256.
- Append-only install into a fresh copy of the pilot store (`R2/release/store-rehearsal-r5`): `installed`, 498 files, and the pilot media manifest stays `758206a9…`.

r4, r3 and r2 below are superseded and kept as history.

**r4 (2026-12-12), superseded by r5:** `R2/release/package-sept-rest-r4/release`. The release cites the gate of the policy it ships (2.6.4).

How it was built:
- from a CLEAN detached checkout of `2e4cf7568f2a166d501c84a2c44efa413b3918cd`, with `git status` empty; the checkout was removed afterwards;
- with `R2/release/build-package-r4.sh` (the command is in `R2/release/command-r4.txt`, sha256 `fae3f608…`);
- with `--freeze-sums R2/freeze-p10a-4/FREEZE.SHA256SUMS`, `--min-audio-policy 2.6`, sources r4 and the same 26 `--only` / `--new-key`.

| | Value (r4) |
| --- | --- |
| releaseManifestSha256 | `ced9b6ecac7a3ce62db639a954f0f389235cf7935e1db396e13af493511fbd25` |
| packageSha256 | `c9fd064dd6cf38869d71261bfb34fc521a90907143d771c83e1f2da5999a48d5` (unchanged since r2) |
| mediaManifestSha256 | `b7613b8e1c2817d422591a4d75cb42e3fcb2cf8b71a9b6f28fc0f35ff2e82b8c` (unchanged since r2) |
| audioGateSha256 | `85da1355bdfe4d5532d9496870e3291ef7e7a9cc59701b20b7e746517f4b1cc2` (policy `teka-audio-acceptance/2.6.4`, `minPolicy` 2.6) |
| acceptanceStateSha256 | `285b1e7c7f02bc848daca14bf641f7bdb7855dc5022a0ca6f97482d6028bf24b` |
| freeze FREEZE.SHA256SUMS | `7660e9c6c5f34aea0626086732513c8726a6239f77a827813ce0c3c26c122ecc` (`R2/freeze-p10a-4`) |
| Editions / media | 26 (GS 7, MS 10, PS 9), all versionNo 1. Media: 550 entries (385 audio, 165 illustrations), 517 files, 79 226 390 bytes |

**Diff versus r3:**
- `package.json` and `manifest.json` are byte-identical.
- `release-manifest.json` differs in 6 fields: the builder/content commit (225aa4b7 → 2e4cf756), plus `audioPolicy`, `audioGateSha256`, `acceptanceStateSha256` and `freezeSumsSha256` (2.6.3 → 2.6.4).

**Checks:**
- `verify --ledger ledger-after-pilot.json`: ok, 26 appended.
- Simulated ledger `R2/release/ledger-after-sept-rest-r4.SIMULATED.json`: `e73d87bc…`, 24 → 50.
- media_rebind 0: the media manifest is byte-identical to r2, where 49 shared id@version have identical sha256.
- Append-only install into a fresh copy of the pilot store (`R2/release/store-rehearsal-r4`): `installed`, 518 files, and the pilot media manifest stays `758206a9…`.

r3 and r2 below are superseded and kept as history.

**2.6.4 re-run (2026-12-12): package r3 unchanged** (superseded by r4 above).
- The September gate was re-run under policy 2.6.4 (commit 4cbeeee7) as `R2/freeze-p10a-4`.
  - Its inputs are byte-identical to freeze-p10a-3.
  - The gate's `results`, `excluded`, `audioEligible` (47/66), `lessons` and `lessonSourceSha256` are identical.
  - The 4 files that change state are all in Oct–Dec (`AUDIO-2.6.md` §6.2).
- Re-choosing (`R2/choice4`) gives the same 12 files.
- Gate artefacts, for the record:
  - acceptanceState `285b1e7c…`;
  - audioGate `85da1355…` (policy 2.6.4);
  - FREEZE.SHA256SUMS `7660e9c6…`.
- Per the decision rule (rebuild only if eligibility or chosen files change), r3 stays the package, and its release manifest cites the 2.6.3 gate.

**2.6.3 rebuild (2026-12-12, coordinator decision): `R2/release/package-sept-rest-r3/release` is THE package.** It supersedes `package-sept-rest-r2` as the release candidate, so the release cites the 2.6.3 gate as its audit record. It followed the second fresh-context review (`AUDIO-2.6.md` §6.1).

How it was built:
- from a CLEAN detached checkout of `225aa4b73c7d9526fc3ecdbb7d6174136d8c02fe`, with `git status` empty; the checkout was removed afterwards;
- with `R2/release/build-package-r3.sh` (the command is in `R2/release/command-r3.txt`, sha256 `8f268ddd…`);
- with `--freeze-sums R2/freeze-p10a-3/FREEZE.SHA256SUMS`, `--min-audio-policy 2.6`, sources r4 and the same 26 `--only` / `--new-key`.

| | Value (r3) |
| --- | --- |
| packageSha256 (`package.json`) | `c9fd064dd6cf38869d71261bfb34fc521a90907143d771c83e1f2da5999a48d5` (identical to r2) |
| mediaManifestSha256 | `b7613b8e1c2817d422591a4d75cb42e3fcb2cf8b71a9b6f28fc0f35ff2e82b8c` (identical to r2) |
| releaseManifestSha256 | `79141ca02049ba7e1ab792227da821a50907ff0151a7b0e07040dc611188f588` |
| audioGateSha256 | `a3738100521e2ba10351b65fec96db430c4c816b16cafd711feb94c3e3975bb2` (policy `teka-audio-acceptance/2.6.3`, `minPolicy` 2.6) |
| acceptanceStateSha256 | `46be940900503e613a7775aa62d4e1c3cced550356ab673b9034261a7a113c64` |
| freeze FREEZE.SHA256SUMS | `02f10ca88117df148850ff9044a88227e1ad921285e80451abab6e7d24fed298` (`R2/freeze-p10a-3`) |
| pilotManifestSha256 | `19ac435920d10c621739d0f06e5962bb739473248618b7cde217c6b09c1ed5c5` (unchanged) |
| Editions / media | 26 (GS 7, MS 10, PS 9), all versionNo 1. Media: 550 entries (385 audio, 165 illustrations), 517 files, 79 226 390 bytes |

**Diff versus r2:**
- `package.json` and `manifest.json` are byte-identical (`diff -rq` over 520 files).
- Only `release-manifest.json` differs, in 6 fields: `inputs.builder.commit` and `inputs.contentCommit` (8f9c2f20 → 225aa4b7), plus `inputs.pilotRelease.{audioPolicy, audioGateSha256, acceptanceStateSha256, freezeSumsSha256}` (2.6.2 → 2.6.3).
- The packageSha256 does not cover the release manifest, so it is unchanged.

**Checks:**
- `verify --ledger ledger-after-pilot.json`: ok, 26 appended.
- Simulated ledger `R2/release/ledger-after-sept-rest-r3.SIMULATED.json`: `e73d87bc…`, 24 → 50, identical to r2.
- media_rebind 0: the media manifest is byte-identical to r2, where 49 shared id@version have identical sha256.
- Append-only install into a fresh copy of the pilot store (`R2/release/store-rehearsal-r3`): `installed`, 518 files, and the pilot media manifest stays `758206a9…`.

The r2 table below remains as history. Its gate, state, freeze and release-manifest values are the 2.6.2 ones.

Author: Claude Code (AUDIO workstream, `claude/v2-p10b-audio`). Self-review, plus one fresh-context review of the policy
change (`AUDIO-2.6.md` §6). Local only: nothing was published, signed, installed in production or activated, and no
owner key was used. Policy, the 47 divergences, corrections and the pilot re-check are in `AUDIO-2.6.md`.

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/content-r2/` (below `R2/`).

**The package** is `R2/release/package-sept-rest-r2/release`.
- It was built from a CLEAN detached checkout of `8f9c2f20f06a27f1eb1bee4277cd34e2f18cf3ed` (`git status` empty; node_modules as git-ignored per-package links). The checkout was removed after the checks.
- The command is in `R2/release/command.txt` (sha256 `dcf71864…`); the script is `R2/release/build-package.sh`.
- Arguments: `--freeze-sums R2/freeze-p10a-2/FREEZE.SHA256SUMS`, `--min-audio-policy 2.6`, `--sources docs/v2-phase10a/release/september-sources-r4.txt`, the same pilot media root, `--prior-store` and `--ledger` as §2, and 26 `--only` / `--new-key`.

| | Value |
| --- | --- |
| packageSha256 | `c9fd064dd6cf38869d71261bfb34fc521a90907143d771c83e1f2da5999a48d5` |
| mediaManifestSha256 | `b7613b8e1c2817d422591a4d75cb42e3fcb2cf8b71a9b6f28fc0f35ff2e82b8c` |
| releaseManifestSha256 | `a1ce9cd35f63414f9783d941474c89bdcc44fa2d448603aad7c5d362592eb85b` |
| audioGateSha256 | `97cbde0db06fedea76cb6bececabe20b30b692f47c8cf2904a379940de85df37` (policy `teka-audio-acceptance/2.6.2`, `minPolicy` 2.6) |
| acceptanceStateSha256 | `2132e6246e6bd4b9ef9c37c108f2759ae78c6b25b08ed25f5fc818cd794f48ea` |
| pilotManifestSha256 | `19ac435920d10c621739d0f06e5962bb739473248618b7cde217c6b09c1ed5c5` (same recipe as freeze-p10a-1, which reproduces `b329fe67…` apart from the worktree path) |
| freeze FREEZE.SHA256SUMS | `e8c6d8556af147765af2b28c0e1c07fc5c59b70967a4195d096493e3a2b72767` (`R2/freeze-p10a-2`) |
| builderDirty | false; content = builder commit `8f9c2f20` |
| Editions | 26 new keys, all versionNo 1, no supersedes, 0 corrections, 0 unchanged |
| Lessons per grade | **GS 7, MS 10, PS 9** (before: GS 5, MS 11, PS 9) |
| Media | 550 entries (385 audio, 165 illustrations), 517 distinct files, 79 226 390 bytes |

**Additivity** (same simulated published state as §2):
- media_rebind = **0**: 49 id@version are shared with the pilot media manifest, all with identical sha256;
- the pilot media manifest stays `758206a9…`, byte-identical in the rehearsal store after the install;
- `cli.ts verify --ledger ledger-after-pilot.json`: ok, 26 appended;
- append-only install into a copy of the pilot store (`R2/release/store-rehearsal`): `installed`, 518 files;
- simulated ledger `R2/release/ledger-after-sept-rest-r2.SIMULATED.json` (sha256 `e73d87bc…`, 24 → 50). It was derived from packages, not read from production.

**Gate.** `R2/freeze-p10a-2/audio-gate.json` covers 66 September slots, of which 47 are audio-eligible.

The 3 published pilot lessons that the gate excludes under 2.6.2 are 2026-09-01-PS, 2026-09-10-GS and 2026-09-11-MS:
- this is report only (`AUDIO-2.6.md` §5);
- they are not in this package, and nothing published changed.

Included (26):

| Grade | Slots |
| --- | --- |
| GS | 09-14, 09-15, 09-16, 09-17, 09-21, 09-22, 09-23 |
| MS | 09-14, 09-15, 09-16, 09-17, 09-21, 09-22, 09-23, 09-24, 09-25, 09-30 |
| PS | 09-16, 09-17, 09-18, 09-21, 09-23, 09-24, 09-25, 09-28, 09-29 |

Changes from the r1 package (25):
- **+3 GS recovered automatically**: 09-15-GS, 09-21-GS, 09-23-GS;
- **−2 lost to TD-86**: 09-28-GS (« il » heard « elle »), 09-28-MS (« Compte » heard « contre »);
- 09-17-MS, 09-22-MS and 09-24-MS stayed in only through new versions (`AUDIO-2.6.md` §7).

### 0.1 Missing September combinations after 2026-09-11 (14 since r5), with the minimal decision

| Lesson | Blocking file(s) and reason | Automatic? | Minimal human decision if not |
| --- | --- | --- | --- |
| 2026-09-14-PS | PS-0914-A2-HELP@4: « encore » heard « corps »; r6 ×3 → pronunciation (phones) | more automatic attempts possible | none yet |
| 2026-09-15-GS (since r5, policy 2.6.5) | GS-0915-A2-HELP@1: « Dis les jours » heard « dix les jours ». A cardinal heard where the script has none blocks (owner rule « numbers always block »); « dis » before a consonant is [di], so the same text would likely be heard « dix » again | no | educator: reword the instruction (e.g. « Nomme les jours… »), or the owner rules on this homophone |
| 2026-09-15-PS | PS-0915-A1-INTRO@1: refused by the owner earlier; liaisons « En‿haut », « haut‿il »; r2 ×3 failed | no | educator: reword the « En haut… » sentences (h aspiré) |
| 2026-09-18-GS | GS-0918-A3-POS@3: « toutes conviennent » heard « tout convienne » (new under 2.6.2); HELP and PROMPT already corrected | **yes, not yet attempted** | none yet |
| 2026-09-18-MS | MS-0918-3-HELP@3: number « L'un » [ɑ̃] (r2 ×3 failed); MS-0918-3-POS@1: « à ranger » heard « la rangée » | no | educator: reword « L'un… l'autre » (e.g. « Un enfant range… ») |
| 2026-09-22-PS | PS-0922-A2-POS@1: « Un, deux, trois » number vowels (r4 ×3 failed) | no | owner counting-voice decision for this file, or educator rewording |
| 2026-09-24-GS | GS-0924-A3-HELP@3: target « recoud » / « Coud-on » heard « recoup » / « coudons » (also `request_wrong`); « coud‿on » is a known liaison false-block class | no | educator: « Est-ce qu'on coud une fleur ou un habit ? » |
| 2026-09-25-GS | GS-0925-A1-INTRO@1: « Oka a un » → « aucun », glide on « ami »; 6 attempts failed | no | educator: « Oka tient un crayon » |
| 2026-09-28-GS | GS-0928-A2-POS@2: quoted target « il » heard « elle »; 6 attempts failed | no | educator: give « il » in a sentence, or an authentic human recording |
| 2026-09-28-MS | MS-0928-3-HELP@1: « Compte » heard « contre » / « quant à » (number word); 6 attempts failed | no | educator: « Compte les tortues une par une » |
| 2026-09-29-GS | GS-0929-A1-RETRY@1: « Reprends‿une » /t/, « demande-toi à »; 6 attempts failed | no | educator: « Reprends une image. À quoi sert-elle ? » |
| 2026-09-29-MS | MS-0929-1-HELP@1: « qui c'est‿et » /t/; 6 attempts failed | no | educator: « dis qui est là » |
| 2026-09-30-GS | 4 files: « fanions » heard « faillons »; « moins » [a]; « sept » heard « c'est »; neuf/huit finals | no | educator: rework the number sentences of the lesson |
| 2026-09-30-PS | PS-0930-A3-INTRO@1: « une seule » number vowel and liaisons; 6 attempts failed (A2-RETRY corrected) | no | educator: reword |

The pilot-window exclusions 2026-09-02-MS, 09-09-GS and 09-09-PS stand as in §5 item 3.

### 0.2 Pedagogical decisions (for the educator; NOT approved by any agent)

The two corrected 07-D.1 editions in the package change French text. Exact diffs: `R2/analysis/edition-diff-2026-09-14-MS.json`
and `R2/analysis/edition-diff-2026-09-16-GS.json`, current release document → `docs/v2-phase10a/september-edition-r2/…`.

**2026-09-14-MS « Les amis de la même famille »** (07-D.1 reason A5: a demonstration leaked into a scored answer).

1. Activity ms0914-1, introduction:
   - Before: « Voici la famille de la cuisine et la famille des habits. Exemple : la marmite sert à préparer le repas. Elle va avec la cuisine. »
   - After: « … Exemple : la louche sert à servir le repas. Elle va avec la cuisine. »
   - Picture: MED2-P04-ART-B2-MS-POT@1 → MED2-P05B-ART-MS-LADLE@1 (« Une louche. »).
   - Note: the marmite is a scored item of activity 3, so the example now uses an object that is not scored.
2. Activity ms0914-2, introduction:
   - Before: « Un autre exemple : on met la robe sur soi. La robe est un habit. Maintenant, quatre objets attendent leur famille. »
   - After: « Un autre exemple : on met les chaussettes aux pieds. Les chaussettes sont des habits. Maintenant, quatre objets attendent leur famille. »
   - Picture: MED2-P04-ART-B2-MS-DRESS@1 → MED2-P04-ART-B5-GS-SOCKS@1 (« Des chaussettes. »).
   - Note: the robe is a scored item of activity 3; the example sentence moves from the singular to the plural.
3. The pot and dress pictures stay as activity-3 items only. The narration versions follow the new text (intro @3 and @7; the TD-86 chaussettes file is @7).

**2026-09-16-GS « Avant ou après le repas ? »** (07-D.1 reason B2: the order of mention matched the answer order).

1. Activity gs-b3-0916-1, prompt:
   - Before: « L'enfant se lave les mains avant de manger. Touche la bonne suite d'images. »
   - After: « Avant de manger, l'enfant se lave les mains. Touche la bonne suite d'images. »
2. Activity gs-b3-0916-1, help:
   - Before: « … Qu'est-ce que l'enfant fait en premier dans la phrase ? »
   - After: « … Qu'est-ce que l'enfant fait avant de manger ? »
3. Activity gs-b3-0916-2, prompt:
   - Before: « Après le repas, l'enfant range son bol. Touche la bonne suite. »
   - After: « L'enfant range son bol après le repas. Touche la bonne suite. »

Note: following the 07-D.1 B2 order-of-mention check, the order in which the sentence names the two events no longer gives the answer order; the child has to use « avant » / « après ». No picture changed.

If the educator rejects either edition, rebuild without that slot (`--only`); this gives 25 or 24 lessons.

The 12 audio-only corrections (`september-edition-r4`) change no French text.

### 0.3 Not verified (r2)

- No audio was heard by anyone.
- 2.6.2 was reviewed (fresh context) and fixed in 2.6.3. 2.6.3 and 2.6.4 were re-checked independently: 2.6.4 fixed the older findings of the first re-check, and 2.6.5 the gaps found by the second. The 2.6.5 fixes are not independently reviewed; remaining findings go to the debt register (TD-96).
- The production ledger and store were not read.
- The gated browser rehearsal (`rehearse-additive.sh`) was not rerun on this package.
- Months after September are not corrected; 2.6 removes many lessons there (`AUDIO-2.6.md` §3).

---

## r1 (CONTENT workstream, policy 2.5): superseded where §0 differs

Author: Claude Code (CONTENT workstream). This is a self-review and not an independent review.

This is a **proposal built locally**:
- nothing was published, installed in production, signed or activated;
- no owner key was used;
- V2 production stays as the owner left it: a private pilot for the owner's household.

Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/content/` (below: `EV/`).

## 1. The package

The package is `EV/release/package-sept-rest/release`. The exact command is in `EV/release/command.txt` (sha256 `54fb7be7…`); the build output is in `EV/release/package-sept-rest/build.out`.

The builder is `cli.ts build-pilot`. Content and builder commit `81e372f0a00997ed394173f09ddd295734b10fde` (clean, `builderDirty: false`). Arguments:
- `--freeze-sums EV/freeze-p10a-1/FREEZE.SHA256SUMS`;
- `--audio-gate` and `--audio-state` of that freeze;
- `--pilot-manifest` of that freeze;
- `--sources docs/v2-phase10a/release/september-sources.txt`;
- the pilot media root `phase07d1/content/media-root-candidates`;
- `--prior-store` and `--ledger` (§2);
- `--new-key` for the 25 lesson keys;
- `--only` for the 25 eligible slots.

| | Value |
| --- | --- |
| packageSha256 | `26ad132b8457ecccbf6c6c0fe8733dadad273b5b076e90fd6864e50b7a7ed56b` |
| mediaManifestSha256 | `7eddf1cbb7bb2cd3787885d8da8db63ad0e92dc60a7b8f84781b9605136b6a48` |
| releaseManifestSha256 | `2dcf8a81f57a9d7479ee130fc79e434006fc4d1806f4cae76c7f0980561438f5` |
| audioGateSha256 | `199869f6cda177f5f22b38970720925ef311cb1ceec4b8f3eb6bdca8bf53bc17` (EV/freeze-p10a-1/audio-gate.json) |
| acceptanceStateSha256 | `284688d9a9c479f0b73074ba21b7d271f87e61a2056b037d190e3fdbfbf51ef9` |
| pilotManifestSha256 | `b329fe67ff6f9bc703632f2eafce4bb905547161499155b6e3fd346a2811553f` |
| freeze FREEZE.SHA256SUMS | `dcfb2abca611e7e72273d85c529341aa261c960668d09511f2c6998d8553e347` |
| Editions | 25 new keys, all versionNo 1, no supersedes, 0 corrections, 0 unchanged |
| Lessons per grade | GS 5, MS 11, PS 9 |
| Media | 531 entries (370 audio, 161 illustrations), 498 distinct files, 75 377 986 bytes (about 72 MiB; 84 MB on disk) |
| Excluded by the gate | 17 of 42 not-yet-published September slots: 14 in 2026-09-14..30, plus the 3 pilot days 09-02-MS, 09-09-GS, 09-09-PS (`CONTENT-ELIGIBILITY.md` §4) |

Included lessons:

| Grade | Slots |
| --- | --- |
| GS | 09-14, 09-16, 09-17, 09-22, 09-28 |
| MS | 09-14, 09-15, 09-16, 09-17, 09-21, 09-22, 09-23, 09-24, 09-25, 09-28, 09-30 |
| PS | 09-16, 09-17, 09-18, 09-21, 09-23, 09-24, 09-25, 09-28, 09-29 |

Excluded in 2026-09-14..30, with the blocking reason:

| Lesson | Blocking reason |
| --- | --- |
| 09-14-PS | pronunciation |
| 09-15-GS | sensitive-word pronunciation |
| 09-15-PS | recording refused by the owner earlier |
| 09-18-GS | sensitive-word pronunciation |
| 09-18-MS | number |
| 09-21-GS | pronunciation |
| 09-22-PS | number |
| 09-23-GS | pronunciation |
| 09-24-GS | glide |
| 09-25-GS | glide |
| 09-29-GS | pronunciation |
| 09-29-MS | pronunciation |
| 09-30-GS | number |
| 09-30-PS | number |

Every blocking file had exhausted its bounded regeneration.

Source documents: `docs/v2-phase10a/release/september-sources.txt`, committed in 81e372f0, one line per September slot. For the 25 lessons:
- 23 lessons use `docs/v2-phase10a/september-edition-r1|r2/`. These are the intended documents with only the audio refs moved to the corrected shipping versions; 2 of them are r2 (09-14-MS, 09-16-GS).
- 2 lessons use `content/v2/september/` unchanged (09-23-PS, 09-25-MS).
- The 24 published pilot documents are unchanged byte for byte.

## 2. Additivity to the published pilot

The published state was simulated locally:
- `cli.ts verify` of the published pilot package: ok, `e164344b…`, media `758206a9…`, 24 editions;
- `cli.ts install` of that package into a local store, `EV/release/store-local`;
- `cli.ts ledger --package <pilot>`, which wrote `EV/release/ledger-after-pilot.json` (sha256 `042c2618…`, 24 pins).

That ledger is **derived from the package**. It was not read from production. Before any real build, the operator must use the production ledger, which must equal it.

| Check | Result |
| --- | --- |
| Builder history rules: prior store, ledger, `--new-key` | accepted. 0 editions unchanged or superseded, so no published lesson is touched |
| media_rebind: any id@version shared with the pilot manifest that points to different bytes | **0**. 50 ids are shared, all with identical sha256 |
| `cli.ts verify --ledger ledger-after-pilot.json` | ok, 25 appended |
| MH-2 append-only install | the package was installed into a copy of the pilot store (`EV/release/store-rehearsal`): `installed`, 499 files. The pilot package reinstalled into the same store gives `unchanged`, so there was no `store_entry_conflict` |
| Ledger after the package | `EV/release/ledger-after-sept-rest.SIMULATED.json` (sha256 `396c105a…`, 24 → 49). This is a simulation: it may become the real ledger only after a real, owner-executed publication |

## 3. Validation not run, and why

`docs/v2-phase09a1/release/rehearse-builder.sh` and `rehearse.sh` (local DB, operator CLI, Chromium/WebKit) were **not run**, for these reasons:
- they only rehearse a **first release**, on an empty database;
- they expect the freeze-11 file names (`audio-gate-pilot.json`, `inputs/source-overrides.txt`);
- they need the local Postgres cluster (not running) and a standalone app build;
- there is no additive rehearsal script.

What was therefore not verified:
- operator `publish --execute` on top of the 24 published editions;
- browser playback of the 25 lessons;
- the household plan showing the new days after the pilot days.

Recommendation: add an additive mode to `rehearse-builder.sh` (install the pilot store, publish it, then publish this package) before the owner's real operation.

## 4. Remaining human gates, per lesson

All columns:
- **Audio** has no human gate. Files are AUTO_ACCEPTED, or OWNER_POLICY_ACCEPTED under the owner's general approval of 2026-12-11, policy 2.5. HUMAN_ACCEPTED marks older genuine human accepts.
- **Educator validation** is pending for every lesson. For the pilot, the owner decided that the household's own supervised use is the first test (RELEASE-PLAN §4). Extending that decision to these 25 lessons is an owner decision.
- **Media rights** are open: G4 in `docs/v2-phase06/RIGHTS-EVIDENCE.md`. For the pilot, the owner decided that private family use is enough, and the gate must close before another household is invited.

Illustration provenance:
- The September library (MED2-P04-ART-*, MED2-PILOT-ART-*) was generated by Codex on the owner's ChatGPT subscription (RIGHTS-EVIDENCE §4). This repository has no per-picture generation record for the September pictures; per-picture records (`generated-art.json`) exist for December only.
- MED2-P05B-ART-* comes from batch P05B-ILLUS-01. That batch is DELIVERED, not INTEGRATED (`docs/media/illustration-batches.json`), with SHA-256 in `content/v2/phase05b/generated/manifest.json`.
- Pictures that show **Oka** have no documented author or licence (`docs/v2-phase06/QUESTIONNAIRE-DROITS.md` §B; the owner's answer is pending).
- The voice is Piper siwis (CC BY 4.0 dataset; the voice-likeness question is open).

| Lesson | Basis | Text vs current release | Audio: auto / owner policy / human-accepted | Pictures (Oka / pilot or 05-B) | Educator validation | Media rights |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-09-14-GS | 08.3 r5 corrected candidate | none | 6 / 1 / 8 | 10 (0 / 0) | pending | open (G4) |
| 2026-09-14-MS | 07-D.1 corrected edition | 2 French string(s) changed: pedagogical approval needed; 3 picture(s) changed | 12 / 3 / 0 | 11 (0 / 1) | pending | open (G4) |
| 2026-09-15-MS | 08.3 r5 corrected candidate | none | 13 / 2 / 0 | 6 (0 / 2) | pending | open (G4) |
| 2026-09-16-GS | 07-D.1 corrected edition | 3 French string(s) changed: pedagogical approval needed | 14 / 1 / 0 | 8 (0 / 0) | pending | open (G4) |
| 2026-09-16-MS | current release | none | 10 / 5 / 0 | 3 (0 / 0) | pending | open (G4) |
| 2026-09-16-PS | current release | none | 13 / 2 / 0 | 12 (0 / 8) | pending | open (G4) |
| 2026-09-17-GS | current release | none | 14 / 1 / 0 | 12 (0 / 0) | pending | open (G4) |
| 2026-09-17-MS | current release | none | 14 / 1 / 0 | 6 (6 / 0) | pending | open (G4) |
| 2026-09-17-PS | current release | none | 15 / 0 / 0 | 6 (2 / 0) | pending | open (G4) |
| 2026-09-18-PS | current release | none | 15 / 0 / 0 | 5 (4 / 0) | pending | open (G4) |
| 2026-09-21-MS | 08.3 r5 corrected candidate | none | 9 / 2 / 4 | 10 (0 / 0) | pending | open (G4) |
| 2026-09-21-PS | current release | none | 14 / 1 / 0 | 10 (4 / 0) | pending | open (G4) |
| 2026-09-22-GS | current release | none | 15 / 0 / 0 | 5 (0 / 0) | pending | open (G4) |
| 2026-09-22-MS | 08.3 r5 corrected candidate | none | 14 / 1 / 0 | 7 (0 / 0) | pending | open (G4) |
| 2026-09-23-MS | current release | none | 13 / 2 / 0 | 9 (1 / 1) | pending | open (G4) |
| 2026-09-23-PS | current release | none | 14 / 1 / 0 | 8 (0 / 1) | pending | open (G4) |
| 2026-09-24-MS | 08.3 r5 corrected candidate | none | 10 / 0 / 0 | 4 (4 / 0) | pending | open (G4) |
| 2026-09-24-PS | current release | none | 12 / 3 / 0 | 6 (0 / 0) | pending | open (G4) |
| 2026-09-25-MS | current release | none | 15 / 0 / 0 | 11 (3 / 0) | pending | open (G4) |
| 2026-09-25-PS | 08.3 r5 corrected candidate | none | 15 / 0 / 0 | 5 (1 / 1) | pending | open (G4) |
| 2026-09-28-GS | current release | none | 14 / 1 / 0 | 5 (0 / 0) | pending | open (G4) |
| 2026-09-28-MS | 08.3 r5 corrected candidate | none | 13 / 2 / 0 | 5 (0 / 0) | pending | open (G4) |
| 2026-09-28-PS | current release | none | 14 / 1 / 0 | 9 (3 / 0) | pending | open (G4) |
| 2026-09-29-PS | current release | none | 15 / 0 / 0 | 7 (0 / 0) | pending | open (G4) |
| 2026-09-30-MS | current release | none | 11 / 4 / 0 | 12 (0 / 0) | pending | open (G4) |

The two **07-D.1 corrected editions** change French text, so each needs an **educator's pedagogical approval** of its text change before publication, separately from audio:
- **2026-09-14-MS**: « la marmite » → « la louche »; « la robe » → « les chaussettes »; 3 picture refs changed.
- **2026-09-16-GS**: reworded sequence prompts.

The r5 corrected candidates change no French text.

## 5. Minimal human decisions

1. **Owner.** Choose between two options:
   - accept this package (packageSha256 `26ad132b…`) for the owner's household under the same basis as the pilot (educator validation and rights deferred to before any wider activation);
   - or hold it.
   Publication is the owner's own operation: `--execute`, signing key and production ledger.
2. **Educator.** Approve, or reject, the text changes of 2026-09-14-MS and 2026-09-16-GS. If they are rejected, rebuild without them (`--only`), which gives 23 lessons.
3. **Educator, optional, to recover 2 pilot days.** Reword « Un exemple » in 2026-09-02-MS and 2026-09-09-GS, then regenerate automatically. 2026-09-09-PS (counting RETRY) needs the same kind of decision.
4. **Owner, rights.** Answer QUESTIONNAIRE-DROITS §B (the origin of Oka) before any second household.

## 6. Not verified

- No audio was heard by anyone. ASR and phones are the only judges, and the residual divergences are listed in `CONTENT-ELIGIBILITY.md` §5.
- The real production ledger and store were not read (no production access).
- The gated and browser rehearsal was not run (§3).
- Visual or pedagogical review of the pictures and texts was not done.
