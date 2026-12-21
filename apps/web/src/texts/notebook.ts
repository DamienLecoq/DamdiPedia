/** The bridge to Gemini Notebook (spec 8.9). */
export const notebookText = {
  // The link of a space, in its settings and in its header.
  link: 'Lien Gemini Notebook',
  linkHint: 'L’adresse du carnet de cet espace, copiée depuis Gemini Notebook.',
  linkPlaceholder: 'https://notebooklm.google.com/notebook/…',
  badLink: 'Colle une adresse qui commence par https://, sans espace.',
  open: 'Gemini Notebook',
  openTitle: 'Ouvrir le carnet de cet espace dans Gemini Notebook',

  // The export.
  menu: 'Exporter pour Gemini Notebook',
  title: 'Exporter pour Gemini Notebook',
  intro:
    'Les fiches cochées forment un seul fichier Markdown. Ajoute-le comme source dans ton carnet pour réviser ou faire un examen blanc dessus.',
  none: 'Aucune fiche dans cet espace pour l’instant.',
  all: 'Tout cocher',
  noneChecked: 'Tout décocher',
  skills: 'Compétences',
  download: (count: number) =>
    count === 0
      ? 'Télécharger'
      : count === 1
        ? 'Télécharger la fiche'
        : `Télécharger les ${count} fiches`,
  untitled: 'Sans titre',
  close: 'Fermer',
  preparing: (done: number, total: number) => `Préparation : ${done} sur ${total}…`,
  done: 'Fichier téléchargé',
  doneBody: (name: string) =>
    `« ${name} » est dans tes téléchargements. Dans ton carnet, choisis « Ajouter une source », puis ce fichier.`,
  filesHint:
    'Les fichiers joints (PDF, PPTX…) ne sont que nommés : ajoute-les au carnet comme sources à part.',
  openNotebook: 'Ouvrir le carnet',
  again: 'Exporter d’autres fiches',
  entryDone: (name: string) => `« ${name} » est dans tes téléchargements.`,
  entryPreparing: 'Préparation du fichier…',
} as const;
