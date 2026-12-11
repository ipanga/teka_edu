# Phase 09-A.1: critical-only listening and audio correction reports

Status: built and checked automatically by the site stream (Claude Code, self-review, not independent).
**No agent listened to audio.** The automated checks verify page and tool behaviour only; they never replace listening.
Built from the DRAFT acceptance data; rebuild whenever the coordinator regenerates `acceptance-state.json` /
`critical-queue.json` (the builder is rerunnable; nothing in the pages is hard-coded to the draft).

Owner order 09-A.1 §4 (risk-based acceptance), §6 (manual listening only for critical exceptions, one deduplicated
queue with the exact reason per item), §8 (simple owner way to report / manage corrections).

## Files

| What | Path |
|---|---|
| Page sources (copy-and-extend of `site-09a/`, which stays untouched) | `tools/audio-prep/listening/site-09a1/` (`index.html`, `critique.html`, `corrections.html`, `ecoute-09a1.js`, `ecoute-09a1.css`, `corrections-09a1.js`) |
| Builder | `tools/audio-qa/scripts/build_site_09a1.py` |
| Server | `tools/audio-prep/listening/serve_09a1.py` (the 09-A `serve_range.RangeHandler`, unchanged, plus two read-only routes) |
| Launcher | `tools/audio-prep/listening/start-listening-09a1.sh <port> [<site dir>]` |
| Correction ledger CLI | `tools/audio-qa/scripts/corrections_09a1.py` |
| Unit tests (stdlib) | `tools/audio-qa/tests/test_corrections_09a1.py` |
| Browser checks (Playwright, Chromium + WebKit) | `tools/audio-prep/listening/check-site-09a1.mjs`, run by `<EV>/phase09a1/site/checks/locked-checks.sh` under the shared heavy lock |

`<EV>` = `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence`.

## Build and serve

```sh
A=<EV>/phase09a1/acceptance-draft          # or the final acceptance output
python3 -I tools/audio-qa/scripts/build_site_09a1.py --state $A/acceptance-state.json --queue $A/critical-queue.json \
    --manifest $A/pilot-manifest-09a1.json [--ledger <ledger dir>/corrections-ledger.json] \
    --out <EV>/phase09a1/site/site              # draft build: .../site/site-draft
tools/audio-prep/listening/start-listening-09a1.sh 4451 <EV>/phase09a1/site/site-draft   # test ports 4451-4459
```

The builder refuses: an output outside `<EV>/phase09a1/site/`; a non-empty output without its marker; a queue whose
`acceptanceStateSha256` is not the sha256 of the given state file; any audio file whose bytes differ from its sha256.
It writes `<out>.SHA256SUMS`, `<out>.manifest.json` (counts, exclusions, input hashes) and `<out>.audio-map.json`.

Owner URL: the coordinator chooses the owner port (4399 by convention, switched deliberately). Browser storage is per
`host:port`; export regularly.

## Pages

- `index.html`: links, short French statement of the policy (ordinary audio accepted automatically after the
  automated checks; only critical exceptions are listened; AUTO accepted is not pedagogical validation, rights or
  deployment authorization). The 09-A pages are reachable under `/09a/` (mounted read-only from
  `<EV>/phase09a/audio/site` by the launcher, never copied).
