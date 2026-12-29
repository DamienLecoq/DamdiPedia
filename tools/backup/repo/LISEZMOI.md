# Sauvegarde de DamdiPedia

Ce dépôt privé reçoit chaque jour une sauvegarde complète de DamdiPedia, faite par le workflow « Sauvegarde quotidienne » (onglet Actions). L'historique Git garde chaque jour : on peut revenir à n'importe quelle sauvegarde passée.

| Dossier     | Contenu                                                                                                                                                                                                           |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base/`     | La base de données : `data.sql` (toutes les lignes), `schema.sql` et `roles.sql` (pour information), `migrations.txt` (les migrations appliquées) et `version-app.txt` (la version du code de l'app à ce moment). |
| `stockage/` | Une copie exacte des fichiers joints, gardés sur Cloudflare R2 (dans le stockage de Supabase avant le 2026-12-29) : `files/<id du compte>/<id du fichier>`.                                                       |
| `export/`   | Pour chaque compte, le même contenu que « Tout exporter » : les fiches en Markdown, lisibles sans l'app, leurs fichiers joints, et `data.json`.                                                                   |

La procédure de restauration est dans le dépôt de l'app : `docs/restauration.md`.

Ne rends jamais ce dépôt public : il contient toutes tes données.
