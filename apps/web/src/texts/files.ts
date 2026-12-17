import type { AddedFileKind } from '@damdipedia/shared';

/** Files of an entry (spec 8.8). */
export const filesText = {
  section: (count: number) => `Fichiers (${count})`,
  add: 'Ajouter un fichier',
  accepted: 'PDF, PowerPoint (.pptx), texte (.txt, .md) ou image, jusqu’à 50 Mo.',
  dropHere: 'Dépose tes fichiers pour les joindre à la fiche',
  kinds: { pdf: 'PDF', pptx: 'PowerPoint', txt: 'Texte', image: 'Image' } satisfies Record<
    AddedFileKind,
    string
  >,
  open: (name: string) => `Ouvrir « ${name} »`,
  openAtPage: (page: number) => `Ouvrir à la page ${page}`,
  download: (name: string) => `Télécharger « ${name} »`,
  remove: (name: string) => `Supprimer « ${name} »`,
  removeTitle: (name: string) => `Supprimer « ${name} » ?`,
  removeBody:
    'Le fichier est supprimé pour de bon : il ne passe pas par la corbeille. Le reste de la fiche ne change pas.',
  removeConfirm: 'Supprimer',
  uploading: 'Envoi…',
  uploadStopped: 'Envoi interrompu : supprime-le et ajoute-le à nouveau.',
  reading: 'Lecture du texte…',
  readingStopped: 'Lecture du texte interrompue.',
  readFailed: 'Le texte n’a pas pu être lu.',
  readAgain: 'Relancer la lecture',
  pdfPages: (count: number) =>
    count === 0
      ? 'aucun texte trouvé (document scanné ?)'
      : count === 1
        ? '1 page lue'
        : `${count} pages lues`,
  slides: (count: number) =>
    count === 0
      ? 'aucun texte trouvé'
      : count === 1
        ? '1 diapositive lue'
        : `${count} diapositives lues`,
  textRead: 'texte lu',
  textEmpty: 'fichier vide',
  addFailed: (name: string) => `« ${name} » n’a pas été ajouté.`,
  /** In the search results: where the words were found. */
  foundIn: (name: string, page: number | null, kind: string | null) =>
    page === null
      ? name
      : kind === 'pdf'
        ? `${name}, page ${page}`
        : kind === 'pptx'
          ? `${name}, diapositive ${page}`
          : name,
};
