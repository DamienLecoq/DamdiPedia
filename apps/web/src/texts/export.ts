/** « Tes données » in the settings: the export of everything (spec 13). */
export const exportText = {
  title: 'Tes données',
  intro:
    'Un ZIP de tout ce que contient l’app : tes fiches en Markdown, lisibles sans l’app (avec Obsidian par exemple), leurs fichiers joints, et un fichier data.json avec toutes les données.',
  backup: 'Une sauvegarde complète part aussi chaque semaine dans un dépôt GitHub privé.',
  action: 'Tout exporter',
  preparing: 'Préparation de l’export…',
  reading: (done: number, total: number) => `Fichiers joints : ${done} sur ${total}…`,
  done: (name: string, size: string) => `Export téléchargé : ${name} (${size}).`,
  missing: (count: number) =>
    count === 1
      ? '1 fichier joint était introuvable : il est nommé dans LISEZMOI.md, à la racine du ZIP.'
      : `${count} fichiers joints étaient introuvables : ils sont nommés dans LISEZMOI.md, à la racine du ZIP.`,
} as const;

/** « Importer une sauvegarde », in the same card (docs/plan.md). */
export const importText = {
  open: 'Importer une sauvegarde',
  title: 'Importer une sauvegarde',
  intro:
    'Choisis un ZIP fait par « Tout exporter », ou le dossier de ton compte dans la sauvegarde GitHub (export/<ton adresse>/).',
  pickZip: 'Choisir un ZIP',
  pickFolder: 'Choisir un dossier',
  reading: 'Lecture de la sauvegarde…',
  notABackup:
    'Ce n’est pas une sauvegarde de DamdiPedia : le fichier data.json est absent ou illisible.',
  summaryTitle: 'Que faire de cette sauvegarde ?',
  summary: (name: string, day: string) => `${name}, faite ${day}.`,
  counts: (spaces: number, entries: number, sessions: number, files: number) =>
    [
      plural(spaces, 'espace', 'espaces'),
      plural(entries, 'fiche', 'fiches'),
      plural(sessions, 'séance', 'séances'),
      plural(files, 'fichier joint', 'fichiers joints'),
    ].join(', ') + '.',
  add: 'Ajouter ce qui manque',
  addHint:
    'Seul ce que ton compte n’a plus revient : une fiche supprimée pour de bon, par exemple. Rien n’est écrasé.',
  replace: 'Remplacer tout',
  replaceHint:
    'Ton compte revient exactement à l’état de la sauvegarde : ce que tu as ajouté ou changé depuis disparaît. Un export de l’état actuel est téléchargé d’abord.',
  runAdd: 'Ajouter ce qui manque',
  runReplace: 'Exporter puis tout remplacer',
  otherBackup: 'Choisir une autre sauvegarde',
  exporting: 'Export de l’état actuel…',
  importing: 'Import des données…',
  files: (done: number, total: number) => `Fichiers joints : ${done} sur ${total}…`,
  doneTitle: 'Import terminé',
  done: (entries: number, spaces: number, files: number) =>
    entries + spaces + files === 0
      ? 'Rien ne manquait : ton compte avait déjà tout ce que contient cette sauvegarde.'
      : `Revenus : ${plural(entries, 'fiche ou séance', 'fiches et séances')}, ${plural(spaces, 'espace', 'espaces')}, ${plural(files, 'fichier joint', 'fichiers joints')}.`,
  savedFirst: (name: string) => `L’état d’avant est dans tes téléchargements : ${name}.`,
  missing: (names: string[]) =>
    names.length === 1
      ? `Un fichier joint manque à la sauvegarde, sa fiche le garde sans contenu : ${names[0] ?? ''}.`
      : `${names.length} fichiers joints manquent à la sauvegarde, leurs fiches les gardent sans contenu : ${names.join(', ')}.`,
  close: 'Fermer',
} as const;

function plural(count: number, one: string, many: string): string {
  return `${count} ${count <= 1 ? one : many}`;
}
