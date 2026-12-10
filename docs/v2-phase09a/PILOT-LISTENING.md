# Phase 09-A: full pilot listening site (DRAFT)

Status: built and checked automatically by the audio stream (Claude Code, self-review). **No agent listened to audio.**
The automated checks verify page behaviour only; they never replace listening.

- Sources: `tools/audio-prep/listening/site-09a/` (index, pilote, comparaison, references, `ecoute-09a.js`,
  `ecoute-09a.css`). The 08.3 site code is untouched.
- Builder: `tools/audio-qa/scripts/build_site_09a.py --manifest <EV>/phase09a/audio/pilot-manifest.json --out <EV>/phase09a/audio/site`
- Output: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/audio/site/`, with
  `site.SHA256SUMS` and `site.manifest.json` next to it. Audio is copied as `qa-audio-09a/<sha256>.<ext>` and re-hashed
  (420 files, 83.3 MB).
- Launcher: `tools/audio-prep/listening/start-listening-09a.sh <port>` (4441-4449 for tests; 4399 only when the
  coordinator deliberately frees it). Range-capable local server, 127.0.0.1 only.
- Automated check: `tools/audio-prep/listening/check-site-09a.mjs` (Playwright, Chromium and WebKit), run under the
  shared heavy lock by `<EV>/phase09a/audio/site-checks/locked-checks.sh`; results in `<EV>/phase09a/audio/site-checks/`.

## Pages

| Page | Content (build 55d4800eccd29e33) |
|---|---|
| `pilote.html` | 351 pilot files to listen (no sampling), ordered by date / grade; 11 07-D.1 alternative clips (conditional); blocked section (0, read-only); list of the 22 files accepted with playback (never re-presented) |
| `comparaison.html` | GS 2026-09-03 edition 3: 4 changed files next to their originals (2 accepted with playback, read-only; COMPARE-3-INTRO@2 and COMPARE-3-POS@2 to listen); COMPARE-1-INTRO choice @1 / @2 / @3; 3 COMPARE5 [plys] candidates; 12 « plus » [plyː] before/after pairs; refused-files status table |
| `references.html` | 6 names (accepted with playback, read-only); Malia [maljˈa] / [maliˈa] question |

## Behaviour (each covered by an automated check)

- The page fetches the bytes, hashes them (SubtleCrypto SHA-256) and refuses to play bytes that differ from the
  declared sha256.
- Listening coverage is the union of time ranges actually played at rate 1 (playbackRate is locked), stored per sha256
  and per role slot (`intervals`, `listenedS`, `coverage`, `playedToEnd`, `plays`, `completions`).
- A decision needs: name + role, coverage >= 0.95 of these bytes in this page by this role, and a 1.5 s dwell
  (since the card became current and since the previous decision).
- The end of playback never creates a decision. Held keys (`e.repeat`) are ignored.
- Keyboard: Space play/pause, A/R/G/I decide, P/1-9 passages, B "before" version, N/J next pending, K previous,
  L continuous playback. Auto-advance after a decision (option). Continuous playback moves to the next pending file at
  the end of each file and plays it, without deciding.
- Remaining count and time: 51 s and 29 s per decision, audio-only floor at 1 and 1.44 plays.
- Owner and qualified-reviewer decisions are stored in separate slots, each stamped with listener and role; neither
  overwrites the other. Each slot needs its own listening.
- State key `teka-ecoute-09a/v1` is independent of the build. After a rebuild, decisions whose sha256 still exists
  are kept; others move to `orphans` (kept and exported, never discarded).
- Export schema `teka-v2-listening-09a-decisions/1`: one row per (sha256, role slot) with decision, decidedBy,
  stampedAtDecision, plays, listenedS, coverage, listenedToEnd, history; plus choices and the listening record.
  `sample_eval.playback` and `acceptance_evaluate.py` read it (09-A rows count as played only with coverage >= 0.95 or
  listenedToEnd). Import merges per slot and never replaces a newer record with an older one.
- Importing the 08.3 export marks its decisions without playback as « décision enregistrée sans écoute — à écouter »;
  they are never counted.
- Refused / regenerated / uncertain files are read-only. Files accepted with playback are never presented again.

## Guide propriétaire (français)

1. Lancer : `tools/audio-prep/listening/start-listening-09a.sh 4441`, puis ouvrir `http://127.0.0.1:4441/pilote.html`.
2. Indiquer votre nom, le rôle « Propriétaire » et l’appareil d’écoute.
3. Pour chaque fiche : écouter tout (Espace), puis décider (A accepter, R refuser, G à regénérer, I incertain).
   La décision est refusée tant que le fichier n’a pas été écouté jusqu’au bout dans la page.
4. Les fiches marquées « décision enregistrée sans écoute — à écouter » sont à réécouter : l’ancien « accepter »
   n’avait pas été écouté et ne compte pas.
5. Exporter régulièrement (bouton « Exporter mes décisions ») et déposer le fichier dans
   `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/owner-export/`.
6. Une relectrice ou un relecteur francophone qualifié choisit le rôle « Relecteur·rice » : ses décisions sont
   enregistrées à part et ne remplacent jamais les vôtres.

## Automated check results (2026-12-10T23:08Z, build 55d4800eccd29e33)

`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a/audio/site-checks/final/`: Chromium 44/44 PASS,
WebKit 44/44 PASS (`chromium-results.json`, `webkit-results.json`, logs, screenshots, exported JSON). Development runs
dev1–dev3 are kept: dev1 found a real page bug (the last played segment before the end was not credited, so short files
could stay below 95 %), fixed in `ecoute-09a.js`; dev2 exposed two check-script races, fixed in `check-site-09a.mjs`.
These are functional checks only; no listening.
