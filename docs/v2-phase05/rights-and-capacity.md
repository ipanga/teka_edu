# Teka V2 media rights and first release capacity

Draft of 2026-12-05. It releases nothing and authorizes no spending, outreach, deployment or test on a hosted system.

## Decision summary

| Question | Status |
| --- | --- |
| Synthesized French voice cleared for publication | **No. Rights pending** |
| Voice quality | Preferred in old comparisons, for those exact samples only. No general human approval, and not a rights result |
| Illustrations cleared for publication | **No. Per-asset provenance and rights record still needed** |
| Media integrity | Verified technically |
| First release capacity on the shared host | **Not established** |
| Recommended path | Original recordings by adult performers under signed terms |

## 1. Media inventory

The supervisor's independent media check found the following. It covers technical integrity only, not rights, listening or teaching approval.

| Kind | Unique assets | Approximate size |
| --- | --- | --- |
| Audio | 909 | 174.05 MB |
| Illustrations | 207 | 6.43 MB |
| Combined | 1,116 | 180.48 MB |

This table stays at September batch granularity.

### Pinned runtime of the 66 lessons

Confirmed by the supervisor: 953 audio assets and 228 illustrations, 183,219,470 unique bytes combined. All are marked `isolated_evaluation_only`.

An exact digest join with the batch media receipts gives the following for audio.

| Audio pins | Source |
| --- | --- |
| 909 | All `piper.fr_FR-siwis-medium.hifi92-ft.cf910fb` |
| 44 legacy | Exact source not known from the batch receipts |

## 2. Voice and source rights

The supervisor checked the sources in this table independently.

