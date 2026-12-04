# phase01.css provenance

Source: `prototypes/v2-phase01/app/css/app.css` (394 lines), owner-authorized restore copy, stated by
the coordinator to be the verified original.

SHA256 of the original, as supplied by the coordinator (not recomputed here: the hashing command
needed an approval the session did not have):
`c59787dab06a2fb8f30b5e1c609290376eb86d3334c77bce48c2cd45ffd183b7`
No byte or automated rule-by-rule comparison with the transcription was run. To check the hash:
`shasum -a 256 <restore>/prototypes/v2-phase01/app/css/app.css`.

Transcribed by hand with these differences:

1. `:root` and `body` rules apply to `.teka-phase01`; `html` and `*` rules are scoped to it.
2. Every other selector, including those inside media queries, is prefixed with `.teka-phase01`.
3. `url("../media/img/ui-check.svg")` became `var(--ui-check-url, none)`. The token is defined on
   `.teka-phase01` as an inline data URI of the original `prototypes/v2-phase01/app/ui-check.svg`
   (whole file without its final newline; only `<`, `>` and `#` percent-encoded; path and fill unchanged).
4. Added "host neutralisation" block (not original) against `src/app/globals.css` and preflight.

Keyframes are unchanged and global. The original has no `.progress` class; progress is `.dots` / `.dot`.
