# Questionnaire droits (G4), Phase 06-C : décisions du propriétaire

Préparé le 2026-12-07 par Claude Code (agent). **Ce n'est pas un avis juridique.** Ce document ne ferme pas G4 et
ne contient aucune décision du propriétaire : toutes les cases sont vides. Il remplace, pour les décisions,
`OWNER-RIGHTS-QUESTIONNAIRE.md` (10 questions). Les preuves détaillées sont dans `RIGHTS-EVIDENCE.md`, section
« Phase 06-C ». Toutes les sources ont été consultées le **2026-12-07**.

Temps de réponse estimé : 15 minutes. Cochez une case par bloc, ajoutez un commentaire si besoin, puis datez et
signez en bas.

## Déjà réglé par les preuves (aucune réponse demandée)

| Ancienne question | Statut | Raison, en une ligne |
| --- | --- | --- |
| Q1 Type de compte ChatGPT | RÉSOLU PAR LES PREUVES | Les trois jeux de conditions OpenAI (particuliers, entreprises, UE) vous attribuent la propriété des images. Le type de compte ne change donc pas la conclusion. |
| Q4 Mention « illustrations créées avec l'IA » | RÉSOLU PAR LES PREUVES, et intégrée au bloc C | OpenAI interdit de présenter une image IA comme faite à la main, mais n'impose aucune mention. La ligne facultative est proposée dans la page de crédits (bloc C). |
| Q7 Demande écrite au mainteneur de la voix | RÉSOLU PAR LES PREUVES, et plus nécessaire | Le mainteneur a déjà publié sa position par écrit : aucune licence sur les modèles, et aucune position sur la question de l'œuvre dérivée. Lui écrire ne donnerait rien de plus. |
| Moteur Piper, police Geist, Pillow, banques externes | RÉSOLU PAR LES PREUVES (déjà en Phase 06) | Teka ne sert que du son et des images rendus. Les licences de ces outils ne couvrent pas ce qu'ils produisent. Aucune banque d'images ou de sons n'a été trouvée. |

---

## A. Images données en référence à ChatGPT/Codex (ancienne Q2)

**Question.** Avez-vous déjà fourni à ChatGPT ou à Codex une image d'un tiers comme référence, par exemple une
photo ou un dessin trouvé en ligne, une page de livre ou une capture d'une autre application ?

**Pourquoi.** Les conditions OpenAI ne vous cèdent que la sortie. Elles ne couvrent pas ce que vous avez fourni en
entrée. Une image de tiers fournie en référence peut transmettre ses droits à l'image générée. Seul vous pouvez le
savoir.

**Réponse recommandée.** Aucune. C'est un fait que vous seul connaissez.

**Preuves.**
- Conditions OpenAI : https://openai.com/policies/terms-of-use/ (« Effective: January 1, 2026 »). Vous conservez vos
  droits sur l'entrée (« retain your ownership rights in Input ») et vous possédez la sortie (« own the Output »).
- Les seules références connues sont des images Teka déjà approuvées (`docs/v2-phase05b/READINESS.md`).

**Incertitude restante.** Aucune si la réponse est « non ». Si c'est « oui », il faut identifier les images
concernées et les remplacer, ou consulter un juriste.

> ☐ Non, jamais ☐ Oui, lesquelles : ______________________

## B. Oka et les illustrations de l'interface Phase 01 (ancienne Q3)

**Question.** Qui a créé Oka et les illustrations de l'interface restaurée Phase 01, et à quelles conditions ?

**Pourquoi.** Le dépôt ne documente pas leur origine. C'est le seul ensemble d'images sans chaîne d'auteur connue,
et c'est aussi le visuel principal de la marque.

**Réponse recommandée.** Aucune. C'est un fait. Si un illustrateur extérieur a travaillé sans contrat écrit, une
cession écrite est prudente avant toute diffusion publique.

**Preuves.** Une recherche dans `docs/`, `src/`, `public/` et dans l'historique Git n'a trouvé aucun auteur ni aucune
licence pour Oka. Les autres images sont documentées : générées par Codex, ou dessinées localement avec Pillow.

**Incertitude restante.** Complète tant que vous n'avez pas répondu.

