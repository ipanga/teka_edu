# Teka Edu V2 DRC learning calendar

**Planning baseline `drc-home-2026-27/v0.1` · verified 2026-12-03.** Tuesday 1 September 2026 through Friday 2 July 2027 inclusive. The national maternelle calendar provides the boundary and a selectable vacation profile. Teka Edu delivers optional home support. Schools may have different local arrangements. [EDU-NC calendar](https://edu-nc.gouv.cd/calendrier-scolaire) · [Signed calendar, sections III, IV.1 and VI](https://edu-nc.gouv.cd/docs/1784539953_CALENDRIER%20SCOLAIRE%202026%20%E2%80%93%202027%20F-2_copy.pdf)

## Configuration and eligibility

Store ISO local start/end dates, IANA household zone, eligible ISO weekday set, versioned statutory/observed dates, separately versioned vacation ranges, named exception reason and source, effective version and publication metadata. The proposed default uses Monday to Friday and excludes statutory holidays and verified observed dates. The preschool vacation profile is optional and excludes 5–7 November, 23 December–9 January, 18–20 February and 22 March–3 April, inclusive. Weekend and excluded-day free exploration and revision remain optional and accessible. Statutory exclusions take precedence over schedule overrides, unless a verified official correction changes their source record. Validate range, duplicates, effective dates and exception provenance on import. [Signed calendar, IV.1](https://edu-nc.gouv.cd/docs/1784539953_CALENDRIER%20SCOLAIRE%202026%20%E2%80%93%202027%20F-2_copy.pdf)

- Within the school year, holiday dates are 25 December 2026, then 1, 4, 16 and 17 January, 6 April, 1 and 17 May, and 30 June 2027. The Sunday 17 January holiday is observed on the preceding Saturday under article 2, overlapping 16 January. Preserve both reasons while counting that local date once. The Sunday 1 August holiday and its 31 July observance fall after closing. Add only evidenced one-off exceptions. [Ordonnance 23-042, articles 1–2](https://www.droitcongolais.info/files/143.03.23_Ordonnance-du-30-mars-2023_jours-feries.pdf) · [Signed calendar, VI](https://edu-nc.gouv.cd/docs/1784539953_CALENDRIER%20SCOLAIRE%202026%20%E2%80%93%202027%20F-2_copy.pdf)
- Evaluate by date in `Africa/Kinshasa` or `Africa/Lubumbashi` as selected by the household. Derive the day from an authoritative instant and that zone. Advance calendar dates by one civil day. An instant such as 2026-09-01T22:30Z is September 1 in Kinshasa and September 2 in Lubumbashi. Preserve original local date and profile on historical decisions.
- Local precedence is out-of-range → holidays and observations → verified exclusions → weekday and optional vacation policies. An explicitly authorized include-date override can adjust the weekday or vacation policy. Retain independent free exploration at every step. Generate one assignment per eligible date and grade, reusing approved immutable plan and lesson versions. Store any household suspension separately.
- Before publication, compare against the current signed source and subsequent official amendments, verify dates and all grade assignments from a generated calendar diff, then record reviewer, verification date, profile digest and release ID. Rescheduling creates new assignment versions and leaves running sessions and learning records pinned. Calendar document SHA-256 at review `5c4572fa4f204f3fee336bafdc98a7c701d11a9f887effe8670f3662e7367ccd`.

## Eligible dates by month

| Month | Default | With maternelle vacations |
| --- | ---: | ---: |
| September | 22 | 22 |
| October | 22 | 22 |
| November | 21 | 19 |
| December | 22 | 16 |
| January | 19 | 15 |
| February | 20 | 18 |
| March | 23 | 15 |
| April | 21 | 19 |
| May | 20 | 20 |
| June | 21 | 21 |
| July 1–2 | 2 | 2 |
| Total per grade | 213 | 189 |

The published school calendar cites 192 jours ouvrables and includes certain Saturdays used for results or school activities. The counts above apply the Teka home-support eligibility policy. Test start/close inclusivity, observed-date overlap, holiday/vacation overlap, year crossing, week/month boundaries, both DRC zones, late exceptions, repeat publication and active session continuity. September requires 66 grade/date assignments if all three tracks are active.

## Verified date-level evidence

The default *(owner decision 2026-12-06, `docs/DECISIONS.md`: vacation weekdays included by default and optional per household; household zone Kinshasa or Lubumbashi)* includes eligible weekdays in school vacation periods. A family or administrator can select the vacation exclusion policy independently of weekday rules, public holidays and observed dates. The evidence lists each of the 305 calendar dates with separate exclusion reasons and eligibility flags for both profiles. January 16 retains both holiday reasons in the record. September has 22 eligible dates across both profiles, yielding 66 planned grade/date assignments. [Date-level eligibility CSV](docs/v2-readiness/drc-calendar-2026-27.csv)
