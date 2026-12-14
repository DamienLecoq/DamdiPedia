// npm run restore-files -- <dossier stockage> : puts the stored files of a backup back into the
// project given by SUPABASE_URL and SUPABASE_SECRET_KEY, once its base is restored
// (docs/restauration.md).
import { resolve } from 'node:path';
import { restoreFiles } from './backup-lib';
import { setting } from './settings';

const folder = process.argv[2];
if (!folder) {
  console.error('Usage : npm run restore-files -- <dossier stockage de la sauvegarde>');
  process.exit(1);
}

const report = await restoreFiles({
  url: setting('SUPABASE_URL'),
  secretKey: setting('SUPABASE_SECRET_KEY'),
  folder: resolve(folder),
});
console.log(`Fichiers remis en place : ${report.uploaded}.`);
if (report.unknown.length > 0) {
  console.log(`Sans ligne dans la table files, laissés de côté : ${report.unknown.join(', ')}`);
}
