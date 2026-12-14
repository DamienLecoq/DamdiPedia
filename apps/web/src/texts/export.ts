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
