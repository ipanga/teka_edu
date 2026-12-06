# Phase 05-C — Consolidated media and educator review

Written 2026-12-06 (Work Order C), updated the same day. **Nothing here approves, releases or clears rights.**

**Technical result (recorded; receipt re-checked by Claude Code 2026-12-06, `evidence/browser-gallery.json`):** the corrected browser gallery passed **18/18** checks; it shows
**22 editions across 15 dates** and **1255 byte-backed hashes, including 52 new** (`evidence/browser-gallery.json`, populated at
the final checkpoint). This is a page and byte-integrity check. It is not an educator review, a listening review, a child test
or a rights decision.

**Approved review origin (unchanged):** <http://127.0.0.1:4391/phase05c/consolidated-review.html>. Use this exact URL; the
port in "Run it" below is only the example used when the page was authored.

## What was built

| File | Role |
| --- | --- |
| `build-consolidated-review.py` | Builds an offline folder: `consolidated-review.html`, `catalog.js`, `media/<sha256>.<ext>`. Deterministic. |
| `consolidated-review.html` | French review page. Local files only, CSP `connect-src 'none'`, no network API. |
| `consolidated-review-smoke.py` | Offline check: builds twice, compares, re-hashes, scans for external URLs. No browser. |

The page reuses the Phase 05 gallery's store key (`teka-media-validator/1`) and export schema
(`teka-media-validation/1`). Existing exact decisions, prior acceptances (locked), Phase 04 opinion exports and receipts
therefore carry over by SHA-256. A new key (`teka-media-gates/1`) holds the human gates; earlier pages ignore it.

## Run it

```sh
python3 -I -B docs/v2-phase05c/consolidated-review-smoke.py

# Repo-only review (52 new assets with bytes, plus hash-only entries for pinned existing media):
python3 -I -B docs/v2-phase05c/build-consolidated-review.py --out /tmp/teka-phase05c-review
# Full review: also give the output folder of docs/v2-phase05/build-media-catalog.py (see v2-phase05/evidence/GALLERY.md)
python3 -I -B docs/v2-phase05c/build-consolidated-review.py --out /tmp/teka-phase05c-review \
  --previous-catalog /tmp/teka-phase05-local-review

python3 -I -m http.server 4383 --bind 127.0.0.1 --directory /tmp/teka-phase05c-review
```

Authoring example: <http://127.0.0.1:4383/consolidated-review.html>. For review use the approved origin above (opening the file directly also works).

The Phase 04 archive and the 953 audio / 228 illustration runtime bytes of the 22 September editions are **not in this
checkout**. Without `--previous-catalog` those media appear as "octets non fournis": hash and use only, nothing to play
or accept. That is deliberate; the page never marks them reviewed.

## What the page covers

| Scope filter | Content | Source |
| --- | --- | --- |
| Nouveaux médias 05-B | 6 illustrations + 46 WAV, corrected editions (exactly 22 editions over 15 dates: PS 5, MS 10, GS 7) | `content/v2/phase05b/generated/manifest.json`, `editions.json`, `audio-requests.json` |
| Pilote | Everything used by the 22 corrected editions | above + `docs/v2-phase05/evidence/fixture-edition-use.json` |
| Oka et tutoriel partagés | Mascot and mouse-tutorial assets (matched by id or use "Tutoriel souris") | previous catalog, or pins |
| Médias actifs non résolus | Previous catalog items with no lesson use; unresolved references are listed under "Avertissements" | previous catalog |
| Sans octets fournis | Pinned by hash only | edition-use pins |

### Corrected-lesson index ("Leçons corrigées")

`catalog.js` carries `editionIndex`: the 22 version-2 editions of `content/v2/phase05b/editions.json`, with version, grade,
date and display title from `generated/lessons.json`, and each lesson's pinned media (exact SHA-256, from
`fixture-edition-use.json` for the same date and grade, plus the new 05-B assets). The builder fails if the two files do not
name the same 22 ids. The page shows a labelled navigation of 22 buttons (Enter or Space selects, the same key again clears),
a "Leçon corrigée" filter, and a "Réinitialiser les filtres" button. An edition whose media did not change still lists its
pins and shows their cards. The gallery-wide lesson filter and the stored decisions/gates are untouched.
`consolidated-review-smoke.py` and `consolidated-review-browser.cjs` assert the ids, versions, dates, grades and titles
against those repository files (22 editions, 15 dates, PS 5 / MS 10 / GS 7), the pins against the edition-use pins,
audio and illustration presence, keyboard activation and reset. The browser script's recorded result is 18/18 (see top).

