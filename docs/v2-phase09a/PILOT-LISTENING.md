# Phase 09-A: full pilot listening site (DRAFT)

Status: built and checked automatically by the audio stream (Claude Code, self-review). **No agent listened to audio.**
The automated checks verify page behaviour only; they never replace listening.

- Sources: `tools/audio-prep/listening/site-09a/` (index, pilote, comparaison, references, `ecoute-09a.js`,
  `ecoute-09a.css`). The 08.3 site code is untouched.
- Builder: `tools/audio-qa/scripts/build_site_09a.py --manifest <EV>/phase09a/audio/pilot-manifest.json --out <EV>/phase09a/audio/site`
- Output: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/audio/site/`, with
  `site.SHA256SUMS` and `site.manifest.json` next to it. Audio is copied as `qa-audio-09a/<sha256>.<ext>` and re-hashed
  (420 files, 83.3 MB).
- Launcher: `tools/audio-prep/listening/start-listening-09a.sh <port>`. **Owner URL: `http://127.0.0.1:4399/pilote.html`**
  (the coordinator switches port 4399 from the 08.3 page to this site). Ports 4441-4449 are for automated checks only.
  Range-capable local server, 127.0.0.1 only.
- Browser storage is scoped to `host:port`: progress kept on `127.0.0.1:4399` is not visible on another port or on
  `localhost:4399`. Export / import is the way to move progress (imported rows are shown, see below).
- Automated check: `tools/audio-prep/listening/check-site-09a.mjs` (Playwright, Chromium and WebKit), run under the
  shared heavy lock by `<EV>/phase09a/audio/site-checks/locked-checks.sh`; results in `<EV>/phase09a/audio/site-checks/`.

## Pages

| Page | Content (build of the latest rebuild, see `site.manifest.json`) |
|---|---|
| `pilote.html` | 351 pilot files to listen (no sampling), ordered by date / grade; 11 07-D.1 alternative clips (conditional); blocked section (0, read-only); list of the 22 files accepted with playback (never re-presented) |
| `comparaison.html` | GS 2026-09-03 edition 3: 4 changed files next to their originals (2 accepted with playback, read-only; COMPARE-3-INTRO@2 and COMPARE-3-POS@2 to listen); COMPARE-1-INTRO choice @1 / @2 / @3; 3 COMPARE5 [plys] candidates; 12 « plus » [plyː] before/after pairs; refused-files status table |
| `references.html` | 6 names (accepted with playback, read-only); Malia [maljˈa] / [maliˈa] question |

## Behaviour (each covered by an automated check)

- The page fetches the bytes, hashes them (SubtleCrypto SHA-256) and refuses to play bytes that differ from the
  declared sha256.
- Listening coverage is the union of time ranges actually played at rate 1 (playbackRate is locked), stored per sha256
  and per role slot (`intervals`, `listenedS`, `coverage`, `playedToEnd`, `plays`, `completions`).
- A decision needs: name + role; a FULL play pass (>= 95 % of the duration in one pass from the start, at normal speed,
  not muted, volume > 0) of these bytes by this role, which ENDED while this card was the current card (review #9
  MAJOR-2: a play from an earlier pass, an earlier session or an import never counts); and a 1.5 s dwell (since the
  card became current and since the previous decision). Each decision records firstPlayAt, lastFullPlayEndedAt and
  lastFullPlayCoverage.
- A decision taken sooner after the previous one than the file's duration is flagged `burstFlag` (exported). The
  shared definition (below) never counts a flagged decision: it goes back to a human.
