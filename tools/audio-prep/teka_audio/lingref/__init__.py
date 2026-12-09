"""teka_audio.lingref: French linguistic reference engine (Phase 08).

    expect(text, grade, context=None) -> dict (JSON-serialisable)

context (optional dict):
  markup   narration markup to use instead of auto_markup(text) (the reviewed narration field)
  planner  a teka_audio.plan.Planner (default: the pinned Piper voice's planner when it is available, i.e. inside
           the toolbox container; otherwise rules-only mode). Pass planner=None to force rules-only.

The expectation lists, for every word, ALL acceptable pronunciations as phone lists (variants[0] = the synthesis
request when that request is acceptable), the liaison class after the word, elision, silent-letter notes, pauses,
numbers/maths expansions, letter-name vs sustained-phoneme slots, rule hits with sources, human-review items,
conflicts (synthesis request outside the acceptable variants = suspected defect), versions and a sha256 fingerprint.
Docs: docs/v2-phase08/linguistic/README.md. It never changes what the synthesis requests.
"""
import functools
from pathlib import Path

from .engine import REG, LEX, build, fingerprint, versions  # noqa: F401
from .phones import inventory_table  # noqa: F401

RULES_VERSION = REG["version"]
LEXICON_VERSION = LEX["version"]
_AUTO = object()


@functools.lru_cache(maxsize=1)
def default_planner():
    """Planner on the pinned voice profile, or None outside the toolbox container."""
    try:
        from ..profiles import load_profile, make_provider
        from ..plan import Planner
        prof = load_profile("siwis-07b-poc")
        if not Path(prof["model"]).exists():
            return None
        return Planner(make_provider(prof))
    except Exception:  # noqa: BLE001 - no voice runtime: rules-only mode
        return None


def expect(text, grade, context=None):
    context = dict(context or {})
    if grade not in ("PS", "MS", "GS"):
        raise ValueError("grade must be PS, MS or GS")
    planner = context.get("planner", _AUTO)
    if planner is _AUTO:
        planner = default_planner()
    return build(text, grade, markup=context.get("markup"), planner=planner)
