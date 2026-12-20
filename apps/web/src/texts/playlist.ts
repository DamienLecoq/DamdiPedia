/** Import of a YouTube playlist (spec 8.8): a lesson per video, in order, seen or not. */
export const playlistText = {
  menu: 'Importer une playlist YouTube',
  title: 'Importer une playlist YouTube',
  intro:
    'Chaque vidéo devient une fiche « Leçon vidéo » de cet espace, dans l’ordre de la playlist. La prochaine étape te proposera la leçon suivante.',
  address: 'Adresse de la playlist',
  addressPlaceholder: 'https://www.youtube.com/playlist?list=…',
  addressHint: 'L’adresse contient « list= ». La playlist doit être publique ou non répertoriée.',
  badAddress:
    'Cette adresse n’est pas celle d’une playlist YouTube : elle doit contenir « list= ».',
  read: 'Lire la playlist',
  reading: 'Lecture…',

  by: (channel: string) => `par ${channel}`,
  videos: (count: number) => (count === 1 ? '1 vidéo' : `${count} vidéos`),
  truncated: (count: number) =>
    `La playlist est plus longue : seules les ${count} premières vidéos sont importées.`,
  empty: 'Cette playlist ne contient aucune vidéo publique.',
  again:
    'Si tu l’as déjà importée, seules les nouvelles vidéos s’ajoutent ; les leçons vues le restent.',
  importLessons: (count: number) => (count === 1 ? 'Importer 1 leçon' : `Importer ${count} leçons`),
  importing: 'Import…',
  otherAddress: 'Autre adresse',

  done: 'Playlist importée',
  added: (count: number) =>
    count === 0
      ? 'Aucune nouvelle leçon : tout était déjà là.'
      : count === 1
        ? '1 leçon ajoutée.'
        : `${count} leçons ajoutées.`,
  kept: (count: number) =>
    count === 0 ? '' : count === 1 ? '1 était déjà là.' : `${count} étaient déjà là.`,
  where:
    'Elles sont dans la galerie « Leçons vidéo » de l’espace. Sur la fiche de la playlist, « Construire un parcours » en tire des compétences à acquérir.',
  open: 'Voir la playlist',
};
