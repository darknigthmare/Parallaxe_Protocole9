## Standard de compte rendu — à chaque livraison
Demande permanente de l’utilisateur. Terminer chaque compte rendu par :
1. **Progression** : les trois mesures et l’évolution données par `npm run progress`, plus l’écart depuis le lot précédent. Ne jamais estimer un pourcentage à la main.
2. **Suggestions** : trois à cinq actions classées par intérêt, avec pour chacune le gain pour le joueur et ce qui la bloque. Mettre en tête celle qui est recommandée.

Quand une fiche devient jouable, l’ajouter avec sa preuve dans `docs/progression.json`. Ne pas y inscrire une version partielle ni un essai humain non réalisé. Meshy : refusé par l’utilisateur le 22 décembre 2026, ne pas le lancer ni le reproposer sans nouvelle demande.

## Reprise Équipe — 22 décembre 2026
Base eacaaa5. Lire `docs/QA_EQUIPE_20261222.md`. `heading` est la direction du déplacement vue par le marcheur ; corps, reflet et historique reçoivent le même. La bouche suit l’état public « parle », jamais le contenu d’une voix. Action `hall` : seulement après une traversée gagnée, jamais dans la position du bâtiment. `hall_stretch` est rendu par `corridor-stretch.ts` mais reste absent du catalogue : ne pas l’ajouter sans relevé d’essai de confort d’une personne. `corridor.z()` convertit un z commun en z perçu ; tout nouvel objet placé d’après une position réseau à Saint-Clair doit passer par lui. Parties navigateur : `coop`, `finale`, `witness`, `trial`.

## Reprise Corps — 22 décembre 2026
Base d78c887. Lire `docs/QA_CORPS_20261222.md`. `inspector-anatomy.ts` porte les formes et la marche, `avatar.ts` les états. Tout nouveau module importé par `avatar.ts` s’ajoute aux listes de `scene.geometry`, `shadow`, `comfort-image` et `export-inspector.mjs`. Les poses de gant sont des morphs de même topologie. Un saut de temps applique la pose exacte ; seul un petit pas continu est adouci. Un reflet reçoit la même `phase` que son corps. Le mannequin ne respire ni ne cligne. Relancer `node scripts/export-inspector.mjs` si le corps change. Fin « Dernier témoin » : `node tests/browser-modes.mjs witness`.

## Reprise Bible — 22 décembre 2026
Base 685864c. Lire `docs/QA_BIBLE_20261222.md`. Les règles d’équipe (`RunRules`) sont facultatives : ne jamais modifier le premier tirage, ni combiner un effet de pièce entière. `run.second` est aussi secret que le premier cas. P0 (`presence.ts`) est publique, avance côté serveur et n’est jamais une anomalie ni un support inspectable. Une photo ne part qu’après le verdict et n’est servie que par `?photos=1`. Le canal de proximité est un gain d’écoute, pas un secret. `profile.ts` ne débloque que des textes et des couleurs. Post-traitement : exposition fixe, rien qui varie dans le temps. Départ de passage : chaque slot a sa place, ne pas remettre tout le monde à x=0. Tests : `test:modes`, `test:comfort`, `test:scene`, `test:browser-modes` (`coop` ou `finale` pour une moitié). Classeur Excel non régénéré.

## Reprise Météo — 22 décembre 2026
Base e5d0900. Lire `docs/QA_METEO_20261222.md`. Six lieux sélectionnables, campagne toujours à trois secteurs. `weather.ts` est public et déterministe : ne jamais y lire le cas, les effets ou l’identifiant d’un inspecteur, ni en faire une preuve. `weather-world.ts` porte tous les shaders ; `seaHeight` doit rester le miroir CPU des vagues GLSL. La qualité ne change que le détail de calcul. Ne pas ajouter de son de pluie à Saint-Clair : c’est un son inspecté. Conditions des trois fins : `availableEpilogues`, données publiques seulement. Tests : `test:weather`, `test:records`, `test:browser-records`. Classeur Excel non régénéré pour ce lot.

