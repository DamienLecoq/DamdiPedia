import { formatClock, type YoutubeVideoBlocker } from '@damdipedia/shared';

/** Transcripts of recorded courses (spec 8.8). */
export const transcriptsText = {
  section: (count: number) => `Transcriptions (${count})`,
  add: 'Transcrire un cours',
  menu: 'Transcrire un cours (MP4)',
  accepted:
    'Une vidéo MP4 (ou .mov, .m4v) ou un son .m4a : seul le son est lu, dans ton navigateur, puis transcrit par morceaux de dix minutes. La vidéo n’est ni envoyée ni gardée.',
  duration: (seconds: number) => formatClock(seconds),
  waiting: 'En attente…',
  running: (done: number, total: number) =>
    total <= 1 ? 'Transcription…' : `Transcription : morceau ${done + 1} sur ${total}…`,
  stoppedAt: (doneS: number, durationS: number) =>
    doneS <= 0
      ? 'Transcription interrompue avant le premier morceau.'
      : `Transcription interrompue à ${formatClock(doneS)} sur ${formatClock(durationS)}.`,
  resumeHint:
    'Choisis à nouveau le même fichier : la transcription reprend là où elle s’est arrêtée.',
  resumeVideoHint: 'La transcription reprend là où elle s’est arrêtée, depuis le lien de la vidéo.',
  resume: 'Reprendre',
  retry: 'Réessayer',
  failed: (done: number, total: number) =>
    total <= 1 ? 'La transcription a échoué.' : `Le morceau ${done + 1} sur ${total} a échoué.`,
  kept: 'Ce qui est déjà transcrit est gardé.',
  language: (code: string) => LANGUAGES[code] ?? code,
  show: (name: string) => `Lire la transcription de « ${name} »`,
  hide: 'Replier',
  loading: 'Chargement de la transcription…',
  empty: 'Rien n’a été entendu dans ce qui est transcrit.',
  at: (seconds: number) => formatClock(seconds),
  remove: (name: string) => `Supprimer la transcription de « ${name} »`,
  removeTitle: (name: string) => `Supprimer la transcription de « ${name} » ?`,
  removeBody: (onYoutube: boolean) =>
    `La transcription est supprimée pour de bon, et les choses à savoir ne renvoient plus à ses moments. ${
      onYoutube
        ? 'La vidéo, elle, reste sur YouTube.'
        : 'Ton enregistrement, lui, n’a jamais quitté ton appareil.'
    }`,
  removeConfirm: 'Supprimer',
  dismiss: 'Fermer',
  noSound: (name: string) => `« ${name} » n’a pas de son à transcrire.`,
  unsupported: (name: string) =>
    `Le son de « ${name} » est dans un format que l’app ne lit pas (Opus, par exemple). Les vidéos dont le son est en AAC ou en MP3, comme la plupart des MP4, sont lues.`,
  notDecoded:
    'Ton navigateur n’a pas pu lire le son de ce morceau. Essaie avec Chrome ou Edge à jour.',
  unreadable: (name: string) => `« ${name} » n’est pas une vidéo MP4 lisible.`,
  startFailed: (name: string) => `La transcription de « ${name} » n’a pas commencé.`,
  notTheSame: (expected: number, chosen: number) =>
    `Ce n’est pas le même enregistrement : la transcription porte sur ${formatClock(expected)}, ce fichier dure ${formatClock(chosen)}.`,
  leaveWarning:
    'Garde cet onglet ouvert : la transcription s’arrête s’il se ferme (ce qui est fait est gardé).',
  // YouTube videos (lot added to step 4).
  transcribeVideo: 'Transcrire la vidéo',
  transcribeVideos: (count: number) => `Transcrire les ${count} vidéos`,
  videoOffer: (title: string | null) =>
    title
      ? `« ${title} » est une vidéo YouTube : l’IA peut la regarder et en écrire la transcription. ${VIDEO_TIME}`
      : `Cette fiche contient une vidéo YouTube : l’IA peut la regarder et en écrire la transcription. ${VIDEO_TIME}`,
  videoStarting: 'Préparation de la transcription…',
  videosFailed: 'Les vidéos n’ont pas pu être lues.',
  videoNotFound: (id: string) =>
    `La vidéo YouTube « ${id} » est introuvable : elle a peut-être été supprimée.`,
  videoBlocked: (title: string, blocker: YoutubeVideoBlocker) =>
    blocker === 'private'
      ? `« ${title} » n’est pas publique : l’IA ne peut regarder que les vidéos publiques.`
      : `« ${title} » est un direct pas encore fini : sa transcription sera possible une fois le direct terminé.`,
  /** For a transcript whose times may be wrong: made before, or by the fast model. */
  inexact: 'Faite par un modèle moins précis : ses moments peuvent être décalés.',
  again: 'Transcrire de nouveau',
  againWarning:
    'Garde cet onglet ouvert : l’ancienne transcription reste là jusqu’à ce que la nouvelle soit complète.',
  againKept: 'L’ancienne transcription reste là.',
  againShort: 'La nouvelle transcription s’est arrêtée en route.',
  openAt: (seconds: number) => `Ouvrir la vidéo à ${formatClock(seconds)}`,
  /** In the search results and the links of things to know. */
  moment: (name: string, seconds: number) => `${name}, ${formatClock(seconds)}`,
};

/** Measured: 25 s to 3 minutes a stretch, more when the first model has no calls left. */
export const VIDEO_TIME = 'Compte une à trois minutes pour dix minutes de vidéo.';

const LANGUAGES: Record<string, string> = {
  fr: 'français',
  en: 'anglais',
  ja: 'japonais',
  es: 'espagnol',
  de: 'allemand',
  it: 'italien',
  zh: 'chinois',
  ko: 'coréen',
  pt: 'portugais',
};
