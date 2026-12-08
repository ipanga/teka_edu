# TD-5 delivery format evaluation (Phase 07-B.1) — provisional, pending listening

**Rule kept:** lossless masters stay the source of truth (Piper narration: 22.05 kHz / 16-bit WAV as rendered;
real sounds: 48 kHz / 24-bit WAV master; DSP stand-ins: 48 kHz / 16-bit WAV). Renditions are derived, content-addressed,
append-only (`<EVIDENCE>/phase07b1/audio/formats/<sha256>.<ext>`); nothing existing was overwritten.

Tools: FFmpeg 7.1.6 (Debian package inside the offline toolbox image `teka-audio-prep:07b`; libmp3lame, libopus,
native FLAC encoder). Nothing was installed on the host. Encoder arguments and the FFmpeg version string are in
`<EVIDENCE>/phase07b1/audio/format-eval/format-measurements.json` (per rendition: sha256, bytes, encoder args).

Set (6 items): speech PS (I-PS-INTRO 07-B.1), MS (I-MS-POS), GS (I-GS-INTRO), minimal pairs (E-PAIN), phoneme
(G-S-DIAG = DSP [s:] 48 kHz), real sound (dog bark, chien-1, 48 kHz).

## Sizes and objective indicators (FFmpeg, in the container)

SNR and LSD (log-spectral distance, 1,024-sample frames, frames above -60 dB) after cross-correlation alignment to the
master. Indicators only: SNR is meaningless for noise-like sounds (the DSP [s:], Opus noise filling), and LSD is
dominated by the MP3 encoder's low-pass (LAME cuts the top band at 64 kbit/s), which is exactly what matters for [s] and
[ʃ]. They never replace listening.

| Item | Master | Rendition | kB | kbit/s | % of WAV | SNR dB | LSD dB | ffmpeg decode ms |
|---|---|---|---:|---:|---:|---:|---:|---:|
| I-PS-INTRO | 22050 Hz, 12.2 s, 535 kB | WAV (master) | 536 | 352 | 100 | — | — | — |
| | | flac | 265.3 | 174.7 | 49.5 | lossless | 0.0 | 51 |
| | | mp3-64k | 98.0 | 64.5 | 18.3 | 21.3 | 17.95 | 54 |
| | | mp3-vbr-q5 | 60.5 | 39.8 | 11.3 | 21.2 | 20.65 | 53 |
| | | opus-32k-webm | 47.3 | 31.1 | 8.8 | 18.0 | 7.07 | 69 |
| | | opus-32k-ogg | 44.2 | 29.1 | 8.2 | 18.0 | 7.07 | 70 |
| | | opus-24k-ogg | 33.3 | 21.9 | 6.2 | 15.9 | 7.67 | 70 |
| I-MS-POS | 22050 Hz, 4.3 s, 191 kB | WAV (master) | 191 | 352 | 100 | — | — | — |
| | | flac | 94.3 | 174.0 | 49.3 | lossless | 0.0 | 47 |
| | | mp3-64k | 35.5 | 65.6 | 18.6 | 20.6 | 17.58 | 48 |
| | | mp3-vbr-q5 | 21.4 | 39.4 | 11.2 | 20.7 | 20.72 | 48 |
| | | opus-32k-webm | 16.9 | 31.1 | 8.8 | 18.9 | 7.03 | 53 |
| | | opus-32k-ogg | 15.6 | 28.7 | 8.1 | 18.9 | 7.03 | 54 |
| | | opus-24k-ogg | 11.8 | 21.8 | 6.2 | 16.4 | 7.72 | 54 |
| I-GS-INTRO | 22050 Hz, 11.5 s, 505 kB | WAV (master) | 506 | 352 | 100 | — | — | — |
| | | flac | 257.0 | 179.4 | 50.8 | lossless | 0.0 | 49 |
| | | mp3-64k | 92.4 | 64.5 | 18.3 | 18.7 | 18.1 | 52 |
| | | mp3-vbr-q5 | 57.6 | 40.2 | 11.4 | 18.1 | 21.47 | 50 |
| | | opus-32k-webm | 44.9 | 31.3 | 8.9 | 15.5 | 7.08 | 70 |
| | | opus-32k-ogg | 41.9 | 29.2 | 8.3 | 15.5 | 7.08 | 68 |
| | | opus-24k-ogg | 31.6 | 22.0 | 6.2 | 13.4 | 7.72 | 69 |
| E-PAIN | 22050 Hz, 3.6 s, 158 kB | WAV (master) | 158 | 352 | 100 | — | — | — |
| | | flac | 53.6 | 119.7 | 33.9 | lossless | 0.0 | 47 |
| | | mp3-64k | 29.5 | 65.8 | 18.7 | 25.0 | 16.82 | 47 |
| | | mp3-vbr-q5 | 13.0 | 29.0 | 8.2 | 28.5 | 23.49 | 48 |
| | | opus-32k-webm | 12.6 | 28.2 | 8.0 | 20.3 | 6.8 | 50 |
| | | opus-32k-ogg | 11.5 | 25.6 | 7.3 | 20.3 | 6.8 | 51 |
| | | opus-24k-ogg | 8.7 | 19.4 | 5.5 | 18.9 | 7.75 | 52 |
| G-S-DIAG | 48000 Hz, 1.3 s, 124 kB | WAV (master) | 125 | 768 | 100 | — | — | — |
| | | flac | 72.9 | 448.3 | 58.4 | lossless | 0.0 | 47 |
| | | mp3-64k | 11.0 | 67.5 | 8.8 | 10.6 | 31.15 | 83 |
| | | mp3-vbr-q5 | 11.5 | 71.0 | 9.2 | 14.1 | 32.65 | 84 |
| | | opus-32k-webm | 5.9 | 36.3 | 4.7 | 5.4 | 20.89 | 79 |
| | | opus-32k-ogg | 5.3 | 32.4 | 4.2 | 5.4 | 20.89 | 103 |
| | | opus-24k-ogg | 4.0 | 24.8 | 3.2 | 3.9 | 20.92 | 87 |
| H-CARD-CHIEN | 48000 Hz, 2.6 s, 250 kB | WAV (master) | 251 | 768 | 100 | — | — | — |
| | | flac | 107.1 | 328.4 | 42.7 | lossless | 0.0 | 100 |
| | | mp3-64k | 21.3 | 65.4 | 8.5 | 23.1 | 34.49 | 82 |
| | | mp3-vbr-q5 | 24.1 | 73.8 | 9.6 | 28.8 | 33.98 | 110 |
| | | opus-32k-webm | 11.2 | 34.2 | 4.5 | 21.1 | 19.28 | 91 |
| | | opus-32k-ogg | 10.2 | 31.4 | 4.1 | 21.1 | 19.28 | 62 |
| | | opus-24k-ogg | 7.6 | 23.3 | 3.0 | 19.6 | 19.39 | 52 |


