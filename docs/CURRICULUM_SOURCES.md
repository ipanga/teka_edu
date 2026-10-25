# Curriculum sources

The full source register, with page conventions and verification status, is [`pedagogy/SOURCES.md`](pedagogy/SOURCES.md) (accepted Phase 1 file). This page is a short index.

| Source | URL | SHA-256 of the pinned PDF |
|---|---|---|
| `SRC-CUR-2026` consolidated cycle-1 programme (BO n°41 2024 + BO n°19 2026) | https://eduscol.education.gouv.fr/sites/default/files/document/programme-cycle-1-consolide-127565.pdf | `15f244ef5937eaead0a4eb85cb11fceb34cb8a0ac0453ec0a6df5b12006bee8a` |
| `SRC-EVAR-2025` EVAR maternelle programme (February 2025); URL verified by Codex | see `tools/pedagogy/fixtures/official_sources.json` (direct Ministry PDF URL) | `7090b6e2cba1009b063a8bac2ab390f63cfc55aa38256b21e3024e897dba9a97` |
| RDC 2026-2027 school calendar | https://edu-nc.gouv.cd/calendrier-scolaire (page; PDF linked from it) | `5c4572fa4f204f3fee336bafdc98a7c701d11a9f887effe8670f3662e7367ccd` |
| RDC Ordinance 23-042 of 30 March 2023 (legal holidays) | https://natlex.ilo.org/dyn/natlex2/natlex2/files/download/118102/COD-118102.pdf | not pinned |

The PDFs are not committed. Check a local copy with `python3 tools/pedagogy/pedagogy.py sources status`. Recheck programme versions each new school year, and never silently change approved lessons.
