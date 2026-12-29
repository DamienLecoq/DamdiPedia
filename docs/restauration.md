# Restaurer DamdiPedia depuis une sauvegarde

Cette procédure remet toutes les données dans un projet Supabase neuf : comptes, fiches, historique, captures, réglages et fichiers joints. Elle part de la sauvegarde quotidienne, dans le dépôt privé `damdipedia-sauvegarde` (spec, partie 13).

Compter une heure. Elle a été testée le 2026-12-14, voir la dernière partie.

## Avant de commencer : faut-il tout restaurer ?

| Situation | Que faire |
|---|---|
| Une fiche abîmée ou supprimée il y a moins de 30 jours | Pas de restauration : l'historique des versions de la fiche, ou la corbeille. |
| Retrouver un texte ou un fichier précis | Pas de restauration : ouvrir `export/<ton adresse>/` dans le dépôt de sauvegarde. Les fiches y sont en Markdown, leurs fichiers à côté. Pour un jour passé, choisir le commit dans l'historique du dépôt sur GitHub. |
| Une fiche supprimée pour de bon, ou tout le compte à remettre comme à une date donnée, la base étant intacte | Pas de restauration : dans l'app, Réglages → Tes données → **Importer une sauvegarde**, avec le dossier `export/<ton adresse>/` (ou un ZIP de « Tout exporter »). « Ajouter ce qui manque » ne ramène que ce qui n'existe plus ; « Remplacer tout » remet le compte dans l'état de la sauvegarde, après avoir téléchargé un export de l'état actuel. |
| La base est perdue ou abîmée dans son ensemble | La procédure ci-dessous. |

Il faut Docker Desktop (lancé) et Node, comme pour le développement (`docs/setup.md`, partie 0).

## 1. Récupérer la sauvegarde

```powershell
cd $HOME\Documents\git_repo
gh repo clone DamienLecoq/damdipedia-sauvegarde
cd damdipedia-sauvegarde
git log --oneline
```

`git log` liste une sauvegarde par jour (par semaine avant le 2026-12-29), la plus récente en haut. Pour revenir à un jour plus ancien (par exemple avant un bug qui a abîmé des données) : `git checkout <identifiant du commit>`.

Le dossier contient :

- `base/data.sql` : toutes les lignes de la base ;
- `base/version-app.txt` : la version du code de l'app au moment de la sauvegarde ;
- `base/migrations.txt` : les migrations appliquées ;
- `stockage/` : les fichiers joints ;
- `export/` : la version lisible, qui ne sert pas à la restauration.

## 2. Créer le projet Supabase neuf

Comme dans `docs/setup.md`, partie 1.1 : plan gratuit, région Europe, mot de passe de la base généré et noté. Noter aussi la référence du projet et la clé publishable.

Puis, dans le projet : Connect → **Session pooler** → copier l'adresse et y remplacer `[YOUR-PASSWORD]` par le mot de passe. On l'appelle ci-dessous « l'adresse de la base ».

Ne crée pas de comptes : ils reviennent avec les données (étape 4).

## 3. Mettre le schéma à la version de la sauvegarde

Dans le dépôt de l'app :

```powershell
cd $HOME\Documents\git_repo\DamdiPedia
git switch --detach (Get-Content ..\damdipedia-sauvegarde\base\version-app.txt)
npx supabase link --project-ref <référence du projet neuf>
npx supabase db push
git switch main
```

- `db push` demande le mot de passe de la base et applique toutes les migrations : tables, droits, bucket `files`, tâche de purge de la corbeille.
- Vérifier que la dernière migration appliquée est la dernière ligne de `base/migrations.txt`. Sinon, la base sauvegardée avait une migration de plus ou de moins : prendre le commit de l'app qui a exactement ces migrations (`git log -- supabase/migrations`).

## 4. Remettre les données

Avec Docker, sans rien installer de plus :

```powershell
cd $HOME\Documents\git_repo\damdipedia-sauvegarde
docker run --rm -v "${PWD}\base:/base" postgres:17 psql "<adresse de la base>" -v ON_ERROR_STOP=1 --single-transaction -f /base/data.sql
```

- Le dossier `base` est prêté au conteneur (`-v`), qui lit le fichier tel quel. Ne pas passer le fichier par un tube (`Get-Content … |`) : PowerShell 5.1 abîmerait les accents.
- `--single-transaction` : à la moindre erreur, rien n'est écrit. On corrige, puis on relance la même commande.
- Le fichier commence par `SET session_replication_role = replica` : les déclencheurs ne tournent pas pendant la copie. Les versions des fiches ne sont donc pas dupliquées, et les comptes restaurés ne reçoivent pas une seconde fois leurs types système.
- Les sessions de connexion ne sont pas sauvegardées : il faudra se reconnecter, ce qui est voulu.

