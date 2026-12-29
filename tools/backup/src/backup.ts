// npm run backup -- <dossier> : the export of every account and the stored files, into the
// folder of the backup repository. SUPABASE_URL and SUPABASE_SECRET_KEY come from the workflow,
// with R2_ENDPOINT, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY for the files on R2.
import { resolve } from 'node:path';
import { r2Store, runBackup } from './backup-lib';
import { r2Settings, setting } from './settings';

const out = process.argv[2];
if (!out) {
  console.error('Usage : npm run backup -- <dossier de la sauvegarde>');
  process.exit(1);
}

const r2 = r2Settings();
if (!r2) {
  console.log(
    '::warning::Réglages R2 absents : seuls les fichiers encore dans le stockage de Supabase sont copiés.',
  );
}
const report = await runBackup({
  url: setting('SUPABASE_URL'),
  secretKey: setting('SUPABASE_SECRET_KEY'),
  out: resolve(out),
  files: r2 ? r2Store(r2) : undefined,
});
console.log(
  `Sauvegarde : ${report.accounts} compte(s), ${report.entries} fiche(s), ${report.files} fichier(s) joint(s).`,
);
if (report.missing > 0) {
  console.log(
    `::warning::${report.missing} fichier(s) joint(s) introuvable(s) dans le stockage : voir LISEZMOI.md de chaque compte.`,
  );
}
