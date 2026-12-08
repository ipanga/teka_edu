# Real animal sounds: candidates, licences and manual downloads (Phase 07-C)

Only genuine animal recordings (no imitation, no synthesis, no AI). Originals are kept **untouched and append-only** under
`teka_edu-evidence/<phase>/audio/real-sounds/originals/<dir>/` with a `source.json` (page, licence, licence template seen,
author, Commons SHA-1 cross-check, sha256). Normalized derivatives are separate (`phase07c/audio/real-sounds/{masters,delivery}/`,
48 kHz; master 24-bit, delivery 16-bit, -23 LUFS, true peak <= -1.5 dBTP; trim at -50 dB relative, files longer than 4 s are
the **first 4 s** with a 200 ms fade, not a chosen best excerpt). **No agent listened to any file**: suitability comes from page
metadata. A free licence is not rights clearance (G4 open): the owner confirms licence, attribution wording and suitability per
file. CC BY-SA files are share-alike: an edited version carries the same licence and the attribution.

Package build `bdbc77962ed955c3` (`phase07c/audio/package-manifest.json`, field `realSounds`). Search logs:
`phase07c/audio/real-sounds/SEARCH-LOG-07C.md`, `phase07b1/audio/real-sounds/SEARCH-LOG.md`.

| Dir | Sound | Licence | Author | Delivery length | Original sha256 | Delivery sha256 | Source page | Attribution |
|---|---|---|---|---:|---|---|---|---|
| phase07b1/chevre-1 | chevre | Public domain | stephan | 4.0 s | `7fadfd47cff33fad…` | `1abe5f2049ad2e00…` | https://commons.wikimedia.org/wiki/File:Herd_of_goats_bleating.ogg | "Herd of goats bleating.ogg" by stephan, Public domain, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Herd_of_goats_bleating.ogg) |
| phase07b1/chien-1 | chien | CC BY-SA 3.0 | Amada44 | 2.6 s | `e4438897b68360e5…` | `63d61ff5e94da21f…` | https://commons.wikimedia.org/wiki/File:Barking_of_a_dog.ogg | "Barking of a dog.ogg" by Amada44, CC BY-SA 3.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Barking_of_a_dog.ogg) |
| phase07b1/chien-2 | chien | CC BY-SA 3.0 | Amada44 | 4.0 s | `d4e62e278cc0d7c9…` | `f40f2173e2771ea2…` | https://commons.wikimedia.org/wiki/File:Barking_of_a_dog_2.ogg | "Barking of a dog 2.ogg" by Amada44, CC BY-SA 3.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Barking_of_a_dog_2.ogg) |
| phase07b1/oiseau-1 | oiseau | CC0 | Joseph Sardin | 4.0 s | `7f26490caf1febcd…` | `be2026619d63cc6d…` | https://commons.wikimedia.org/wiki/File:Joseph_Sardin_-_Passer_domesticus_tschilp_call.oga | "Joseph Sardin - Passer domesticus tschilp call.oga" by Joseph Sardin, CC0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Joseph_Sardin_-_Passer_domesticus_tschilp_call.oga) |
| phase07b1/oiseau-2 | oiseau | CC BY-SA 4.0 | Karlunun | 4.0 s | `74f591baa25754a2…` | `98a82955a6d9623c…` | https://commons.wikimedia.org/wiki/File:Passer_domesticus_Dortmund_Germany_20210103_1447.ogg | "Passer domesticus Dortmund Germany 20210103 1447.ogg" by Karlunun, CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Passer_domesticus_Dortmund_Germany_20210103_1447.ogg) |
| phase07b1/serpent-1 | — | — | — | — | — | — | — | **excluded**: generated white noise (Commons « White_noise.ogg »), not a snake: never offered as a real sound |
| phase07c/chat-c1 | chat | CC0 | freemaster2 | 1.4 s | `c5ae80383913b599…` | `383d1eca49ce5e63…` | https://commons.wikimedia.org/wiki/File%3AMeow_of_a_Siamese_cat_-_freemaster2.wav | "Meow of a Siamese cat - freemaster2.wav" by freemaster2, CC0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File%3AMeow_of_a_Siamese_cat_-_freemaster2.wav) |
| phase07c/chat-c2 | chat | CC0 | George Miquilena | 1.2 s | `dfe040906e879e92…` | `d9eaf5a94924835f…` | https://commons.wikimedia.org/wiki/File%3AMaullido_de_gata_hembra_joven.ogg | "Maullido de gata hembra joven.ogg" by George Miquilena, CC0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File%3AMaullido_de_gata_hembra_joven.ogg) |
| phase07c/chat-c3 | chat | CC0 | Tsester | 1.0 s | `5672d956e6eee58e…` | `17d7021c8a5bd770…` | https://commons.wikimedia.org/wiki/File%3A2015-11-24.%CE%BD%CE%B9%CE%B1%CE%BF%CF%8D%CF%81%CE%B9%CF%83%CE%BC%CE%B1.%CE%9D%CE%B9%CE%AC%CE%BF%CF%85.noise_reduced.flac | "2015-11-24.νιαούρισμα.Νιάου.noise reduced.flac" by Tsester, CC0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File%3A2015-11-24.%CE%BD%CE%B9%CE%B1%CE%BF%CF%8D%CF%81%CE%B9%CF%83%CE%BC%CE%B1.%CE%9D%CE%B9%CE%AC%CE%BF%CF%85.noise_reduced.flac) |
| phase07c/coq-c1 | coq | Public domain | alys | 4.0 s | `75deb3499d5af623…` | `ef99b05cf61f2c12…` | https://commons.wikimedia.org/wiki/File%3ASmall_rooster_crowing.ogg | "Small rooster crowing.ogg" by alys, Public domain, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File%3ASmall_rooster_crowing.ogg) |
| phase07c/coq-c2 | coq | CC BY-SA 4.0 | Filo gèn' | 2.3 s | `e17a57aeb9238d94…` | `39a408da2310f2c2…` | https://commons.wikimedia.org/wiki/File%3AYoung_rooster_crowing.ogg | "Young rooster crowing.ogg" by Filo gèn', CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File%3AYoung_rooster_crowing.ogg) |
| phase07c/oiseau-c1 | oiseau | Public domain | Oona Räisänen (Mysid) | 4.0 s | `d15e63356b66acce…` | `59a59bf542ab076a…` | https://commons.wikimedia.org/wiki/File%3APasser_domesticus.ogg | "Passer domesticus.ogg" by Oona Räisänen (Mysid), Public domain, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File%3APasser_domesticus.ogg) |
| phase07c/oiseau-c2 | oiseau | Public domain | Gypsypkd | 4.0 s | `74be92d234318a9d…` | `d905cfbb1d1dda75…` | https://commons.wikimedia.org/wiki/File%3AHouse_Sparrow.ogg | "House Sparrow.ogg" by Gypsypkd, Public domain, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File%3AHouse_Sparrow.ogg) |
| phase07c/poule-c1 | poule | Public domain | alys | 4.0 s | `ee35b6771854d44d…` | `e0ac6761b2139854…` | https://commons.wikimedia.org/wiki/File%3AHen_announcing_shes_lain_an_egg.ogg | "Hen announcing shes lain an egg.ogg" by alys, Public domain, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File%3AHen_announcing_shes_lain_an_egg.ogg) |
| phase07c/poule-c2 | poule | Public domain | alys | 4.0 s | `b0c9871c29161df1…` | `12fc7c7b3b7d1539…` | https://commons.wikimedia.org/wiki/File%3AChickens_demanding_food.ogg | "Chickens demanding food.ogg" by alys, Public domain, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File%3AChickens_demanding_food.ogg) |
| phase07c/poule-c3 | poule | Public domain | alys | 4.0 s | `32f2c45210a99c57…` | `2edd51a9a5d33549…` | https://commons.wikimedia.org/wiki/File%3AHens_leaving_coop.ogg | "Hens leaving coop.ogg" by alys, Public domain, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File%3AHens_leaving_coop.ogg) |
| phase07c/poussin-c1 | poussin | CC0 | Md. Tahmid Hossain | 4.0 s | `7ff4f4247253328c…` | `126e64991afbdf6a…` | https://commons.wikimedia.org/wiki/File%3A%E0%A6%AE%E0%A7%81%E0%A6%B0%E0%A6%97%E0%A6%BF%E0%A6%B0_%E0%A6%AC%E0%A6%BE%E0%A6%9A%E0%A7%8D%E0%A6%9A%E0%A6%BE%E0%A6%B0_%E0%A6%A1%E0%A6%BE%E0%A6%95.oga | "মুরগির বাচ্চার ডাক.oga" by Md. Tahmid Hossain, CC0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File%3A%E0%A6%AE%E0%A7%81%E0%A6%B0%E0%A6%97%E0%A6%BF%E0%A6%B0_%E0%A6%AC%E0%A6%BE%E0%A6%9A%E0%A7%8D%E0%A6%9A%E0%A6%BE%E0%A6%B0_%E0%A6%A1%E0%A6%BE%E0%A6%95.oga) |