## Reprise Navigation — 17 novembre 2026
Base 112e496. `dialog-focus.ts` possède le focus du panneau supérieur et restaure les attributs inert. `ControllerNavigation` appelle ce contrôleur unique ; ne pas réintroduire un second piège de focus dans Game. Une alerte graphique prend priorité sur le clavier virtuel. Échap consommé ne doit pas remonter aux commandes de jeu ; keyup continue à relâcher le talkie. Le rappel d’incident appartient au DOM du menu ouvert. Tester menuElements avec sections fermées, boutons désactivés et tabindex négatifs. Les axes invalides désarment les deux portes manette jusqu’au neutre.
`test:menus`, `test:browser-menus`, toutes les suites existantes et le validateur Navigation sont requis ; vérifier la vraie interaction, pas seulement la présence DOM. Les compétences de reprise renvoient maintenant à `docs/current-delivery.json`. Pas de certification lecteur d’écran ou manette physique déduite des tests.

## Point de reprise Collecte — 17 novembre 2026
Base c0c55ac. Lire `docs/current-delivery.json`, `docs/QA_COLLECTE_20261117.md` et l’onglet Collecte. Les supports de consigne restent au mur : conservation d’une copie locale, pas retrait de l’original. Leur lecture n’est pas une anomalie ni une action serveur. Le lecteur se ferme au changement de passage et les anciens callbacks ne doivent pas conserver une autre consigne.
La sauvegarde v2 inclut les cinq identifiants publics ; v1 reste compatible. Fusionner les consignes existantes, ne pas les effacer. Tester refus de lecture, échec de troisième écriture, rollback incomplet et récupération ancienne. La copie dans le carnet reste accessible. Ne pas confondre ce lot avec les cinématiques finales non implémentées.

## Point de reprise cumulatif — 17 novembre 2026
Lire d’abord `docs/current-delivery.json` : il désigne le dernier classeur et le registre cumulé des 28 lots. `docs/parallaxe-open-work-20261101.json` reste le registre historique des 600 clés, pas le pointeur du dernier complément. Ne pas écraser les anciennes éditions.

Lot dossiers : `src/game/mission-records.ts`, `app/mission-records.tsx`, `docs/QA_DOSSIERS_PARCOURS_20261117.md`. Les consignes sont communes, conservées explicitement et séparées des anomalies. Aucun bilan avant fin ; utiliser uniquement les compteurs publics. Ne pas appeler ces textes des cinématiques ou des objets 3D collectés. Tests : `test:records`, `test:browser-records`, règles, parcours HTTP et `validate-records-workbook.py`. Les preuves navigateur logiciel ne remplacent pas les réceptions physiques.

## Lot chantiers — manette, sauvegardes, mesures (12 novembre 2026)
Base `a73add4`. Lire `docs/QA_CHANTIERS_20261112.md` et `docs/CHANTIERS_20261112.md`. Trois modules originaux sans dépendance : `gamepad-menu.ts`, `training-backup.ts`, `performance-capture.ts`. Garder le neutre après interruption, le contexte de session/PTT et le focus du panneau courant. L’export ne contient jamais une réponse, seed, consentement, identité ou jeton ; preview/confirmation/rollback ne doivent pas être contournés. La mesure doit rester en référence solo **et** référence réelle de scène, jamais une inspection coopérative. Le reset des compteurs Three.js ne doit pas effacer les captures de miroir. `npm run test:workstreams`, suites existantes et validateur Excel sont requis. Aucune mesure hardware ou réception humaine inventée ; 119/120 et 600 lignes ouvertes restent distincts.

## Lot accessibilité — 12 novembre 2026
Base `a78c651`. Catalogue inchangé : 119/120. Lire `docs/QA_ACCESSIBILITE_20261112.md`. Réglages caméra et clavier locaux dans `src/game/accessibility.ts` ; `npm run test:accessibility` protège migration, touches réservées, saisie et PTT. Le FOV ne modifie jamais positions/collisions ; ne pas confondre réglages de confort et recette humaine de hall_stretch. La caméra ne comporte toujours pas de head-bob forcé.