Superseded version 1 pins of media replaced by 05-B are left out. The 44 legacy recordings take their voice from
`docs/v2-phase05b/evidence/legacy-audio-provenance.json` by exact hash.

## Gates: technical versus human

Every card ends in "Prêt à diffuser : non. Manque : …" and lists what is open. It cannot turn to "yes": the rights gate
is outside the page.

| Gate | Who | Set by |
| --- | --- | --- |
| Technical | Automatic at build: SHA-256, size, container, WAV length against the manifest | Builder; failed or absent bytes show as open |
| Relecture éducative qualifiée | Qualified Cycle 1 educator | Page, with name, date, evidence |
| Écoute (audio only) | Qualified francophone listener | Page |
| Test enfant supervisé PS / MS / GS | Adult supervising, per grade the asset serves | Page |
| Droits | Owner and legal review | **Not in the page.** Pending for every item |

"Décision sur ces octets" (accepté, refusé, à régénérer) is the existing exact-hash opinion. It is not publication and
does not fill any gate. Unreviewed media stay "À relire".

Export keeps the Phase 05 `records` and adds `gates` (state, person, date, note per digest). Import is all-or-nothing on
format errors, ignores unknown digests, never overwrites a newer local entry, and never replaces recorded gate evidence
with an empty one.

## Rights claims: what the repository receipts say

Source: [rights-and-capacity.md](../v2-phase05/rights-and-capacity.md) §2 and the manifest provenance. **Legal clearance
is pending for all of it.** The claims below are not a conclusion.

### Primary sources checked 2026-12-06 (no clearance)

Full text and links: `ref/media-rights-verification.md` (copy at `evidence/media-rights-verification.md` at checkpoint).

- **French voice, SIWIS:** the University of Edinburgh catalogue and the deposited end-user licence identify the specific release,
  DOI 10.7488/ds/1705, **CC BY 4.0**, with a professional French voice talent. That release-specific licence is better evidence
  than the earlier conference paper's general non-commercial wording. Credits should carry publisher title, authors, DOI,
  licence and the exact model fingerprint.
- **HiFi-TTS and model:** OpenSLR 109 is CC BY 4.0; the pinned `piper-voices` commit identifies the `hifi_tts_92` retrain
  family with MIT repository metadata, to be read with the exact ONNX and config checksums in the 05-B receipts.
- **Limit that applies to both:** CC BY 4.0 permits commercial sharing of covered material subject to conditions, and §2(b)(1)
  **preserves separate personality, privacy and publicity rights**. Corpus licence and MIT metadata do not grant a performer's
  personality rights. These sources support an attribution file and a rights review per territory; they record **no
  performer clearance and no legal conclusion**.
- **Six generated illustrations:** keep generation and input-source records and the exact output bytes. Applicable OpenAI
  consumer terms allocate output rights to the user as between the parties, subject to law. Separately verify rights to any
  reference images, the Oka / shared artwork author chain, and third-party elements. **No legal, educator, voice or art
  approval was granted in Phase 05-C.**

| Layer | Claim from repo receipts | Open |
| --- | --- | --- |
| Runtime engine | Piper 1.5.0 renders the audio; engine licence GPL-3.0-or-later; only rendered audio is served | Review separately if the engine is ever distributed |
| Exact model and weights | `piper.fr_FR-siwis-medium.hifi92-ft.cf910fb`; repo `rhasspy/piper-voices` commit `cf910fb`; metadata states MIT, retrained from `hifi_tts_92` | Metadata is not performer consent |
| Original French input (SIWIS) | DOI 10.7488/ds/1705, CC BY 4.0 | Attribution; no voice-likeness evidence |
| Original input (HiFi-TTS) | OpenSLR 109, reader 92, CC BY 4.0 | Attribution; no voice-likeness evidence |
| New illustrations (6) | Generated with the built-in image tool; each raw source has a SHA-256 in the manifest | Account, terms version, conditions |
| Existing illustrations | Creator, tool, date, inputs not yet bound to the hashes | 228 pinned digests need records |
| Legacy recordings (44) | Same Piper voice, encoded with lameenc 1.8.1 | Release rights pending |
| Shared Oka / tutorial | Not documented in repo receipts | Origin to document |
| Quality | An old comparison preferred this voice for those samples only | Not a rights result |

Attribution text is drafted in `rights-and-capacity.md` and is not for publication yet. The recommended path there
remains original recordings by adult performers under signed terms; no performer was contacted, no spend approved.

## Instructions (français)

### Avant de commencer (tous les relecteurs)

