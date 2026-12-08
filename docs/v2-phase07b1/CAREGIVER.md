# Phase 07-B.1: fictional caregiver account (owner preview, 2026-12-08)

Account `aidant.exemple@exemple.test` (password as every test account), created through the **real** invitation
flow on the owner preview (http://localhost:4500, day 2026-10-14): the owner `parent.exemple` invited it from
« Mon foyer » with Amani and Bisi « Lire et enregistrer » and **Kito « Aucun accès »**; the caregiver registered,
confirmed the address (Mailpit), signed in and accepted. Scripted in Brave; screenshots in
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/caregiver/` (01–14).

| Check | Result |
|---|---|
| Invitation shows exactly what is shared, expires in 7 days (real clock, not the simulated date) | OK (05) |
| After acceptance: « Qui joue ? » with Amani and Bisi only; Kito never shown (garden, calendar, progress, Mes enfants, Mon foyer) | OK (06–10) |
| V2 navigation (Qui joue ? · Calendrier · Progression · Mes enfants · Mon foyer · Mon compte) | OK |
| Switch children (pills Amani PS / Bisi MS) in calendar and progress | OK (07, 08, 12) |
| Play a lesson (Bisi) | OK (13, 14) |
| Owner-only: add a child, edit a profile, change class | refused, « Action réservée au propriétaire du foyer » (11, modifier pages) |
| Owner-only: invite (`/app/foyer/inviter`), children API listing | 404 |
| Page errors | none |

Defect found: the invitation form lists **« Bisi · Petite Section »** (V1 level label, TD-1) — assigned to the
enrollment work stream. Side effect of the test: Bisi has one **replay** of the 14 October game started by the
caregiver (« Rejouer »), visible as « Reprendre » for that day.