## 5. Remettre les fichiers joints

Depuis le 2026-12-29, les fichiers sont sur Cloudflare R2, à part de la base : si le bucket `damdipedia-fichiers` est intact, il n'y a rien à remettre, passer à la partie 6. Les comptes restaurés gardent leurs identifiants, donc les fichiers leurs adresses.

Sinon (bucket perdu ou vidé) :

1. Recréer le bucket s'il le faut (`docs/setup.md`, 12.2), puis créer un jeton R2 en **Object Read & Write**, limité au bucket (12.3).
2. Une clé secrète du projet : Project Settings → API Keys → **Secret keys** → copier la clé `default` (`sb_secret_…`).

```powershell
cd $HOME\Documents\git_repo\DamdiPedia
$env:SUPABASE_URL = "https://<référence du projet>.supabase.co"
$env:SUPABASE_SECRET_KEY = "<clé secrète>"
$env:R2_ENDPOINT = "https://<Account ID>.r2.cloudflarestorage.com"
$env:R2_ACCESS_KEY_ID = "<Access Key ID du jeton>"
$env:R2_SECRET_ACCESS_KEY = "<Secret Access Key du jeton>"
npm run restore-files --workspace @damdipedia/backup -- ..\damdipedia-sauvegarde\stockage
Remove-Item Env:SUPABASE_SECRET_KEY, Env:R2_ACCESS_KEY_ID, Env:R2_SECRET_ACCESS_KEY
```

Attendu : « Fichiers remis en place : N », N étant le nombre de fichiers de `stockage/`. Chaque fichier retrouve sa place et son type, d'après sa ligne dans la table `files`. Un fichier sans ligne est nommé et laissé de côté. Révoquer ensuite le jeton en écriture (page R2 → **Manage** à côté de **API Tokens**).

Sans les trois réglages `R2_…`, les fichiers vont dans le stockage de Supabase, et l'app les passe sur R2 quand leur compte l'ouvre.

## 6. Rebrancher l'app sur le projet neuf

1. Supabase, comme dans `docs/setup.md` : SMTP Gmail (1.2), modèle d'e-mail avec le code (1.3), inscriptions fermées (1.4), Site URL (1.6), jeton pour la CI (1.7). Sauter la création des comptes (1.5).
2. GitHub, dépôt de l'app, Settings → Secrets and variables → Actions :
   - variables `SUPABASE_PROJECT_REF` et `SUPABASE_PUBLISHABLE_KEY` : celles du projet neuf ;
   - secret `SUPABASE_ACCESS_TOKEN` : le jeton créé en 1.7.
3. Actions → CI → **Run workflow** sur `main` : l'app est reconstruite et redéployée vers le projet neuf.
4. Dépôt de sauvegarde, mêmes menus : secrets `SUPABASE_DB_URL` (adresse de la base) et `SUPABASE_SECRET_KEY`, variable `SUPABASE_URL` ; les secrets `R2_…` seulement si le jeton de lecture a changé. Sinon la sauvegarde du lendemain échouera.

## 7. Vérifier

1. Se connecter à l'app avec son adresse habituelle : le code arrive comme avant.
2. Les espaces et les fiches sont là. Comparer le nombre de fiches d'un espace avec `export/<ton adresse>/fiches/<espace>/`.
3. Ouvrir une fiche qui a un PDF : le fichier s'ouvre. Chercher un mot du PDF avec Ctrl+K : la page est trouvée.
4. Corbeille, historique d'une fiche, « À ranger » : comme avant.

## Test de la procédure (2026-12-14)

La procédure a été jouée sur le PC, entre deux piles Supabase locales, avec les commandes du workflow de sauvegarde :

- un compte de test rempli de tout ce que l'app sait faire : deux espaces, deux types avec des champs, six fiches (dont une mention, un lien « Série », une fiche en corbeille), une séance tirée d'une capture, une capture en attente, un PDF avec ses pages lues, une image, une vue galerie, un détail de lien YouTube, des notes pour l'IA ;
- le dump des données et la sauvegarde des fichiers, comme le workflow ;
- une seconde pile neuve, migrations appliquées, puis les étapes 4 et 5.

Résultat :
- les 18 tables de l'app, les comptes et leurs identités comptent exactement les mêmes lignes dans les deux bases ;
- le compte se connecte avec le même identifiant et lit ses fiches, corbeille comprise ;
- la recherche trouve un mot de la page 2 du PDF ;
- les deux fichiers se lisent avec les droits du compte, avec leur type, et leurs liens signés marchent.

Les seules différences avec une vraie restauration : la base est un projet hébergé (adresse du pooler au lieu de la pile locale), et le schéma vient de `db push` au lieu du démarrage de la pile locale. Ce sont les mêmes migrations.