- The COMPARE-1-INTRO choice needs an in-page full play of the chosen version (review #9 NOTE-8).
- The end of playback never creates a decision. Held keys (`e.repeat`) are ignored.
- Keyboard: Space play/pause, A/R/G/I decide, P/1-9 passages, B "before" version, N/J next pending, K previous,
  L continuous playback. Auto-advance after a decision (option). Continuous playback plays the current pending file,
  waits for your decision (the end never decides), then moves to the next pending file and plays it.
- Changing the name keeps the current card; changing the role re-renders and restarts every play pass.
- Remaining count and time: 51 s and 29 s per decision, audio-only floor at 1 and 1.44 plays.
- Owner and qualified-reviewer decisions are stored in separate slots, each stamped with listener and role; neither
  overwrites the other. Each slot needs its own listening.
- State key `teka-ecoute-09a/v1` is independent of the build. After a rebuild, decisions whose sha256 still exists
  are kept; others move to `orphans` (kept and exported, never discarded).
- Export schema `teka-v2-listening-09a-decisions/1`: one row per (sha256, role slot) with decision, decidedBy,
  stampedAtDecision, plays, listenedS, coverage, listenedToEnd, firstPlayAt, lastFullPlayEndedAt, lastFullPlayCoverage,
  burstFlag, decisionGapMs, imported, importSource, history; plus choices, the in-page listening record,
  importedListen, conflicts and rejectedImports.
- Import (review #9 MAJOR-1 / MINOR-4): every applied row is tagged `imported: true` with `importSource` = file name,
  sha256 of the file bytes, exportedAt, page build. Imported listening records go to `importedListen` (display only):
  the decision gate never reads them, so a new decision always needs in-page playback. Rows are attributed by
  `decidedBy.role`; a contradicting `roleSlot` or an unknown role is kept as a conflict (exported), never applied, never
  dropped. Inconsistent rows (future timestamps or after the export time, coverage without plays, full play after the
  decision, decision before the first play, no full play bound to the decision, coverage out of range, listenedS not
  matching coverage) are rejected and kept apart (`rejectedImports`). An older record never replaces a newer one.
- One shared definition of « played » (review #9 MINOR-5): `tools/audio-prep/teka_audio/playback.py`, used by
  `sample_eval.py` / `acceptance_evaluate.py`, `pilot_manifest_09a.py`, `reconcile_candidate.py`,
  `build_audio_status.py` and `namerefs.py`. It re-checks the same consistency rules on every row and attributes rows
  per role (owner and qualified reviewer never pooled).
- **Client-side limit (stated honestly):** the page is local JavaScript and an export is a JSON file. The checks above
  catch inconsistent or forged-looking rows and stop imported data from unlocking decisions, but they cannot prove that
  a consistent row was produced by a person actually listening (a careful hand-edit, or a browser driven by a script,
  is not detectable here). The listening evidence is therefore the owner's / reviewer's own attestation, supported by
  these records; it is not cryptographic proof.
- Importing the 08.3 export marks its decisions without playback as « décision enregistrée sans écoute — à écouter »;
  they are never counted.
- Refused / regenerated / uncertain files are read-only. Files accepted with playback are never presented again.

## Guide propriétaire (français)

1. Ouvrir `http://127.0.0.1:4399/pilote.html` (le coordinateur démarre la page sur le port 4399). Toujours la même
   adresse : vos progrès sont gardés par le navigateur pour cette adresse exacte (`127.0.0.1:4399`) ; sur une autre
   adresse ou un autre navigateur, ils n’apparaissent pas. Pour les déplacer : « Exporter », puis « Importer ».
2. Indiquer votre nom, le rôle « Propriétaire » et l’appareil d’écoute.
3. Pour chaque fiche : écouter tout (Espace), puis décider (A accepter, R refuser, G à regénérer, I incertain).
   La décision est refusée tant que le fichier n’a pas été écouté en entier, son audible, pendant que sa fiche est en
   cours. En lecture continue (L), la page joue le fichier puis attend votre décision avant de passer au suivant.
   Une décision prise plus vite que la durée du fichier est signalée et devra être revue.
4. Les fiches marquées « décision enregistrée sans écoute — à écouter » sont à réécouter : l’ancien « accepter »
   n’avait pas été écouté et ne compte pas.
5. Une décision importée s’affiche (avec le nom du fichier d’origine) mais ne permet pas de redécider sans réécouter.
6. Exporter régulièrement (bouton « Exporter mes décisions ») et déposer le fichier dans
   `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/owner-export/`.
7. Une relectrice ou un relecteur francophone qualifié choisit le rôle « Relecteur·rice » : ses décisions sont
   enregistrées à part et ne remplacent jamais les vôtres.

## Automated check results (2026-12-10T23:08Z, build 55d4800eccd29e33)

`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/audio/site-checks/final/`: Chromium 44/44 PASS,
WebKit 44/44 PASS (`chromium-results.json`, `webkit-results.json`, logs, screenshots, exported JSON). Development runs
dev1–dev3 are kept: dev1 found a real page bug (the last played segment before the end was not credited, so short files
could stay below 95 %), fixed in `ecoute-09a.js`; dev2 exposed two check-script races, fixed in `check-site-09a.mjs`.
These are functional checks only; no listening.

## Automated check results after review #9 (2026-12-10T23:36Z, build 138be19d6fbb2096)

`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/audio/site-checks/r9final2/`: Chromium 56/56 PASS,
WebKit 56/56 PASS. New checks cover every review #9 fix: earlier full play refused, full play while current accepted
with lastFullPlayEndedAt <= decision, burst flag, continuous mode waiting for the decision, name change keeps the card,
persisted play never unlocks after a restart, imported rows tagged with file name + sha256, imported listen map
display-only, imported record cannot be re-decided without playback, 5 inconsistent rows rejected, 2 role conflicts
kept and exported, forged listen map does not unlock, volume 0 earns nothing, COMPARE-1-INTRO choice needs in-page
playback, « plus » section is information only. Run r9final (WebKit 53/56) failed on a race in the check script
(it accepted the owner's earlier play while waiting for the reviewer's), fixed in `check-site-09a.mjs`; the page was
unchanged between r9final and r9final2. Functional checks only; no listening.

## Automated check results after review #12 (2026-12-11T00:00Z, build 5370d5696942b7db)

`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/audio/site-checks/r12/`: Chromium 63/63 PASS,
WebKit 63/63 PASS. New checks: second tab makes the first read-only (notice, no playback, no import), second tab
starts from the stored state, reclaim re-reads the other tab's decision, both tabs' decisions kept with a shared burst
timer, read-only tab cannot decide; a newer import keeps the replaced record in history + conflicts; an import onto
bytes already accepted with playback is a conflict. Only one tab is active at a time: opening the page in a second
tab puts the first in read-only mode (« Continuer dans cet onglet » to take it back). Functional checks only; no listening.
