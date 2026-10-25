# Portable paths for the preserved Phase 1 pedagogy generator and self-validator. Replaces the absolute
# /private/tmp/teka-phase1-audit and project paths of the original temporary helpers. Run the scripts through
# tools/pedagogy/pedagogy.py, which sets the TEKA_PEDAGOGY_* variables. The accepted baseline (docs/) is read,
# never written: every write target passes through writable().
import json
import os
import pathlib

GEN = pathlib.Path(__file__).resolve().parent
TOOLS = GEN.parent
ROOT = TOOLS.parent.parent
BASELINE = ROOT / 'docs' / 'pedagogy'
FIXTURES = TOOLS / 'fixtures'
TEMPLATES = GEN / 'templates'
CODEX_PAGES = str(FIXTURES / 'codex-expected-source-pages.json')
OFFICIAL_SOURCES = FIXTURES / 'official_sources.json'


def _env(name):
    v = os.environ.get(name)
    if not v:
        raise SystemExit(f'{name} is not set; run the pedagogy tools through tools/pedagogy/pedagogy.py')
    return pathlib.Path(v).resolve()


def writable(p):
    p = pathlib.Path(p).resolve()
    protected = (ROOT / 'docs').resolve()
    if p == protected or protected in p.parents:
        raise SystemExit(f'refusing to write inside {protected}: accepted outputs are checked, never overwritten')
    return p


def data_dir():
    """Directory the scripts read (the accepted baseline or a regenerated scratch copy)."""
    return str(_env('TEKA_PEDAGOGY_DATA'))


def out_dir():
    """Directory generated pedagogy files are written to (never docs/)."""
    return str(writable(_env('TEKA_PEDAGOGY_OUT')))


def work_dir():
    """Directory for intermediates (build_meta.json, generated Markdown tables)."""
    return str(writable(_env('TEKA_PEDAGOGY_WORK')))


def qa_out():
    """File the self-validator writes its QA evidence to (never docs/)."""
    return str(writable(_env('TEKA_PEDAGOGY_QA_OUT')))


def evar_receipt_url():
    """Codex-verified direct EVAR PDF URL (extracted from the Phase 1 Codex receipt into fixtures)."""
    return json.loads(OFFICIAL_SOURCES.read_text(encoding='utf-8'))['sources']['SRC-EVAR-2025']['url']