> ☐ Moi-même ☐ Générées avec ChatGPT/Codex sur mon compte ☐ Illustrateur, avec contrat écrit
> ☐ Illustrateur, sans contrat écrit ☐ Je ne sais pas

## C. Page de crédits visible dans l'application (anciennes Q4 et Q6)

**Question.** Approuvez-vous l'ajout d'une page « Crédits » dans l'application, avant le pilote, avec le texte
ci-dessous ? Ce texte est un **brouillon**. Il n'est publié nulle part.

**Pourquoi.** La voix vient de deux jeux de données sous CC BY 4.0. Cette licence impose de citer l'auteur, la
licence et les modifications. On ne sait pas si cette condition s'étend au son produit par un modèle entraîné. Le
mainteneur de Piper juge la question « unsettled ». Citer les sources coûte peu et couvre le cas défavorable. La
ligne sur l'IA est facultative.

**Réponse recommandée.** Oui, avec la ligne IA. Elle évite tout soupçon de présenter les images comme faites à la
main.

**Brouillon (à relire avant publication) :**

> **Voix.** Les voix françaises de Teka sont des voix de synthèse produites avec Piper, à partir d'un modèle entraîné
> sur :
> - *The SIWIS French Speech Synthesis Database*, J. Yamagishi, P.-E. Honnet, P. Garner, A. Lazaridis, University of
>   Edinburgh, CSTR (2017), https://doi.org/10.7488/ds/1705, licence CC BY 4.0
>   (https://creativecommons.org/licenses/by/4.0/) ;
> - *Hi-Fi Multi-Speaker English TTS Dataset* (lecteur 92), E. Bakhturina, V. Lavrukhin, B. Ginsburg, Y. Zhang
>   (2021), https://www.openslr.org/109/, licence CC BY 4.0.
>
> Modification : les enregistrements ont servi à entraîner un modèle, et les sons entendus sont synthétisés. Aucun
> auteur ni aucun locuteur de ces corpus ne participe à Teka ni ne l'approuve.
>
> *(Facultatif)* **Illustrations.** Les illustrations ont été créées pour Teka avec un outil de génération d'images
> par IA, puis choisies et vérifiées par l'équipe.

**Preuves.**
- CC BY 4.0, §3(a)(1) : il faut « indicate if You modified the Licensed Material » et « indicate the Licensed
  Material is licensed under this Public License ». §3(a)(2) : la citation peut se faire « in any reasonable manner
  based on the medium », par exemple par un lien. https://creativecommons.org/licenses/by/4.0/legalcode.en
- Piper, COMMERCIAL_USE : « Every voice in this group therefore carries an attribution requirement for Hi-Fi TTS ».
  https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md
- OpenAI : il est interdit de « Represent that Output was human-generated when it was not ». Les règles d'usage
  (effectives au 20 novembre 2026) n'imposent aucune mention générale. https://openai.com/policies/terms-of-use/ ,
  https://openai.com/policies/usage-policies/

**Incertitude restante.** Le texte vaut pour la voix actuelle. Si vous choisissez l'option 2 du bloc D, la partie
« Voix » change.

> ☐ Oui, avec la ligne IA ☐ Oui, sans la ligne IA ☐ Non ☐ Modifier : ______________________

## D. Voix française (ancienne Q5)

**Question.** Quelle voie choisissez-vous pour la voix ?

**Pourquoi.** Les corpus permettent un usage commercial avec citation. En revanche, aucune source ne donne de licence
claire sur le modèle de voix lui-même ni sur ce qu'il produit. Le dépôt porte seulement une étiquette « mit », et le
mainteneur dit : « The Piper project grants no license over voice models ». De plus, CC BY 4.0 **exclut** les droits
de la personnalité, donc la voix des locuteurs (§2(b)(1)). Ces locuteurs sont le locuteur SIWIS, non nommé, et la
lectrice 92 de Hi-Fi TTS.

**Réponse recommandée.** Option 3 : la synthèse pour le pilote fermé (5 foyers au plus, invités), puis un
enregistrement d'un adulte francophone sous cession écrite avant toute diffusion publique ou payante. Le risque est
faible pour un pilote privé, gratuit et limité. Il augmente avec l'audience et le paiement.

**Preuves.**
- Carte du modèle : licence du corpus « CC-BY 4.0 », modèle « Finetuned » depuis hifi_tts_92.
  https://huggingface.co/rhasspy/piper-voices/blob/main/fr/fr_FR/siwis/medium/MODEL_CARD
- Étiquette du dépôt : « License: mit ». https://huggingface.co/rhasspy/piper-voices
- « Whether a trained model is a derivative work of its recordings is unsettled. »
  https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md
- « The Piper project makes no license grant of its own over voice models. »
  https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md
- SIWIS : « uttered by a professional French voice talent ». https://datashare.ed.ac.uk/handle/10283/2353
- CC BY 4.0, §2(b)(1) : « Moral rights, such as the right of integrity, are not licensed ». La publicité et la vie
  privée sont aussi exclues. https://creativecommons.org/licenses/by/4.0/legalcode.en

**Incertitude restante.** Le statut juridique du son synthétisé et les droits de la voix en droit congolais. Cela ne
peut pas être tranché par les sources publiques. Un juriste est prudent avant une diffusion publique ou payante.
L'option 2 ou 3 entraîne un enregistrement, donc de nouveaux fichiers et une nouvelle écoute humaine (G2). Aucune
dépense n'est engagée par ce questionnaire.

> ☐ 1. Garder la voix de synthèse partout (avec crédits)
> ☐ 2. Enregistrer un adulte francophone (cession écrite) dès maintenant
> ☐ 3. Synthèse pour le pilote, enregistrement avant toute diffusion publique ou payante

## E. Périmètre : territoires et modèle économique (anciennes Q8 et Q9)

**Question.** Où et à quelles conditions Teka sera-t-il diffusé après le pilote ?

**Pourquoi.** Les licences trouvées ne dépendent ni du pays ni du prix. CC BY 4.0 et les conditions OpenAI permettent
l'usage commercial. Ce qui en dépend, ce sont les droits de la voix et le droit d'auteur sur les images IA, qui
varient selon les pays. Le paiement augmente aussi l'exposition.

**Réponse recommandée.** Aucune. C'est votre décision commerciale.

**Preuves.** OpenAI ne pose aucune interdiction commerciale ni éducative, et les règles d'usage ne contiennent aucune
règle propre aux produits éducatifs. CC BY 4.0 ne contient pas de clause
« non commerciale » (contrairement à CC BY-NC). Sa seule condition principale est la citation (§3).

**Incertitude restante.** Elle dépend de la réponse.

> Territoires : ☐ RDC seulement ☐ RDC + autres pays : ____________ ☐ Pas encore décidé
> Modèle : ☐ Pilote gratuit, puis payant ☐ Toujours gratuit ☐ Pas encore décidé

## F. Avis d'un juriste (ancienne Q10)

**Question.** Voulez-vous consulter un juriste, et à quel moment ?

**Pourquoi.** Trois points restent hors de portée des sources publiques :
- les droits de la voix des locuteurs ;
- le droit d'auteur sur des images générées par IA en droit congolais ;
- l'absence de licence claire sur le modèle de voix.

**Réponse recommandée.** Avant toute diffusion publique ou payante. Pour le pilote fermé, le risque résiduel semble
acceptable à condition que les blocs A et B soient répondus et que la page de crédits (bloc C) soit en place. C'est
une appréciation de risque, pas un avis juridique.

**Preuves.** Voir les blocs C et D. Dans la cession d'OpenAI, les mots « if any » montrent que la protection des images
IA par le droit d'auteur n'est pas garantie.

**Incertitude restante.** Elle ne sera levée que par un juriste.

> ☐ Oui, avant le pilote ☐ Oui, avant la diffusion publique ou payante ☐ Non, j'accepte le risque résiduel

---

## Réponses du propriétaire

Ne pas remplir par un agent.

- Date : ____________ Nom : ____________
- Commentaires : ______________________________________________
- ☐ J'ai répondu à tous les blocs (A à F). G4 peut être réévalué. Ce n'est pas encore fermé : la décision finale
  reste la vôtre, après la mise en place des actions choisies.

*Note pour le dossier (facultatif, sans incidence sur la conclusion de Q1) :* type de compte ChatGPT utilisé pour les
illustrations : ☐ Plus/Pro ☐ Business/Enterprise ☐ Autre : ____
