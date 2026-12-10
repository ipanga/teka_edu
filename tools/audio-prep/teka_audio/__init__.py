"""Teka Edu V2 French audio preparation pipeline (Phase 07-B proof of concept).

Layers (each one reviewable on its own):
  text.py        canonical displayed text -> tokens (the display text is never changed)
  numbers.py     digits -> French words for the spoken plan only
  rules.py       context-aware pronunciation rules (plus, cinq/six/dix/huit, liaisons, word fixes)
  pauses.py      pedagogical pause policy (per grade) and boundary planning
  sounds.py      real-sound references that synthesis must not fake (needs_recording)
  markup.py      narration markup ({lettre:} {phoneme:} {son:} {imitation:} {pause:} {ipa:}) -> planner input; pure SSML
  plan.py        narration plan = speech chunks + pauses + recording slots, with every rule applied
  providers/     replaceable TTS engines (Piper first; espeak-ng for evaluation)
  audio.py       trim, fades, silence, BS.1770 loudness, true peak, metrics, WAV I/O
  render.py      plan -> audio bytes + provenance
  store.py       append-only media store (new bytes never overwrite old ones)
  owner_import.py  owner listening exports -> reconciled decision record
  lingref/       French linguistic REFERENCE engine (Phase 08): all acceptable pronunciations of a text, used by
                 automated audio QA; never changes what the synthesis requests (docs/v2-phase08/linguistic)
Automated checks never replace human listening.
"""

PIPELINE_VERSION = "teka-audio-prep/0.8.2-a"  # 08.2: controlled phoneme ids asserted and recorded
