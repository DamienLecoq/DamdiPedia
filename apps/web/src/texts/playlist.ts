import { VIDEO_TIME } from './transcripts';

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
  transcribeTitle: 'Transcriptions',
  transcribeHint: `Coche les vidéos dont l’IA écrira la transcription : elle les regarde depuis leur lien, une à une après l’import. ${VIDEO_TIME} Les transcriptions aident à bâtir le parcours et les exercices. Seules les vidéos publiques se transcrivent.`,
  transcribe: (title: string) => `Transcrire « ${title} »`,
  checkAll: 'Tout cocher',
  uncheckAll: 'Tout décocher',
  chosen: (count: number) =>
    count === 0
      ? 'Aucune vidéo à transcrire.'
      : count === 1
        ? '1 vidéo à transcrire.'
        : `${count} vidéos à transcrire.`,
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
  transcribing: (count: number) =>
    count === 1
      ? '1 transcription lancée : garde cet onglet ouvert pendant qu’elle se fait. Tu suis son avancée sur la fiche de la leçon.'
      : `${count} transcriptions lancées : elles se font une à une, garde cet onglet ouvert. Tu suis leur avancée sur la fiche de chaque leçon.`,
  transcribed: (count: number) =>
    count === 0
      ? ''
      : count === 1
        ? '1 vidéo était déjà transcrite.'
        : `${count} vidéos étaient déjà transcrites.`,
};

/** Import of one YouTube video (lot added to step 4): a « Leçon vidéo » of the space. */
export const videoImportText = {
  menu: 'Importer une vidéo YouTube',
  title: 'Importer une vidéo YouTube',
  intro:
    'La vidéo devient une fiche « Leçon vidéo » de cet espace, avec sa description en notes. Tu peux la faire transcrire pour nourrir les parcours, la Mémoire et les exercices.',
  address: 'Adresse de la vidéo',
  addressPlaceholder: 'https://www.youtube.com/watch?v=…',
  addressHint:
    'Un lien youtube.com ou youtu.be. Pour toute une playlist : « Importer une playlist YouTube ».',
  badAddress: 'Cette adresse n’est pas celle d’une vidéo YouTube.',
  read: 'Lire la vidéo',
  reading: 'Lecture…',
  notFound: 'Vidéo introuvable : elle est peut-être privée ou supprimée.',
  length: (duration: string) => `Durée : ${duration}`,
  transcribe: 'Transcrire la vidéo',
  transcribeHint: `L’IA la regarde depuis son lien. ${VIDEO_TIME} Garde l’onglet ouvert : tu suis l’avancée sur la fiche. Chaque passage de dix minutes compte dans le quota du jour.`,
  importLesson: 'Importer la leçon',
  importing: 'Import…',
  otherAddress: 'Autre adresse',
};
