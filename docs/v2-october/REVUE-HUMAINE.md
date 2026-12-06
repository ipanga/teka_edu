# Octobre 2026 : guide de relecture humaine

Pour la propriétaire et les relectrices et relecteurs qualifiés. Préparé le 7 décembre 2026 par Claude Code.
Aucune de ces étapes ne peut être faite par un agent. Rien n’est relu par un humain, rien n’est écouté, rien n’a
de droits validés, rien n’est publié.

## Où relire

Page statique hors ligne :
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/v2-october-2026/review-v1/index.html`.
Elle n’est servie par aucun serveur. Pour l’ouvrir en local, on peut lancer par exemple
`python3 -m http.server 4395` depuis ce dossier. Le port 4391 est réservé à d’autres pages.

La page a des onglets par niveau : leçons, nouvelles images et écoute. Les décisions sont gardées par empreinte
SHA-256, puis exportées avec le bouton « Exporter ».

## Ordre conseillé

1. **Leçons signalées.** Commencer par `AI-REVIEW-FINDINGS.md`, section « Not fixed ». La lecture se fait par une
   ou un enseignant de cycle 1.
2. **Les 18 images générées.** Il y a 6 parties du corps en PS, 3 scènes au robinet en MS, 5 scènes au potager
   et 3 vues du dessus en GS, plus le plan de la cour. Vérifier :
   - le style du jardin d’Oka ;
   - qu’aucune image ne donne d’indice de réponse ;
   - les mains en PS : les pouces sont dessinés vers l’intérieur.
3. **Les 152 cartes dessinées localement** : formes, lettres, silhouettes, rangées, bandes numériques, plans.
   - La silhouette du seau n’a pas d’anse.
   - La balle est un simple disque.
   - Le f et le t minuscules se ressemblent.
4. **Écoute du français.** Il y a 952 enregistrements distincts, faits avec Piper, une voix synthétique, et non
   écoutés. Pour chacun, vérifier :
   - la prononciation, les liaisons et les élisions ;
   - le débit en PS ;
   - les noms de lettres (« la lettre t », « la lettre h ») ;
   - les syllabes (« pou, sin »).
5. **Sons réels.** Trois sons sont à produire (`media/needs-sound-asset.tsv`) : les phonèmes /p/ et /m/ en GS. La
   voix de synthèse ne les remplace pas.
6. **Tests enfant supervisés et tests sur appareils.** Ils se font comme pour septembre et décembre (`docs/v2-december/REVUE-HUMAINE.md`).