## Browser support, decode time, playback start (measured locally)

Playwright, local server 127.0.0.1:4398, cache disabled for playback, muted autoplay; decode = Web Audio `decodeAudioData` on the fetched bytes (median of 5); start latency = new `Audio()` from `src` assignment to the `playing` event (median of 3). Evidence: `<EVIDENCE>/phase07b1/audio/checks/brave-r2/check-results-chromium.json`, `checks/webkit-r2/check-results-webkit.json`.

| Variant | canPlayType Brave 158.0.8127.108 | canPlayType Playwright WebKit 27.2 | Brave decode ms (median of items) | WebKit decode ms | Brave start latency ms | WebKit start latency ms |
|---|---|---|---:|---:|---:|---:|
| wav | maybe | maybe | 2.7 | 2.0 | 4.9 | 112 |
| flac | probably | maybe | 2.2 | 4.0 | 3.9 | 86 |
| mp3-64k | probably | maybe | 2.7 | 3.5 | 3.2 | 92 |
| mp3-vbr-q5 | probably | maybe | 2.5 | 3.5 | 3.4 | 90 |
| opus-32k-webm | probably | probably | 4.6 | 7.0 | 3.9 | 170 |
| opus-32k-ogg | probably | probably | 4.5 | 8.0 | 4.5 | 90 |
| opus-24k-ogg | probably | probably | 4.3 | 8.0 | 4.0 | 132 |

## Caveats (honest limits)

- **Brave** = the real browser (Chromium 158 engine). **WebKit** = the Playwright WebKit build on macOS, **not Safari
  and not iOS**. Real Safari / iPhone / iPad were not tested. Known platform facts to verify on devices (not verified
  here): Safari supports Opus in WebM/CAF on recent macOS/iOS; Ogg Opus support arrived later and older iOS versions
  (before 17) do not play Ogg Opus at all; MP3 and WAV play everywhere. **Firefox** could not be measured: the
  Playwright Firefox build exits at launch on this machine ("Could not find profile folder", log
  `checks/firefox-check.log`); not run.
- Latencies are local-disk numbers; on a phone over a network, size dominates (the 4.3 s MS clip I-MS-POS: WAV 191 kB, Opus 32k WebM 17 kB, MP3 64k 36 kB).
- WebKit's WAV start latency (≈ 110 ms) vs Brave (≈ 5 ms) shows engine differences, not codec costs.

## Blind listening comparison

Section « Z » of the review page: per item three versions X/Y/Z in a hidden order — WAV master, MP3 64 kbit/s,
Opus 32 kbit/s (Ogg) — each **decoded back to WAV** so the file name/type does not reveal the codec. The key is
`<EVIDENCE>/phase07b1/audio/format-eval/blind-key.json` (not served). Questions: difference heard (none / slight /
clear), preferred version, comment. To be done by the owner and an educator, with headphones and on a phone speaker.

## Provisional recommendation (pending that listening)

1. Keep WAV (or FLAC, −50 % size, lossless) masters in the media store; never deliver from a lossy file as a master.
2. Delivery candidate: **Opus ≈ 32 kbit/s** (≈ 9 % of WAV; best objective indicators of the lossy set, keeps the
   [s]/[ʃ] band) **with an MP3 64 kbit/s fallback** for browsers/devices without Opus (older iOS). MP3 64 kbit/s at
   22.05 kHz low-passes the sibilant band: must be judged on the phoneme items before any adoption.
3. Container: WebM for Opus is the safest for Safari; Ogg is fine in Chromium/Firefox.
4. Nothing is decided: the blind comparison, real-device checks (iPhone/iPad Safari, Android Chrome, Firefox) and the
   owner's choice are required. No change was made to the app or to lesson media.