- `critique.html` « Écoute critique »: ONLY the critical-queue items, pilot first, then by month. Each card lists the
  exact French reason(s) from the queue. A queue item whose acceptance state is not `HUMAN_REVIEW_REQUIRED`
  (in particular `HUMAN_ACCEPTED`) is never presented; it is counted in `manifest.critique.excluded`. Counts and remaining
  time at 51 s and 29 s per decision. The 4 pilot files currently `evidence:missing` disappear on their own when the
  coordinator reruns the engine with new evidence and the site is rebuilt.
  The decision engine is the 09-A code (`site-09a/ecoute-09a.js`) copied with display-only changes (reasons list,
  queue counts, `acceptanceStateSha256` / `criticalQueueSha256` as extra export header fields). Unchanged: in-page full
  play >= 95 % while the card is current and not muted, minimal dwell, burst flag, held keys ignored, separate owner and
  reviewer slots, import provenance, sha256 re-hash of the bytes before playing, one active tab, export schema
  `teka-v2-listening-09a-decisions/1` (rows unchanged, so `tools/audio-prep/teka_audio/playback.py` `played()` reads
  them; verified by the browser check). Storage key `teka-ecoute-09a1/v1` (separate from the 09-A key
  `teka-ecoute-09a/v1`, so the 09-A pages under `/09a/` and this page never move each other's decisions to orphans).
  Audio for the queue is copied and re-hashed (`qa-audio-09a1/<sha256>.<ext>`; draft: 592 files, 137 MB).
- `corrections.html` « Signaler un problème audio »: lesson selector (pilot lessons first, then Sept–Jan by date and
  grade; 318 lessons in the draft) and a search box (ref, sha256 prefix, text) → activity → file
  (`mediaId@version`, sha256 short, text, current state in French, reason when not accepted). Playing is optional and
  never required: a report blocks, it never accepts. Any shipping file can be reported, including `HUMAN_ACCEPTED`
  ones. Report = category (prononciation / mot manquant ou erroné / son ou bruit / volume ou coupure / consigne
  pédagogique / autre), comment (required for « autre »), optional time in seconds (<= duration + 1 s), listener name
  (required). Stored under `teka-ecoute-09a1/corrections/v1`; « Retirer » sets `status: withdrawn` + `withdrawnAt` and
  keeps the report. Every save re-reads the stored reports and merges them by (sha256, reportedAt), withdrawn winning,
  so two tabs do not lose each other's reports. Reports already imported into the ledger (`--ledger`) are listed
  read-only. Export schema `teka-v2-audio-corrections/1`: `{schema, exportedAt, listener, pageBuild,
  acceptanceStateSha256, notice, reports: [{sha256, ref, lessonSlot, activity, category, comment, atSeconds, reportedAt,
  listener, status, withdrawnAt, stateAtReport, pageBuild}]}` (the last four are extra fields).

### Why corrections audio is not copied (disk)

The corrections page can play any of ~4,450 shipping files (~940 MB). Instead of copying them, `serve_09a1.py` serves
`/src-audio/<sha256>.<ext>` from the ORIGINAL path listed for that sha256 in `<out>.audio-map.json`, an allowlist
written by the builder after re-hashing every listed file. Anything not in the allowlist (or with a different
extension) is 404; the map itself is outside the served directory; the server binds 127.0.0.1 only; the page re-hashes
the fetched bytes and refuses to play if they differ (so a file changed after the build is never played as the listed
bytes). Only the critical queue (needed for decisions) is copied.

## Correction ledger

```sh
python3 -I tools/audio-qa/scripts/corrections_09a1.py import <teka-corrections-09a1-….json> --out <ledger dir> \
    [--state <acceptance-state.json>]
```

- Refuses (exit 2) a wrong schema, an unreadable file, an `exportedAt` in the future, or an invalid existing ledger.
- Invalid rows (sha256, category, status, listener, time, `reportedAt` after the export) are rejected and listed in the
  import record, never added.
- `corrections-ledger.json`, schema `teka-v2-audio-corrections-ledger/1`; `reports[]` have exactly
  `{sha256, ref, lessonSlot, category, comment, atSeconds, reportedAt, listener, status, source: {file, sha256}}`
  (`source` = the export that first brought the report). Append-only by (sha256, reportedAt); `open → withdrawn` is
  the only change and is final (an older export still saying `open` is logged as `reopen_ignored…`, not applied).
  The same export file twice is a no-op (by its sha256). `imports[]` and `events[]` keep the history; a conflicting
  duplicate keeps the first version and is logged.
- `correction-plan.json` / `.md`: one entry per open report: lesson, activity, ref, sha256, category, comment, time,
  text, file, state before, other lessons using the same bytes, suggested action: `targeted_regeneration`
  (prononciation, mot manquant ou erroné, volume ou coupure), `content_edit_and_educator` (consigne pédagogique),
  `sound_source_check` (son ou bruit), `triage` (autre).
- The acceptance engine reads the ledger (`acceptance_state_09a1.py --corrections <ledger>`, coordinator commit
  4556fcd): an open report puts the file in `REGENERATION_REQUIRED`. A corrected file is a new version (new sha256) and
  needs new automated verification; the reported bytes stay blocked.

## Checks

- Unit tests: `cd tools/audio-qa && /usr/bin/python3 -m unittest tests.test_corrections_09a1` (16 tests).
- Browser: `<EV>/phase09a1/site/checks/locked-checks.sh <run>` (server on 4451 first); results
  `<EV>/phase09a1/site/checks/<run>/{chromium,webkit}-results.json`, screenshots, the exports produced by the test
  profile and the ledger they produced. Functional only.

Limits: client-side checks cannot prove that a person listened (a hand-edited consistent export cannot be told apart;
the 09-A limit stands). The lesson / activity labels for non-pilot lessons come from `content/v2/…` and the media ref
pattern; 18 shipping files in pilot slots that are superseded in the frozen pilot candidate (or whose ref has another
pattern) are listed in an « autres » group of their lesson.

---

## Guide pour le propriétaire (français)

1. Ouvrez l’adresse donnée par le coordinateur (par exemple `http://127.0.0.1:4399/index.html`).
2. **Écoute critique** : seuls les fichiers qui demandent vraiment une personne sont là, le pilote d’abord. Chaque fiche
   dit pourquoi (son enseigné, discrimination auditive, cas que l’automate ne sait pas juger…). Indiquez votre nom et
   votre rôle, écoutez le fichier en entier, puis décidez (A accepter, R refuser, G à regénérer, I incertain). Comme
   avant, une décision n’est possible qu’après l’écoute complète dans la page. Exportez vos décisions (bouton JSON) et
   transmettez le fichier.
3. Les fichiers ordinaires ne sont plus à écouter : ils sont **acceptés automatiquement** après les contrôles
   automatiques. Ce n’est pas une validation pédagogique.
4. **Signaler un problème audio** : choisissez une leçon (ou cherchez un mot), puis l’activité et le fichier. Vous
   pouvez l’écouter, mais ce n’est pas obligatoire. Cliquez « Signaler un problème », choisissez la catégorie, écrivez
   ce que vous entendez, et si possible le moment (en secondes). Un signalement **bloque** le fichier jusqu’à une
   nouvelle version vérifiée ; il n’accepte jamais rien. Vous pouvez signaler même un fichier déjà accepté.
5. « Retirer » annule un signalement fait par erreur : il reste visible avec le statut « retiré ».
6. Exportez vos signalements (bouton JSON) et transmettez le fichier : le coordinateur l’importe, et le fichier
   concerné passe « à régénérer ».
