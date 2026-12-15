# Plan de travail et avancement

Ce fichier suit l'avancement, lot par lot. Le contenu de chaque étape et ses critères de fin sont dans la spec (`spec-v2.md`, partie 14). Les choix faits pendant chaque lot sont dans `decisions.md`.

Un lot est codé, testé et déployé, puis validé par l'utilisateur avant le suivant.

**Dernière mise à jour** : 2026-12-15.

## Ordre de travail

L'étape 2 est passée avant la fin de l'étape 1 : saisir chaque fiche à la main était trop lourd (décision du 2026-12-13).

| Ordre | Lot | État |
|---|---|---|
| 1 | Étape 0 : fondations | Fait. Reste : se connecter depuis le portable |
| 2 | Étape 1, lot 1 : espaces, types et fiches | Fait |
| 3 | Étape 2, lot 1 : capture, séances, Journal et « À ranger » | Fait |
| 4 | Étape 2, lot 2 : le Bibliothécaire | Fait |
| 5 | Étape 2, lot 3 : création guidée d'un espace | Fait |
| 6 | Étape 2, lot 4 : Étoffer, profil IA, réglages de l'IA | Fait : l'étape 2 est finie |
| 7 | Étape 1, lot 2 : relations, liens entrants, mentions @ | Fait |
| 8 | Étape 1, lot 4 : recherche plein texte, palette Ctrl+K | Fait |
| 9 | Étape 1, lot 6 : historique des versions, corbeille | Fait |
| 10 | Étape 1, lot 3 : vues tableau et galerie, champ « Lien vers une fiche » | Fait |
| 11 | Étape 1, lot 5 : fichiers (PDF, TXT, images) et liens YouTube et GitHub | Fait |
| 12 | Étape 1, lot 7 : export ZIP et sauvegarde hebdomadaire | Fait (première sauvegarde le 2026-12-15) |
| 13 | Étape 1, lot 8 : PWA installable | Fait : l'étape 1 est finie |
| 14 | Étape 2, lot 5 : l'IA connaît les vues et le champ « Lien vers une fiche » | Fait (validé le 2026-12-15) |
| 15 | Importer une sauvegarde | Déployé, en test |
| 16 | Étape 3 : compétences | À découper en lots au début de l'étape |
| 17 | Étape 4 : mémoire et connecteur | À découper |
| 18 | Étape 5 : entraînement | À découper |
| 19 | Étape 6 : vues et blocs spéciaux | À découper |
| 20 | Étape 7 : actions perso et automatisations | À découper |

## Lots ajoutés en cours de route

### Étape 2, lot 5 : l'IA connaît les vues et le champ « Lien vers une fiche »

Demandé par l'utilisateur le 2026-12-14, après le lot 3 de l'étape 1. Ce lot comble l'écart avec la spec (6.2 et P4) :
- la création guidée propose aussi des vues (tableau, galerie) avec leurs réglages : tri, filtres, regroupement, champs affichés, couverture ;
- elle peut proposer des champs « Lien vers une fiche », avec le type des fiches proposées ;
- le Bibliothécaire remplit ces champs (« Tears of the Kingdom » → série « The Legend of Zelda ») quand la fiche visée existe, sans jamais l'inventer ;
- plus tard, l'IA peut proposer d'ajouter une vue (`create_view`), toujours soumis à validation (spec 8.4) : pas dans ce lot (voir `decisions.md`).

Les évaluations sur le vrai Gemini consomment le quota gratuit, partagé avec l'app.

### Importer une sauvegarde

Demandé par l'utilisateur le 2026-12-15, après le lot 7 : la spec (13) prévoit l'export et la restauration manuelle, pas d'import dans l'app.
- Dans Réglages, « Importer une sauvegarde », à côté de « Tout exporter ». L'import accepte un ZIP de l'app ou le dossier `export/<compte>/` du dépôt de sauvegarde (même format : `data.json` et fichiers joints).
- Deux modes :
  - « Remplacer tout » : le compte revient à l'état de la sauvegarde. Avant d'effacer quoi que ce soit, l'app fait un export automatique de l'état actuel ;
  - « Ajouter ce qui manque » : seuls les espaces, types, fiches et fichiers absents reviennent, rien n'est écrasé. Utile pour une fiche sortie de la corbeille depuis plus de 30 jours.
- Testé sur la vraie base locale dans les deux modes, et isolé par compte.

### Pièces jointes des captures

Les photos et les fichiers joints à une capture, puis rattachés à la séance, ne font pas partie du lot 5 : le lot 5 couvre les fichiers des fiches. Ils viendront avec le Bibliothécaire qui sait lire les photos (étape 4 ou 5), ou plus tôt si le besoin se fait sentir à l'usage.
