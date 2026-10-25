# Accessibility requirements

> Target: **WCAG 2.2 level AA**. Primary sources (W3C, verified by the Codex supervisor):
> - WCAG 2.2: https://www.w3.org/TR/WCAG22/
> - Understanding SC 2.5.8 Target Size (Minimum): https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
> - Understanding SC 1.4.10 Reflow: https://www.w3.org/WAI/WCAG22/Understanding/reflow.html
>
> The "Self-check" column below is **Claude self-validation** from automated checks written for this project plus visual inspection. Codex then reviewed the same build independently in a real browser (see "Independent review" below). Neither is a WCAG certification: no axe-core run (not available locally, not installed), and no screen-reader test with a real assistive technology.

## Requirements and how the design meets them

| Area | Requirement (SC) | Design rule | Self-check |
|---|---|---|---|
| Text contrast | 1.4.3: 4.5:1 (large 3:1) | Token pairs computed; clay is never small text | `check_contrast.py` 49/49; rendered-text audit 0 failures over 66 audited captures (fixed viewports) |
| Non-text contrast | 1.4.11: 3:1 for controls, states, focus | Control border `#7A8780` (3.53 on canvas); state uses shape + text, not colour only | Token check |
| Use of colour | 1.4.1 | Current nav = background + weight + bar; calendar marks = shapes + accessible name; PS/GS = shape + text | Visual review |
| Keyboard | 2.1.1, 2.1.2 | All actions are links/buttons/native controls; native `<dialog>` handles Escape and the focus trap | Tab traversal, skip link, Enter on calendar day |
| Focus visible / not obscured | 2.4.7, 2.4.11 | 3 px `#1D5C9E` outline, 2 px offset; inner white ring on filled buttons; `scroll-padding` above sticky bars | 0 issues on the dashboard at 1440×900 (30 stops), the active lesson at 390×844 (24 stops) and the completion form at 390×844 (30 stops), with the sticky bars present and the browser's own focus scrolling (no forced `scrollIntoView`). Covered only on these pages |
| Focus order and management | 2.4.3, 3.2 | DOM order = visual order in the lesson action bar; route change → focus page `h1`; filter changes keep focus; on a failed submit, focus moves to **that form's** error summary (unique ids `err-sum-corr` / `err-sum-acc` on the admin page); after a successful admin action, focus moves to its outcome (acceptance record, sent corrections, new-revision notice) and stale summaries are cleared; dialogs return focus to the opener | Tested, including the cross-form sequence empty correction → valid acceptance → new revision → short correction |
| Decorative numbering | 1.3.1 | Goals and steps are `<ol>`; the visual circled/serif numbers use CSS generated content with empty alternative text (`content: counter(x) / ""`) | Chrome full AX tree (CDP): no numeric text duplicated before list items |
| Target size | 2.5.8 (AA minimum **24 × 24 px**, with exceptions) | **Design preference 44 px** for buttons, tabs, nav, choices, chips, step dots; weekend calendar cells ≥ 28 px wide at 360 px. The 44 px is our preference, not an AA requirement | 0 controls < 24 px (inline text links excepted); 0 primary controls < 44 px |
| Reflow | 1.4.10: no 2-D scroll at 320 CSS px | Auto-fit grids, wrapping toolbars | 11/11 screens at 320 CSS px: 0 overflow and 0 controls outside the viewport |
| Resize text | 1.4.4 | rem-based sizes, no fixed heights on text containers | **Partly covered.** 11/11 screens pass at 640 CSS px with DPR 2, a layout/zoom-equivalent test only. Native browser keyboard zoom and OS text resizing were **not** tested |
| Headings and landmarks | 1.3.1, 2.4.6 | One `h1` per page, `main`, labelled `nav`s, `section` + `aria-labelledby` | 1 `h1` + 1 `main` on all captures |
| Names, labels, instructions | 4.1.2, 3.3.2 | Visible labels, hints, `aria-describedby`; the calendar day name contains every facet | 0 unnamed controls |
| Error identification | 3.3.1, 3.3.3 | Error summary with links + inline messages + `aria-invalid`; no invented constraints (a correction needs non-blank text, not a minimum length) | Tested on 4 forms |
| Status messages | 4.1.3 | One polite `role=status` region for pauses, saves, child switch, day selection | Checked |
| Language | 3.1.1, 3.1.2 | `lang="fr"` on html; English parent help in `lang="en"` blocks | Checked on all captures |
| Motion | 2.3.3 (AAA, adopted) | Only short fades; all off with reduced motion | Animation = none under `reduce` |
| Timing | 2.2.1 | No timers, no countdowns; durations are guidance only | Design rule |
| Images | 1.1.1 | French alt text for meaningful illustrations; decorative repeats use `alt=""` | 0 missing alt |

## Independent review (Codex, in-app Chromium browser)

Codex's review categories that bear on accessibility, all PASS ([evidence](evidence/codex/README.md)):
- **Keyboard:** Tab reveals the skip link; Enter moves focus to `main` without changing the route. In the "⋯" modal, focus stays inside the dialog (no underlying control receives focus) and Escape returns it to « Plus de pages ».
- **Forms and focus:** in the admin sequence, each outcome receives focus (`err-sum-corr`, `acc-h`, `rev-notice`, `corr-sent-h`) and stale errors are cleared. Saving an observation with every dimension « Non observé » is rejected with a focused error summary. The empty-form error link focuses the competency selector.
- **Structure and language:** decorative goal numbers are not duplicated in the accessibility tree; optional English help is `lang=en`.
- **Motion and reflow:** reduced-motion emulation yields 0 s animation and transition; no horizontal overflow at 320 and 640 CSS px in the views checked.
- **Not verified:** native keyboard zoom (no observable change in the in-app browser), OS text scaling, screen readers, real devices, Safari/Firefox, axe-core.

## Rules for Phase 3 implementation

1. Keep the tokens and the component contracts from `DESIGN_SYSTEM.md`. Re-run token contrast whenever a colour changes.
2. Never encode status by colour alone. Calendar facets must stay separate in both data and UI.
3. Add axe-core and real screen-reader passes (VoiceOver iOS/macOS, TalkBack) in Phase 3 CI/QA. They were not done here.
4. Test with the OS text size at 200 % on mobile and with Windows high-contrast mode (not done here).
5. Do not reintroduce hover-only information (the calendar reasons are already in the panel and the names).
