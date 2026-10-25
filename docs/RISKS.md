# Risks and unknowns

Short ledger. Pedagogical limits are detailed in the Phase 1 report §7 and §9.

| Id | Risk / unknown | Status | Mitigation |
|---|---|---|---|
| R1 | Each child's Teka entry date and French baseline are unknown | Open | Owner sets the entry date; baseline observed, never assumed ([`pedagogy/LATE_START_CATCH_UP.md`](pedagogy/LATE_START_CATCH_UP.md)) |
| R2 | Home context cannot reproduce collective, aquatic or meeting-artist objectives | Accepted limit | Traced and prepared only; never marked attained from home proxies |
| R3 | Holiday ordinance and RDC calendar not re-read since Phase 0 | Open | Verify before each school year; statutory changes need a manual, reviewed update |
| R4 | Source PDFs are not in the repository; the pinned-hash check needs a local cache | Accepted | `pedagogy.py sources seed/fetch`; `check` reports a visible skip, never a false pass |
| R5 | Accepted Phase 1 banners say "acceptance pending" | Accepted (historical) | Current status in [`PHASE_STATUS.md`](PHASE_STATUS.md) and the root README |
| R6 | Child personal data leaking into Git, prompts or logs | Ongoing | No child identifiers anywhere in the repository; staged-content scans before commits |
| R7 | Infrastructure facts (VPS, DB, possible Supabase project) date from Phase 0 | Open | Re-verify before any production phase; nothing assumed |
| R8 | Two targets miss the soft 90-day span (88/89 days); GS has 8 integrated tags on 14 dates | Documented | Within hard rules; fold into 3-4 activities during monthly authoring |
