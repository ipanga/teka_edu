# Real animal sounds: owner choices, licences, 07-D search (2026-12-09)

Evidence root `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d/audio/` (`<EV>`); 07-C files under
`.../phase07c/audio/real-sounds/`. **Real recordings** (a real animal, recorded) are distinct from **voice imitations**
(« miaou », « cot-cot » spoken by the narrator: `config/lexicon.json` → `imitations`, markup `{imitation:…}`) and from
synthetic DSP placeholders. A free licence is **not** rights clearance: gate G4 stays open, nothing is released.

## Owner listening decisions (07-C export, sha256 `dd3f0020…`, bound to the exact delivery file)

| Animal | File | Decision | Licence | Author | Source | Obligations |
|---|---|---|---|---|---|---|
| chat | chat-c3 | **accepted** | CC0 | Tsester | Commons « 2015-11-24.νιαούρισμα.Νιάου.noise_reduced.flac » | none |
| poule | poule-c1 | **accepted** | Public domain | alys | Commons « Hen_announcing_shes_lain_an_egg.ogg » | none |
| poussin | poussin-c1 | **accepted** | CC0 | Md. Tahmid Hossain | Commons « মুরগির বাচ্চার ডাক.oga » | none |
| coq | coq-c2 | **accepted** | **CC BY-SA 4.0** | Filo gèn' | Commons « Young_rooster_crowing.ogg » | attribution required; our trimmed/normalized derivative must be shared under CC BY-SA 4.0 |
| chat | chat-c1 | refused | CC0 | freemaster2 | Commons « Meow_of_a_Siamese_cat_-_freemaster2.wav » | — |
| chat | chat-c2 | refused | CC0 | George Miquilena | Commons « Maullido_de_gata_hembra_joven.ogg » | — |
| poule | poule-c2 | refused | Public domain | alys | Commons « Chickens_demanding_food.ogg » | — |
| poule | poule-c3 | refused | Public domain | alys | Commons « Hens_leaving_coop.ogg » | — |
| coq | coq-c1 | refused | Public domain | alys | Commons « Small_rooster_crowing.ogg » | — |

Full SHA-256 (original, master, delivery) per file: `decisions-ledger.json` and `tools/audio-prep/config/real-sounds.json`
(schema `/2`, `accepted` / `refused` per sound). An acceptance applies only to that delivery file.

## Still missing: chien, chèvre, serpent, oiseau (no owner decision yet)

New 07-D candidates downloaded from Wikimedia Commons via the API (maxlag, 3 s spacing, Retry-After respected;
Commons SHA-1 matched; originals untouched; log `<EV>/real-sounds/commons-search-07d.log`, exit 0). **Not listened to by
the agent**; suitability is from the page metadata only.

| Id | Licence | Author | Page | Status |
|---|---|---|---|---|
| R07D-chien-d2 | CC BY 2.5 (attribution) | Neumann C, Agil M, Widdig A, Engelhardt A | https://commons.wikimedia.org/wiki/File:Personality-of-Wild-Male-Crested-Macaques-(Macaca-nigra)-pone.0069383.s001.oga | on the page, to decide; a single bark (PLOS ONE study stimulus) |
| R07D-chien-d3 | CC BY-SA 4.0 | Armartinell | https://commons.wikimedia.org/wiki/File:Perro_feliz.ogg | on the page, to decide; « happy dog », may be whines rather than barks |
| chien-d1 | Public domain | soerena | https://commons.wikimedia.org/wiki/File:Dog.ogg | **excluded** (tags: licking, shaking, tail-thumping, yawning; no bark) |

07-C candidates still undecided are shown again on the page (chien-1, chien-2, chèvre-1, oiseau-1/2/c1/c2). No new
goat or snake recording with a free licence was found on Commons; « serpent » (hiss) has no candidate.

### Manual download list (`<EV>/real-sounds/manual-download-list.json`, 18 entries)

Sites that need a browser step are **not automated** (no bypass). 11 entries carried from 07-C (Freesound needs a login;
Pixabay pages) plus 7 BigSoundBank pages by Joseph SARDIN whose pages state CC0 and free download without an account, but
whose download form has an antibot step (honeypot, nonce, Cloudflare script):

- chèvre: https://bigsoundbank.com/bleating-goat-1-s0279.html · https://bigsoundbank.com/bleating-goat-2-s0280.html ·
  https://bigsoundbank.com/dwarf-goat-bleating-s0880.html · https://bigsoundbank.com/goat-1-s1380.html
- chien: https://bigsoundbank.com/barking-dog-s0916.html · https://bigsoundbank.com/small-dog-barking-s0612.html ·
  https://bigsoundbank.com/barking-dog-2-s2954.html

(URLs taken from the BigSoundBank search pages read on 2026-12-09; a plain HTTP client now gets 403 from Cloudflare. The owner opens each page in a browser, confirms the licence shown, downloads the WAV.)
Import: save files under the `requiredFilename` in `<EV>/real-sounds/manual-inbox/`, then
`python3 -I tools/audio-prep/teka_audio/import_manual_sounds.py --phase 07d [--dry-run]` (copies into
`originals/<id>/` with `source.json`, never overwrites), then rebuild the page
(`tools/audio-prep/run-docker.sh <EV> python -m teka_audio.package_d`).

## Recordings of a person

None. `LISTE-ENREGISTREMENTS-ET-CONSENTEMENT.md` (list + consent template) kept; **no consent exists**.
