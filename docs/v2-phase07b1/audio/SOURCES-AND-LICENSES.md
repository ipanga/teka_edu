# Real-sound sources and licences (Phase 07-B.1)

Downloaded 2026-12-08 by an agent (generic user agent, no account, no payment). Originals are stored **unmodified and
append-only** under `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/audio/real-sounds/originals/<sound>-<n>/`
with a `source.json` each (page, direct URL, author, licence, licence URL, attribution string, download time, sha256,
Wikimedia sha1 cross-check — all matched). Search log: `…/real-sounds/SEARCH-LOG.md`. File names of the originals end
with the `?utm_…` query that the Commons API appends (kept as downloaded; quote paths in the shell).

**A free licence is not rights clearance.** Gate G4 stays open: the owner confirms each file (licence, attribution
wording, suitability). CC BY-SA files are share-alike: any edited version (trim, level) must carry the same licence
and the attribution. Nothing was listened to by the agent: bark count, tone and quality are unchecked.

| Dir | Sound | Original sha256 | Licence | Author | Attribution (to show if used) | Source page | Delivery candidate sha256 (48 kHz/16-bit, -23 LUFS) | Master sha256 (48 kHz/24-bit) |
|---|---|---|---|---|---|---|---|---|
| chevre-1 | goat herd, 42.8 s (first 4 s used) | `7fadfd47cff33fad6feb71f13d8076b50828919468e2c204bc2b428c9a93280e` | Public domain (pdsounds.org release) | stephan | not required; courtesy: "Herd of goats bleating.ogg" by stephan, Public domain, via Wikimedia Commons | https://commons.wikimedia.org/wiki/File:Herd_of_goats_bleating.ogg | `1abe5f2049ad2e00…` | `f25788c8ab88fd2d…` |
| chien-1 | dog barking, 2.6 s | `e4438897b68360e54c9e9319a8aea14a78527f022c2b78086f4b2348c03b2fa1` | CC BY-SA 3.0 | Amada44 | "Barking of a dog.ogg" by Amada44, CC BY-SA 3.0, via Wikimedia Commons | https://commons.wikimedia.org/wiki/File:Barking_of_a_dog.ogg | `63d61ff5e94da21f…` | `8ae9b7d42957ac2f…` |
| chien-2 | dog barking, 4.0 s | `d4e62e278cc0d7c9e502b7cb0041cdffb2b2dde31f1dba1016bb9f3866c03c27` | CC BY-SA 3.0 | Amada44 | "Barking of a dog 2.ogg" by Amada44, CC BY-SA 3.0, via Wikimedia Commons | https://commons.wikimedia.org/wiki/File:Barking_of_a_dog_2.ogg | `f40f2173e2771ea2…` | `28cc294b6d41d3fc…` |
| oiseau-1 | house sparrow call, 6.2 s (first 4 s) | `7f26490caf1febcd3d5143b8bfa4a6b905fc232a9ec55823409578c3106458b0` | CC0 1.0 | Joseph Sardin | not required; courtesy: "Joseph Sardin - Passer domesticus tschilp call.oga" by Joseph Sardin, CC0, via Wikimedia Commons | https://commons.wikimedia.org/wiki/File:Joseph_Sardin_-_Passer_domesticus_tschilp_call.oga | `be2026619d63cc6d…` | `669775804638f4f7…` |
| oiseau-2 | sparrows, 80 s (first 4 s) | `74f591baa25754a2dd0207eab4af3e965e8c26a3bc07812a1a425e0fe95600b9` | CC BY-SA 4.0 | Karlunun | "Passer domesticus Dortmund Germany 20210103 1447.ogg" by Karlunun, CC BY-SA 4.0, via Wikimedia Commons | https://commons.wikimedia.org/wiki/File:Passer_domesticus_Dortmund_Germany_20210103_1447.ogg | `98a82955a6d9623c…` | `565345435b88ef0c…` |
| serpent-1 | **excluded**: generated white noise (« White_noise.ogg », public domain), not a snake | `dde19c997f1f74536f186a8a9f725947363a6af0c36f81089879ee7191460540` | Public domain | Omegatron | — | https://commons.wikimedia.org/wiki/File:White_noise.ogg | — | — |

Full delivery/master hashes and processing: `…/phase07b1/audio/real-sounds/real-sounds.json` and
`…/phase07b1/audio/package-manifest.json` (`realSounds`). Processing: FFmpeg decode → mono 48 kHz; trim at -50 dB
relative (50/150 ms margins); cap 4 s with a 200 ms fade (so chevre-1 and oiseau-2 are the first 4 s, not a chosen
best excerpt); one static gain to -23 LUFS, true peak ≤ -1.5 dBTP; no EQ or compression.

## Pixabay (owner's suggestion): blocked for automated download (HTTP 403, Cloudflare); not circumvented

Pixabay Content License — check each page before downloading by hand (some entries may be AI-generated). If the owner
downloads one, put it in a new `originals/<sound>-<n>/` folder with a `source.json` (page URL, author, licence text as
shown, date) and rebuild the package: the builder picks it up and normalizes it.

- Serpent: https://pixabay.com/sound-effects/nature-snake-hissing-6092/ · https://pixabay.com/sound-effects/nature-snake-hissing-high-quality-240154/ · https://pixabay.com/sound-effects/film-special-effects-snake-hiss-95241/ · https://pixabay.com/sound-effects/nature-snake-hissing-sound-natural-sfx-253792/
- Chèvre (a single bleat): https://pixabay.com/sound-effects/nature-goat-baa-390303/ · https://pixabay.com/sound-effects/nature-goat-noise-192570/ · https://pixabay.com/sound-effects/nature-goat-kid-bleating-390290/ · https://pixabay.com/sound-effects/nature-happy-goat-6463/
- Chien: https://pixabay.com/sound-effects/film-special-effects-friendly-small-dog-bark-1-535470/ · https://pixabay.com/sound-effects/film-special-effects-friendly-small-dog-bark-2-535476/ · https://pixabay.com/sound-effects/nature-free-dog-bark-sound-427412/
- Oiseau: https://pixabay.com/sound-effects/nature-bird-chirp-485390/ · https://pixabay.com/sound-effects/nature-bird-chirping-482865/ · https://pixabay.com/sound-effects/nature-bird-chirp-597465/
- Freesound pages shown as CC0 by the search filter (download needs a free login; re-check the licence on the page):
  snake https://freesound.org/people/Zeval34/sounds/578483/ · https://freesound.org/people/bowlingballout/sounds/678971/ ;
  goat https://freesound.org/people/satoristudios3/sounds/677218/ · https://freesound.org/people/saha213131/sounds/691476/

These page lists come from the agent's web search (titles and licences as listed by the sites; not verified page by page).
