# Phase 05 physical-device checklist

One copy per device. Use fictional disposable accounts. Mark every line **PASS**, **FAIL** or **NOT RUN**
(with the reason). A blank or NOT RUN line is not a pass. For a FAIL, write what was visible and take a
screenshot; never capture passwords, e-mail addresses, verification codes or address bars with ids.

Device: ______  OS: ______  Browser and version: ______  Input: touch / mouse
Build or commit: ______  Network: ______  Date: ______  Tester: ______

The app must be reachable from the device through an already approved address. `localhost` on the
computer is not reachable from a phone or tablet; if there is no approved address, mark NOT RUN.

## 1. Parent sign-in

| # | Step | Expected | Result |
| --- | --- | --- | --- |
| 1.1 | Sign in with a wrong password | Visible refusal in French, no entry | |
| 1.2 | Sign in correctly (and second factor if asked) | Parent area opens | |
| 1.3 | Open the pilot entry « Qui joue ? » | Only the children this adult may read | |
| 1.4 | Sign out, then press Back | No child page or child data usable | |

## 2. Child choice and device feedback

| # | Step | Expected | Result |
| --- | --- | --- | --- |
| 2.1 | Choose a PS, an MS, then a GS child | Right name, level and lesson of the day | |
| 2.2 | Portrait and landscape | No horizontal scroll, nothing cut off or covered | |
| 2.3 | Tap each control once with a finger | One tap, one action; visible pressed or selected state | |
| 2.4 | Double tap quickly on an answer or « Vérifier » | No double advance, no zoom trap | |
| 2.5 | Hand the device to an adult observer: wrong answer, then right | « On essaie encore » then « Bravo ! », text and sound agree | |

## 3. Sound and interruption

| # | Step | Expected | Result |
| --- | --- | --- | --- |
| 3.1 | « Jouer », then « Réécouter » | French voice audible; one voice at a time | |
| 3.2 | « Couper le son », then « Remettre le son » | « Le son est coupé » text shown, then sound returns | |
| 3.3 | Hardware silent switch or volume zero | Text still lets the activity be done; note what is shown | |
| 3.4 | Switch app or lock the screen while a clip plays | Sound stops; « Pause » dialog on return; « Reprendre » replays | |
| 3.5 | Incoming call or alarm during a clip | No stuck or overlapping sound; can resume | |
| 3.6 | Connect and disconnect headphones or Bluetooth | No stuck state; « Réécouter » works | |

## 4. Offline and online

Offline play is not a feature (no offline support was found in the app source). This checks safe failure.

| # | Step | Expected | Result |
| --- | --- | --- | --- |
| 4.1 | Go offline, then answer | « La réponse n’a pas pu être enregistrée… », no false success | |
| 4.2 | Go online, « Réessayer l’envoi » | Saved once; progress advances by one | |
| 4.3 | Offline before a picture or clip has loaded | Text fallback or sound notice, no blank dead end | |
| 4.4 | Reload while offline, then online and reload | Browser offline page, then the stored progress | |
| 4.5 | Slow network, tap repeatedly | One saved step, no skipped activity | |

## 5. Interactions (all 7 kinds)

Same dates as [browser-validation.md](browser-validation.md); record the grade and day used.
For each: do one wrong attempt where possible, « Aide », then the correct answer.

| # | Kind (day, grade) | Check | Result |
| --- | --- | --- | --- |
| 5.1 | listen_and_choose (09-16 GS) | Picture choice by touch | |
| 5.2 | sort_by_group (09-16 PS) | Pick, place, take back to the tray | |
| 5.3 | build_collection (09-16 MS) | Add and remove; count is right | |
| 5.4 | order_sequence (09-17 PS) | Place, remove, « Annuler » | |
| 5.5 | guided_practice (09-17 MS) | « J’ai fini »; no judgement of the child | |
| 5.6 | match_equal_sets (09-17 GS) | Model and choices both fully visible | |
| 5.7 | compare_quantities (09-21 MS) | Groups distinguishable and countable | |

## 6. Resume and progress

| # | Step | Expected | Result |
| --- | --- | --- | --- |
| 6.1 | « Pause » then « Quitter le jeu » mid-lesson | Child home offers resume, status « in progress » | |
| 6.2 | Resume | Same activity, earlier ones still done | |
| 6.3 | Reload mid-lesson | Same place, nothing advanced | |
| 6.4 | Close the browser, reopen, sign in if asked | Same place | |
| 6.5 | Finish, then check the child home | « Séance terminée »; tile shows completed | |
| 6.6 | « Recommencer » | New run from the start; one only | |
| 6.7 | Open a second child | No progress carried over from the first | |

## 7. Safe parent return

| # | Step | Expected | Result |
| --- | --- | --- | --- |
| 7.1 | During play, look for family navigation | Immersive child screen, no accidental route to adult data | |
| 7.2 | Completion screen: parent exit link | The child's profile opens | |
| 7.3 | Child home: « Pour les parents » and back | Parent zone, then child home; run unchanged | |
| 7.4 | Child home: change child | « Qui joue ? » list | |
| 7.5 | Browser or system Back from play and from completion | No broken screen, no duplicated run | |
| 7.6 | Note whether a child alone can reach adult pages | Record the path; report it, do not mark it as protected unless seen | |

## Outcome

PASS: ___  FAIL: ___  NOT RUN: ___  Blocking findings: ______
