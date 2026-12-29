// npm run restore-files -- <dossier stockage> : puts the stored files of a backup back into the
// project given by SUPABASE_URL and SUPABASE_SECRET_KEY, once its base is restored
// (docs/restauration.md). Into R2 with R2_ENDPOINT, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY,
// from a token that may write.
import { resolve } from 'node:path';
import { r2Store, restoreFiles } from './backup-lib';
import { r2Settings, setting } from './settings';

const folder = process.argv[2];
if (!folder) {
  console.error('Usage : npm run restore-files -- <dossier stockage de la sauvegarde>');
  process.exit(1);
}

const r2 = r2Settings();
if (!r2) {
  console.log(
    'Réglages R2 absents : les fichiers vont dans le stockage de Supabase, et l’application les passe sur R2 quand leur compte l’ouvre.',
  );
}
const report = await restoreFiles({
  url: setting('SUPABASE_URL'),
  secretKey: setting('SUPABASE_SECRET_KEY'),
  folder: resolve(folder),
  files: r2 ? r2Store(r2) : undefined,
});
console.log(`Fichiers remis en place : ${report.uploaded}.`);
if (report.unknown.length > 0) {
  console.log(`Sans ligne dans la table files, laissés de côté : ${report.unknown.join(', ')}`);
}