| Layer | Source | What it supports | What stays open |
| --- | --- | --- | --- |
| Retrained checkpoint | [Pinned commit `cf910fb`](https://huggingface.co/rhasspy/piper-voices/commit/cf910fb59f1d79ab3b625a63993a108751c6c25d) | Metadata states MIT and names `hifi_tts_92` | Repository metadata does not show consent from a performer |
| Base dataset | [Hi-Fi TTS, OpenSLR 109](https://www.openslr.org/109/) | CC BY 4.0 | Attribution is required. No explicit voice likeness evidence |
| French dataset | [SIWIS publisher document](https://datashare.ed.ac.uk/bitstreams/a15e775d-abd6-496f-815b-68d3a9229e90/download) and [dataset record](https://doi.org/10.7488/ds/1705) | CC BY 4.0 | Attribution is required. No explicit voice likeness evidence |
| Publisher guidance | [Piper commercial use page](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md) | Lists the exact Hi-Fi TTS retrain case | The project's audio standard records that the page grants no licence over individual voice models |
| OpenAI output, where used | [Terms of use](https://openai.com/policies/terms-of-use/) | Output ownership, subject to the conditions in the terms | Which assets used the service, under which account and terms version, and whether the conditions are met |

No explicit evidence was found that a performer agreed to the use of their voice or voice likeness in this product. Dataset and checkpoint licences do not settle that question.

### Records needed before any synthesized clip is published

1. The digest join places 909 audio pins on `piper.fr_FR-siwis-medium.hifi92-ft.cf910fb`. Still record engine version, configuration and script for each, and establish the exact source of the 44 legacy audio assets.
2. Exclude any clip from the Lessac lineage, which the project limits to local evaluation.
3. Bind each of the 228 pinned runtime illustration hashes (the batch inventory lists 207) to its creator or tool, date, inputs and applicable terms.
4. Record a rights decision with reviewer, date and intended markets for each source.
5. Review the Piper engine licence (GPL-3.0-or-later) separately if the engine is ever distributed. The current design serves rendered audio only.

### Draft attribution (for rights review, not yet for publication)

> French speech was synthesized with Piper from a voice model retrained on the sources below.
>
> SIWIS French Speech Synthesis Database, by P.-E. Honnet, A. Lazaridis, P. N. Garner and J. Yamagishi. https://doi.org/10.7488/ds/1705. Licensed under CC BY 4.0, https://creativecommons.org/licenses/by/4.0/.
>
> Hi-Fi Multi-Speaker English TTS Dataset, by E. Bakhturina, V. Lavrukhin, B. Ginsburg and Y. Zhang, reader 92. https://www.openslr.org/109/. Licensed under CC BY 4.0, https://creativecommons.org/licenses/by/4.0/.
>
> The source recordings were used to train a speech model. The audio heard here is synthesized. No dataset author or speaker took part in or endorses Teka.

Check author names and titles against the publisher records before use. Attribution meets a licence condition and does not supply performer consent.

### Suitable path

Record original French audio with adult performers under signed terms. This avoids reliance on an unconfirmed voice likeness position. The terms should cover

- identity, adult status and the performer's own consent
- use in a children's education product, commercial or not, with the territories and duration
- web delivery, editing, format conversion and reuse across lessons
- whether voice synthesis or model training is allowed, with exclusion as the default
- ownership or licence, payment, credit, withdrawal and handling of personal data

Each new recording is new bytes and needs new listening approval. No performer has been contacted and no spend is approved.

## 3. Local capacity result

One local run with one synthetic household and three grades, 12 seconds per stage. All stages finished with zero errors.

| Concurrent loops | p95 | Process RSS | CPU, percent of one core |
| --- | --- | --- | --- |
| 1 | 148.2 ms | 379.5 MiB | 50.3 |
| 10 | 346.1 ms | 421 MiB | 104.5 |
| 25 | 853.1 ms | 529.4 MiB | 109.5 |
| 50 | 1318.8 ms | 640.1 MiB | 118.9 |

Other observations

- Peak PostgreSQL connections for phase05 were 16.
- All 15 checked immutable public bundles answered 304 on revalidation.
- All 18 private media retries answered 200 with `no-store`, so private media is transferred again on each visit.
- The reported sample sizes were 589,108 bytes for audio and 159,434 bytes for art.
- The probe fetched media with raw GET requests. It did not observe rendering, playback or time to a usable screen.

The repository's Compose file limits the web service to 512 MiB and 0.75 CPU. Local CPU use was above 0.75 of a core from 10 loops, and summed RSS was above 512 MiB from 25 loops. Local and hosted hardware differ, and summed RSS can count shared pages more than once, so these figures do not predict hosted behaviour. They do rule out presenting 10 or more concurrent loops as safe under the current limits.

`capacity-READINESS.md` and `capacity-USAGE.md` are kept unchanged. The readiness note predates this run.

## 4. Egress and storage model

These are planning assumptions, not measurements. Units are decimal.

**Egress.** Assume 180.48 MB spread over 66 lessons (22 days in 3 grades), about 2.7 MB per lesson. Shared and tutorial assets make this approximate. Assume one child takes 22 lessons a month with 50 percent extra for replays and retries, and that private media is never cached.

| Active children | Media egress per month |
| --- | --- |
| 1 | about 90 MB |
| 10 | about 0.9 GB |
| 100 | about 9 GB |

For 50 active children, linear interpolation of this model gives about 4.5 GB a month. This is an assumption, not a measurement.

Pages, application bundles, headers, editorial review and backups are extra.

**Later monthly storage.** Only September content exists. If each later month matched it, media would grow by about 180 MB a month, or about 1.8 GB over ten months, before masters, replaced versions and backup copies. Database growth is modelled separately in `capacity-READINESS.md`.

## 5. First release proposal on the host shared with FootRDC

This is a proposal for owner decision. The planned release scope applies only after a new authorization. V2 also has release blockers listed in `promotion-plan.md`, and capacity approval would not remove them.

### Scope

- Up to 5 invited households, one grade, a fixed two week window.
- Expected use of no more than 3 children active at once. The current code has no household allow-list or concurrency cap, so both need work or an agreed operating control.
- No public sign-up or promotion for V2.
- Keep the current 512 MiB and 0.75 CPU limits. Any change is a separate decision.
- No load test on staging or production.

### FootRDC baseline, before any release

With owner authorization for read-only access, observe at least 7 days including a FootRDC peak period. The historical production evidence of 2026-12-03 says nothing about present headroom.

- Host available memory, swap, CPU, load, disk space and disk wait
- Memory and CPU of each container
- FootRDC availability, p95 response time and 5xx rate
- Database connections and slow queries where they share a server
- Monthly network egress and any provider allowance
- Backup and scheduled job windows

Proceed only if peak host memory leaves at least 1 GiB available, peak CPU stays below 60 percent and disk is below 70 percent. These entry values are proposed and should be revised to fit the host.

### Stop thresholds

Stop V2 when any line is met. Values are proposed.

| Signal | Stop when |
| --- | --- |
| FootRDC availability | Any outage that coincides with V2 use |
| FootRDC p95 or 5xx | p95 above 1.25 times baseline for 10 minutes, or 5xx above both baseline and 1 percent for 5 minutes |
| Host available memory | Below 750 MiB for 5 minutes, or sustained swapping |
| Host CPU | Above 75 percent for 10 minutes |
| Teka web memory | Above 430 MiB for 5 minutes, any out of memory kill or unplanned restart |
| Teka p95 | Above 1,000 ms for 5 minutes |
| Teka 5xx | Above 1 percent for 5 minutes with at least 3 failures |
| Disk | Above 80 percent |
| Privacy or access | Any access to another household's data or media |

Name the person who watches and who may stop before the window opens. First turn the V2 switch off once such a switch exists, then follow the rollback order in `promotion-plan.md`. Widening the scope needs a review of the observed data and a new owner decision.

## 6. Open owner decisions

1. Choose recorded adult performers, or request a rights review of the synthesized voice.
2. Approve or refuse any budget and outreach for recordings or review.
3. Authorize the read-only FootRDC baseline.
4. Accept or change the first release scope and stop thresholds.