Not found as a free genuine recording on Wikimedia Commons: **serpent** (snake hiss), a **single goat bleat**, a **CC0/PD dog bark**.

## Manual download list (Freesound needs a login, Pixabay refuses automation: not bypassed, no account created)

Put each file, as downloaded and unrenamed except for the required name, in
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/audio/real-sounds/manual-inbox/`, then run (from the worktree):

```sh
python3 -I tools/audio-prep/teka_audio/import_manual_sounds.py          # hashes, copies to originals/<animal>-m<n>/ with source.json
tools/audio-prep/run-docker.sh /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/audio python -m teka_audio.package_c   # rebuild the page
```

| Animal | Site | Page | Title | Licence (as shown) | Verified on page by agent | Required file name | Notes |
|---|---|---|---|---|---|---|---|
| serpent | freesound | https://freesound.org/people/schreibsel/sounds/540162/ | Snake hissing.mp3 | Creative Commons 0 | yes | `serpent-m1__freesound-540162.mp3` | Description only « A snake hissing. »: real snake NOT confirmed; listen before use. |
| serpent | freesound | https://freesound.org/people/Zeval34/sounds/578483/ | Hisss.m4a | Creative Commons 0 | yes | `serpent-m2__freesound-578483.m4a` | No description; tags animal, hiss, horror, monster, snake: may be a produced effect, real snake NOT confirmed. |
| serpent | pixabay | https://pixabay.com/sound-effects/nature-snake-hissing-6092/ | Snake hissing | Pixabay Content License (to verify by hand) | no | `serpent-m3__pixabay-6092.mp3` | Listing only; check the page says it is a real recording (not AI / not vocal). |
| serpent | pixabay | https://pixabay.com/sound-effects/nature-snake-hissing-high-quality-240154/ | Snake Hissing High Quality | Pixabay Content License (to verify by hand) | no | `serpent-m4__pixabay-240154.mp3` | Listing only; verify realness and licence on the page. |
| chevre | freesound | https://freesound.org/people/satoristudios3/sounds/677218/ | mini Goat Baa | Creative Commons 0 | yes | `chevre-m1__freesound-677218.mp3` | Real mini goat « pensively baaing »; a bell on the collar may be audible. Single short bleat: closest to the spec. |
| chevre | freesound | https://freesound.org/people/Kinoton/sounds/581240/ | Single Goat Bleating 2x | Creative Commons 0 (search filter; re-check on page) | no | `chevre-m2__freesound-581240.wav` | Long file: one bleat to be excerpted. |
| chevre | freesound | https://freesound.org/people/jsbarrett/sounds/200333/ | Baby goat bleating | Creative Commons 0 (search filter; re-check on page) | no | `chevre-m3__freesound-200333.wav` | Kid bleats; excerpt needed. |
| chevre | pixabay | https://pixabay.com/sound-effects/nature-goat-baa-390303/ | Goat Baa | Pixabay Content License (to verify by hand) | no | `chevre-m4__pixabay-390303.mp3` | Listing only; single bleat per title. |
| chien | freesound | https://freesound.org/people/qubodup/sounds/827323/ | Short Dog Bark | Creative Commons 0 | yes | `chien-m1__freesound-827323.wav` | One 0.25 s bark of a Malinois on command: real and CC0, but one bark only (spec: two friendly barks); could be doubled by editing. |
| chien | pixabay | https://pixabay.com/sound-effects/film-special-effects-friendly-small-dog-bark-1-535470/ | Friendly Small dog bark (1) | Pixabay Content License (to verify by hand) | no | `chien-m2__pixabay-535470.mp3` | Listing only; « friendly » per title; verify not AI-generated. |
| chien | pixabay | https://pixabay.com/sound-effects/film-special-effects-friendly-small-dog-bark-2-535476/ | Friendly Small dog bark (2) | Pixabay Content License (to verify by hand) | no | `chien-m3__pixabay-535476.mp3` | Listing only. |

The file extension in the required name is the format the page offers; if the downloaded file has another extension, keep
the name and change only the extension in `manual-download-list.json` before importing (the script matches exact names).
