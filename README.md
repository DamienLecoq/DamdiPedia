# DamdiPedia

Journal de bord personnel : on y note ce qu'on fait et ce qu'on apprend (Unreal Engine, guitare, japonais, jeux vidéo, école…). L'IA aide à ranger les notes et à générer des entraînements.

- Spec : [docs/spec-v2.md](docs/spec-v2.md)
- Mise en route (comptes, secrets, déploiement) : [docs/setup.md](docs/setup.md)
- Décisions : [docs/decisions.md](docs/decisions.md)

La v1 est archivée dans la branche `v1`.

## Structure

| Dossier           | Contenu                                                     |
| ----------------- | ----------------------------------------------------------- |
| `apps/web`        | Application React (Vite, Tailwind), servie par un Worker    |
| `workers/api`     | Worker Cloudflare : jeton Supabase, limite de débit, Gemini |
| `packages/shared` | Types et schémas partagés (configuration, API, IA)          |
| `supabase`        | Configuration, migrations, tests RLS, modèle d'e-mail       |

## Bibliothèque sous licence LGPL

Les photos HEIC sont lues par [libheif-js](https://github.com/catdad-experiments/libheif-js) (libheif, LGPL-3.0), utilisée sans modification et chargée depuis ses propres fichiers.

## Commandes

Node.js 26 (LTS), 22.22 au minimum.

```sh
npm ci              # installer
npm run dev:api     # API en local (port 8787)
npm run dev         # app en local (port 5173)
npm run lint        # ESLint + Prettier
npm run typecheck   # TypeScript
npm test            # Vitest
npm run build       # build de l'app
npm run db:start    # base locale (Docker), puis npm run db:test, npm run db:stop
```