## État courant — 12 novembre 2026
119 concepts au catalogue ; `hall_stretch` seul reste exclu avant validation de locomotion/confort humain. Cinq lieux sélectionnables, campagne toujours à trois secteurs. Source courante : `docs/parallaxe-open-work-20261101.json`, qui donne les chemins Excel/gap. Base du lot O9 : `4db8e6ec7b66c91463024127cbde93f09d30c442`. Lire `docs/QA_OBSERVATOIRE_20261112.md` ; consulter la CI du SHA exact, pas un succès ancien.

Conserver les garde-fous précédents : voix nominative uniquement consentie et révocable, aucune capture/TTS externe pour les anomalies ; C9 projette les vraies géométries du corps et ne modifie pas ses articulations ; fraîcheur des poses en temps monotone. O9 ouvre des volets publics mais garde son horizon privé. L’observatoire reste optionnel, pas un quatrième secteur de campagne.

## Skills locaux à charger selon la tâche
Cinq workflows originaux sont présents dans `.agents/skills` (Codex) et `.claude/skills` (Claude), avec copies identiques et manifeste `.ai-tools/project-skills.json` :
- `p9-reprise` : branche, état courant et sélection du lot ;
- `p9-anomalies` : fidélité aux fiches A/B et preuve jouable ;
- `p9-scene` : rendu, géométrie, ressources et recette GPU ;
- `p9-coop-radio` : états publics/privés, commandes et voix ;
- `p9-livraison` : tests, Excel, archives et SHA.
Lire le SKILL.md utile avant d’agir. Exécuter `npm run test:skills` après modification de ces fichiers. Les références Spec Kit/Superpowers/Game Studios restent distinctes : ne pas annoncer un plugin chargé sans preuve d’activation du client. Voir `docs/SKILLS_AUDIT_20261112.md`.

# Consignes de développement — PARALLAXE

## Commencer par la bonne révision

Lire `README.md`, `package.json`, `package-lock.json` et [le guide du projet](docs/GAMEDEV_GUIDANCE.md). Vérifier la branche, le commit de départ et les changements déjà en cours avant toute modification.

L'examen initial des guides portait sur la base GitHub 0.2.1. Les sources du Site 0.4.0 ont maintenant été récupérées au commit `6c8784e0cf5d64f6386f3448434b0bc659d3fc15`, puis comparées à la PR #2 après `2ec5d3a343f3cdd0e86f729d7b0cb1c6c622bd65`. La version historique consolidée **0.4.1 du 29 octobre** conservait les quatre lieux et 96 anomalies ainsi que les corrections de sessions, radio et commandes. Lire le [relevé des sources](docs/SOURCE_RECONCILIATION_2026-10-29.md) et les [preuves historiques 0.4.1](docs/qa-final-v0.4.1.json). Ne pas remplacer ce contenu par les archives historiques 0.2.1.

## Moteur et sélection des guides

Le jeu utilise **Three.js / TypeScript**, une interface React, Web Audio / WebRTC, les règles partagées de `src/game/`, un serveur Node portable et un backend Cloudflare D1. Les versions verrouillées relevées sont Three.js 0.186.1, React 19.2.6 et TypeScript 5.9.3 ; relire le verrouillage lors d'une reprise.

Les références de `awesome-gamedev-agent-skills` sont recensées avec commit et empreintes dans [gamedev-sources.json](docs/gamedev-sources.json). Pour chaque tâche, sélectionner seulement les fiches utiles dans la table du guide, les lire à cette révision, puis adapter leurs principes aux API du projet. Les documents locaux restent utilisables quand l'amont est indisponible ; signaler alors la référence non consultée.

Conserver le moteur, les versions, la direction artistique et les deux cibles existantes. Les exemples Godot/Unity des fiches transversales ne sont pas des API TypeScript. Le catalogue consulté ne fournit pas notre coopération ni le transport vocal WebRTC. Ne pas installer tout le catalogue, ajouter un moteur, migrer une bibliothèque ou remplacer les personnages procéduraux pour satisfaire un exemple de guide.

## Invariants du jeu

