# Real animal sounds 07-D.1: new candidates, licences, evidence (2026-12-09)

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07d1/audio/real-sounds/` (`<RS>`): originals in
`originals/<id>/` with `source.json` (licence as stated, author, page, description, source checksum = ours), download
log `fetch-d1.log` + `fetch-d1-exit.txt` (exit 0, all 7 source SHA-1 matched), script
`tools/audio-prep/teka_audio/fetch_real_sounds_d1.py`. Only sources with a plain download (no login, form or antibot):
Wikimedia Commons and the Internet Archive. **No agent listened**; « real vs imitation » comes from the source metadata.
A free licence is not rights clearance (G4 open). Owner selections (chat-c3, poule-c1, poussin-c1, coq-c2) and refusals
(chat-c1, chat-c2, poule-c2, poule-c3, coq-c1) unchanged; the 07-C/07-D undecided candidates stay on the page.

## New candidates (on the 07-D.1 page, « nouveau 07-D.1 »)

| Id | Animal | Licence | Author / source | Real, not imitation: evidence (metadata) | Note |
|---|---|---|---|---|---|
| chien-e1 | dog | CC0 (creator) | Nicholas A. Judy, IA « The Designer’s Choice UCS Collection – ANIMALS » https://archive.org/details/Designers-Choice-Collection-Animals | file « Samsung Galaxy Smartphone, CU_Large Dog, Barking »; WAV bext: « A large dog barking. », Nicholas Judy, 2023-09-25; the collection labels its imitations explicitly (« Snake Hiss, Simulated, Vocal ») | 4.6 s; tone unknown |
| chien-e2 | dog | CC0 (creator) | same collection | « Jasper Barking, Yipping » (Jasper = the dog; also « Jasper Panting/Whimper »); WAV: « A dog barking and yipping. » | 8.8 s, small dog |
| chien-e3 | dog | CC BY-SA 4.0 | Armartinell, Commons « Perro ladrando.ogg » | own work 2020-07-03, « Perro mediano ladrando y bufando al interior de una casa » | indoor |
| chien-e4 | dog | CC BY-SA 4.0 | Dr. Nono YesMaybe, Commons « Dog barking.webm » | own work 2019-12-02, « A dog barking. » | |
| chien-e5 | dog | CC BY-SA 4.0 | MichaeltheFox8621, Commons « Rottweiler Barking.oga » | own work 2018-09-06, « A medium rottweiler barking at the field. » | may be too aggressive for the spec |
| chevre-e1 | goat | CC BY-SA 3.0 | Frank Schulte, radio aporee via IA https://archive.org/details/aporee_11915_13992 | field recording 2011-09-17: « A group of goats … bleating and eating grass … passing traffic » | 3 min soundscape; page plays a 3 s excerpt chosen by an energy script (127.75–130.75 s), NOT by ear |
| serpent-e1 | snake | Public domain (US FWS) | Commons « Rattlesnake.ogg » ({{PD-USGov-FWS}}) | USFWS recording « Rattlesnake sound » | a RATTLE, not a hiss: does not match « serpent qui siffle »; offered for the owner’s decision only |

Processing for the page (same as 07-D): mono 48 kHz, trim or excerpt, cap 4 s, fades, one static gain to −23 LUFS,
no EQ/compression; original untouched; master + delivery hashes in `<EV>/package-manifest.json` and the page.
CC BY-SA files: attribution + our trimmed derivative under the same licence.

## Looked at and excluded (no download)

- « Snake Hiss, Simulated, Vocal » (Designer’s Choice): **human imitation** by its own title. « Pig … Human Imitation »: same.
- Commons « Alligatorhiss.ogg » (USFWS, PD): alligator, not a snake. NPS sound gallery and Yellowstone sound library
  (public domain): no snake or goat recording; their bird pages embed audio without a direct file (not needed: bird has
  4 candidates incl. CC0 « Joseph Sardin – Passer domesticus tschilp call »).
- Commons « Bark Huayra.ogg » (CC BY-SA 3.0, redpanal): description « sonido bark » only; a desktop sound set; cannot
  tell whether it is a real dog.
- Commons « Jem howls.ogg », Designer’s Choice wolf/coyote: howls, not barks. Designer’s Choice « Aggressive Dog Barks,
  Snarls »: aggressive (spec: non-aggressive).
- IA « Scottish Terrier Puppies Playing and Barking »: cut from a 1952 film soundtrack (possible foley).
- IA D. D. Teoli Jr. « Dog Barking » items (PD Mark): tagged « foley » as well as « field recording »: ambiguous.
- IA radio aporee « goats and dogs – alentejo » (Carlos Santos, PD Mark): goat **bells** and dogs, no bleat stated.
- IA search for snake hiss: only items with no licence or music; none usable.
- BBC Sound Effects: not free for this use (not considered). Freesound: login required (stays on the manual list).

## Manual list (`<RS>/manual-download-list.json`, 21 entries)

18 entries carried from 07-D (Freesound login; Pixabay pages; BigSoundBank CC0 pages behind an antibot download form,
incl. 4 goat and 3 dog) + 3 new:
- IA « Red Library: Animals Farm » R01-36 « Goats Bleating » and R01-43 (sheep and goats): CC0 stated by the archive item
  for USC/Sunset Editorial studio effects, not by an identified rights holder → **not downloaded**, owner/rights decision.
- IA radio aporee, Felix Blume « Dog barking in the hills of Valparaiso » (PD Mark): free, not downloaded to keep the
  set small; add if the dog candidates are refused.
Import after a manual download: `teka_audio/import_manual_sounds.py` (07-D procedure), then rebuild with
`run-docker.sh <EV> python -m teka_audio.package_d1`.

Still missing after 07-D.1: a free, real **snake hiss** (none found without login), a goat recording with a single
clear bleat (best leads: BigSoundBank pages, manual).