1. Ouvrez la page (lien ci-dessus). Elle fonctionne hors ligne ; aucune donnée ne quitte l’ordinateur.
2. Choisissez le **périmètre** « Pilote » ou « Nouveaux médias 05-B », puis la **section** (PS, MS, GS) et la **leçon**.
3. Vos choix sont enregistrés dans ce navigateur. **Exportez** à la fin de chaque séance et conservez le fichier :
   c’est la preuve de votre relecture. Un autre navigateur ou poste ne les voit pas sans import.
4. Ne marquez « Validé » que ce que vous avez réellement vu, entendu ou fait. Dans le doute : « À corriger ».
5. Renseignez toujours « Par » (votre nom), la date et une remarque.

### Relecture éducative qualifiée (éducateur ou éducatrice de cycle 1)

Qui : personne formée à l’école maternelle française (cycle 1). Pour chaque leçon de la section choisie :

- L’exemple ou la démonstration **ne donne pas la réponse** de l’exercice noté.
- La consigne demande **exactement** ce que l’image ou le son permet de vérifier.
- Les consignes « avec un adulte » sont courtes, réalistes, et finissent par « J’ai fini » ; l’écran ne mesure que la participation.
- Les images sont lisibles, non ambiguës, adaptées à l’âge, sans stéréotype ni détail inquiétant. Le texte alternatif décrit l’image.
- Vocabulaire et durée adaptés : PS (petite section), MS, GS.
- Points déjà signalés à regarder : image orange/chèvre, `BOY-RUN-HOUSE` (buissons ≠ arbre), MS 22 (quatre images), MS 04 (images réutilisées, Nino et Sara).

Porte « Relecture éducative » : Validé / À corriger / Refusé, avec la leçon concernée dans la remarque.

### Écoute par un francophone qualifié

Qui : locuteur ou locutrice natif ou de niveau professionnel, idéalement formé à l’orthophonie ou à l’enseignement. Casque ou bonnes enceintes, pièce calme.

- Écoutez **chaque** enregistrement en entier, en lisant la transcription. Lire sans écouter ne compte pas.
- Contrôlez : mots justes, prononciation, liaisons, intonation des questions, pauses (par exemple « parce que… » puis « Ensuite », GS 25 activité 3), débit adapté à un enfant, absence de coupure ou de bruit.
- Cochez « Prononciation », « Intonation » ou « Liaison » si besoin, et notez le mot et l’instant.
- Porte « Écoute » : Validé uniquement si l’ensemble est acceptable pour un enfant. Un défaut = « À corriger » : l’audio sera régénéré, avec de **nouveaux** octets à réécouter.
- Ce jugement porte sur la qualité. Il ne dit rien des droits.

### Test enfant supervisé (PS, MS, GS)

Qui : un adulte responsable, présent tout le long, avec l’accord écrit du représentant légal. Un enfant à la fois, de la section concernée. Pas de relevé de données personnelles dans les remarques (initiales ou numéro seulement).

1. Séance courte (10 à 15 minutes). Arrêtez dès que l’enfant est fatigué ou mal à l’aise ; ce n’est pas un échec de l’enfant.
2. Ne guidez pas la réponse. Notez où l’enfant hésite : consigne, image, son, geste.
3. Observez : comprend-il la consigne sans explication ? reconnaît-il les images ? le son est-il compris à volume normal ? la participation « J’ai fini » est-elle claire ?
4. Après la séance, remplissez la porte de la section (PS, MS ou GS) pour les médias vus. Validé = aucun blocage observé ; sinon « À corriger » avec ce qui a bloqué.
5. Aucun enfant n’est testé en dehors du cadre du pilote autorisé.

### Ce que la page ne fait pas

Elle n’accorde ni droits, ni validation juridique, ni autorisation de diffusion. Le dernier élément manquant de chaque carte
reste « autorisation de droits (en attente) ».

## Remaining owner and review actions

1. ~~Codex: verify the recorded browser pass~~ Done 2026-12-06 by Claude Code from the archived receipt (18 PASS lines, 0 FAIL in `evidence/browser-gallery.json`); review decisions in the browser store were not reset.
2. Qualified educator, francophone listener and child-test supervisors per the instructions above (still none recorded).
3. Rights (owner and legal): decide between reviewed synthesized voice and adult recordings, using the primary sources above;
   performer, Oka / shared art and reference-image records are still missing.
4. The earlier "octets non fournis" note applies only to a build without `--previous-catalog`; the recorded 1255 byte-backed
   hashes come from a build with it.