- **Vérité serveur :** utiliser `projectRoom()` pour les réponses réseau. Ne pas diffuser l'objet `Room`, la graine, la réponse cachée, les perceptions des autres inspecteurs ou les empreintes de leurs jetons.
- **Consensus :** respecter l'unanimité, la présence de toute l'équipe et les transitions existantes. Après une absence d'au moins 45 secondes, invalider les anciens votes et calculer la succession du chef parmi les inspecteurs restés présents avant de rafraîchir la présence ; aucune reconnexion ne doit rétablir un diagnostic ou une priorité périmés.
- **Intention du joueur :** `start`, `next` et `vote` portent le `decisionEpoch` observé dans le rendu, avec l'identité du salon concerné. Ne jamais remplacer ce contexte par la dernière valeur serveur pendant un réessai. Une décision ancienne renvoie 409 avec `projectRoom()` après persistance du nettoyage de session ; demander une nouvelle décision explicite. Les réponses d'une session abandonnée ne doivent pas restaurer ses identifiants.
- **Anomalies :** chaque cas possède une référence normale, un lieu compatible, une preuve observable et une comparaison explicite. Les codes, heures ou flèches variables se comparent entre joueurs du même passage. Réinitialiser intégralement les effets entre deux passages.
- **Voix :** capture uniquement après activation explicite, microphone initialement muet, écoute sans capture conservée. Une autorisation tardive annulée doit fermer ses pistes. Couper la transmission au relâchement, à la perte de focus, au masquage, à la sortie et à la limite de 30 secondes ; une manette maintenue ne la réactive pas sans relâchement. Invalider aussi les négociations, réessais et callbacks RTC après extinction ou remplacement de la connexion. Annuler immédiatement une calibration au changement de session ; une ancienne réponse ou fin de tâche ne doit pas modifier la nouvelle.
- **Commandes :** une pause, une modale, un verdict, un changement de session ou une perte de focus invalide les gestes de déplacement et de regard. Réinitialiser les actions et leurs origines avant le retrait des contrôles ; rejeter les anciens événements et traiter la perte de capture sans annuler le geste d'un autre pointeur.
- **Accessibilité :** conserver la calibration écrite, les preuves solo et les modes silencieux/confort. Une erreur WebRTC n'est jamais la preuve d'une anomalie.
- **Corps et reflets :** conserver le corps complet dans les captures de l'état normal, ainsi que les variations intentionnelles des anomalies prévues. Éviter la récursion des miroirs et restaurer les états temporaires même en cas d'erreur. Une qualité graphique réduite doit laisser chaque indice reconnaissable.
- **Progression :** préserver les migrations de sauvegardes, les secteurs validés de la traversée et les règles propres au lieu unique. Un ajout de décor ne doit pas modifier implicitement ces règles.
- **Contenu réel :** `src/game/catalog.ts` décrit les cas sélectionnables ; `docs/anomalies-design.json` et le classeur décrivent aussi des idées. Une idée documentée n'est pas une fonctionnalité jouable.

## Modifier et vérifier

Faire une modification ciblée, vérifier son effet observable, puis mettre à jour les preuves et le suivi concernés. Pour une correction de comportement, ajouter une régression seulement si elle protège le risque corrigé. Ne pas écrire de tests qui se bornent à relire la documentation.

| Domaine modifié | Contrôles existants à sélectionner |
| --- | --- |
| Règles, perceptions, sessions, sauvegardes | `npm test` ; ciblage avec `npm run test:resilience`, `npm run test:session-actions` ou `npm run test:session-adapters` |
| Commandes, gestes tactiles, pause et focus | `npm run test:movement` ; essai sur périphérique pour le comportement physique |
| Lieux, avatars, collisions, reflets | `npm run test:scene`, `npm run test:cabin`, `npm run test:inspection` + contrôle visuel sur GPU pour les pixels et indices |
| Radio et permissions | `npm run test:radio`, `npm run test:radio-ui`, `npm run test:radio-config` + écoute réelle si l'audio change |
| Contrats TypeScript | `npm run typecheck` |
| Cible hébergée | `npm run build` ; publication avec les sources et l’identité Sites conservées |
| Cible portable | `npm run build:local`, puis `npm run test:portable` |
| Paquet PC archivé | `npm run package:release`, puis `python3 tests/package-archive.test.py` depuis un checkout propre ; serveur lancé depuis une extraction neuve |
| Backend D1 | `npm run test:session-adapters` vérifie les handlers avec stockage CAS simulé ; `npm run test:network` vers une instance D1 de test pour valider le service réel |
| Documentation seule | Vérifier sources, chemins, JSON et cohérence des versions |

