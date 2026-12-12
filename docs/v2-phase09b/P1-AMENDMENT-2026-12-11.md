# P1 amendment: offline route for the V2 household release (PROPOSED 2026-12-11; in force only after the owner's sentence)

**Scope.** This amendment covers exactly ONE subsequent OVHcloud production release by the offline archive route of the
2026-11-19 amendment (`PROJECT_CONTEXT.md` §9, P1).

**Release.**
- Commit `91922b753d8dac55d56b9dba1085733b1e2eaada`, head of `release/ovh-production` under ruleset 27648102.
- `quality` run 48843227196 green on that commit.
- Images from `release-candidate` run 48852140318.

**It replaces.** The current release `17d3b785537f8e0f70661386e819fdc2bfcdbef1`, web image
`sha256:f3000c6b62248f6090bfaf71556ee7b2b0d0552455d01ed8e9ca4be82d09ec7d`, as read from WEB `status` on
2026-12-11.

**Unchanged:**
- no automatic deployment on any push;
- the approval is the owner's own signed offline record (scope `subsequent-ovh-production`, `replaces` as above,
  signed `expected_final_tag=0032_v2_pilot_programme`, validity ≤ 24 h, single use for `load` and for `deploy`);
- the database migration, every server step, publication and every V2 activation remain separate owner
  authorizations;
- V2 is deployed disabled.

**End.** The scope ends when this release is accepted in production or rolled back, or earlier if the owner revokes
it. Any later release needs a new dated owner decision. GHCR by digest stays the preferred long-term route.
