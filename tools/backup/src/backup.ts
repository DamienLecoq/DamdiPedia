// npm run backup -- <dossier> : the export of every account and the stored files, into the
// folder of the backup repository. SUPABASE_URL and SUPABASE_SECRET_KEY come from the workflow.
import { resolve } from 'node:path';
import { runBackup } from './backup-lib';
import { setting } from './settings';

const out = process.argv[2];
if (!out) {
  console.error('Usage : npm run backup -- <dossier de la sauvegarde>');
  process.exit(1);
}

const report = await runBackup({
  url: setting('SUPABASE_URL'),
  secretKey: setting('SUPABASE_SECRET_KEY'),
  out: resolve(out),
});
console.log(
  `Sauvegarde : ${report.accounts} compte(s), ${report.entries} fiche(s), ${report.files} fichier(s) joint(s).`,
);
if (report.missing > 0) {
  console.log(
    `::warning::${report.missing} fichier(s) joint(s) introuvable(s) dans le stockage : voir LISEZMOI.md de chaque compte.`,
  );
}