Les jobs CI, l'archive source et le paquet PC doivent utiliser le même SHA explicite. Le manifeste, `COMMIT.txt` et les empreintes rattachent les fichiers à cette révision.

La CI de `.github/workflows/ci.yml` est la référence des contrôles automatisés requis. Un test CPU de scène ou une simulation des API radio ne prouve ni qualité d'image, ni FPS, ni intelligibilité sur microphone réel, ni fonctionnement TURN entre réseaux. Pour chaque résultat, préciser commit, commande, environnement et limite. Garder « non exécuté » distinct de « réussi ».

Pour les performances, mesurer une scène reproductible sur le même appareil avant et après ; utiliser notamment `scene.getStats()`. Définir les budgets par cible à partir des mesures. Aucune promesse de FPS sans mesure.

## Livrer et reprendre

Employer [le modèle de PR](.github/pull_request_template.md) pour rendre les changements et leurs preuves vérifiables. Mettre à jour la conception, le catalogue, le suivi Excel et la documentation quand leur contenu change ; ne pas marquer une ligne terminée sur la seule existence d'un guide. Le générateur Excel utilise un outil d'édition absent des dépendances du jeu : signaler honnêtement un classeur non régénéré.

Conserver le SHA de la base, les sources exactes et les limites de validation. Une modification documentaire n'est pas une nouvelle version jouable. Le déploiement, les migrations de données et les services externes suivent la demande en cours ; la lecture d'un guide ne les déclenche pas.

<!-- BEGIN:shared-ai-tooling -->
## Outils de développement IA

Ce dépôt peut utiliser [Spec Kit](https://github.com/github/spec-kit),
[Superpowers](https://github.com/obra/superpowers) et, avec Claude Code,
[Claude Code Game Studios](https://github.com/Donchitos/Claude-Code-Game-Studios).

Lire le [guide d'intégration](.ai-tools/README.md) et les
[révisions de référence](.ai-tools/sources.json) avant leur première utilisation.

- **Spec Kit** : cadrer une fonctionnalité ou une évolution importante en
  spécification, plan et tâches ; réutiliser les documents et le suivi existants.
- **Superpowers** : choisir les pratiques pertinentes pour l'implémentation,
  le diagnostic, la revue et la vérification. Garder un seul plan de travail.
- **Claude Code Game Studios** : utiliser les agents spécialisés dans les
  sessions Claude Code pour les tâches de jeu concernées. Pour un autre type de
  projet, conserver cette possibilité sans imposer une organisation de studio.
- Adapter ces outils à la demande en cours et aux contrats du projet. Préserver
  l'architecture, les conventions, les consignes et les autorisations existantes.
- Vérifier leur disponibilité réelle avant d'annoncer une commande ou un plugin
  comme installé. Le guide fournit les étapes d'activation et un diagnostic local.

Ces consignes ajoutent des outils au projet ; leurs références externes ne
constituent pas une autorisation de modifier les permissions ou de publier.
<!-- END:shared-ai-tooling -->

<!-- BEGIN:assistant-skills -->
## Compétences de projet

- Appliquer [Ponytail](.agents/skills/ponytail/SKILL.md) aux tâches de code et de revue. Chercher la solution complète la plus simple et la vérifier.
- Suivre [Caveman](.agents/skills/caveman/SKILL.md) pour des réponses de travail concises dans la langue demandée. Préserver la précision, les explications demandées et le style des livrables.
- Pour retrouver une décision antérieure, consulter [Claude-Mem](.agents/skills/claude-mem/SKILL.md) dans le projet courant si le service est disponible. Sinon, utiliser la documentation et l’historique Git.

Respecter les préférences explicites de la session et les consignes du projet. Voir les [sources et conditions d’activation locale](.ai-tools/assistant-skills/README.md).
<!-- END:assistant-skills -->
