/** The calendar of days (step 14): what each day held, its mark and its words. */
const counted = (count: number, one: string, many: string) => `${count} ${count <= 1 ? one : many}`;

export const calendarText = {
  title: 'Calendrier',
  today: 'Aujourd’hui',
  previousMonth: 'Mois précédent',
  nextMonth: 'Mois suivant',
  sessions: (count: number) => counted(count, 'séance', 'séances'),
  advances: (count: number) => counted(count, 'avancée', 'avancées'),
  onAverage: 'en moyenne',
  emptyMonth: 'Rien de noté ce mois-là.',
  session: 'Séance',
  more: (count: number) => `+ ${count}`,
  withWords: 'un mot',

  dayPanel: 'Le jour choisi',
  chooseDay: 'Choisis un jour pour voir ce qu’il contient et lui donner une note.',
  future: 'Ce jour n’est pas encore là.',
  nothing: 'Rien de noté ce jour-là.',

  rating: 'Ta note',
  stars: (count: number) => `${count === 1 ? '1 étoile' : `${count} étoiles`} sur 5`,
  clearRating: 'Retirer la note',
  words: 'Un mot sur cette journée',
  wordsPlaceholder: 'Ce que tu veux en retenir…',
  /** Not sent yet: without a network, or after a sending that failed. */
  kept: 'Gardé sur cet appareil',

  sessionsTitle: 'Séances',
  progressTitle: 'Ce qui a avancé',
  addedTitle: 'Fiches ajoutées',
  isNew: 'nouvelle fiche',
  reached: 'Objectif atteint',
  level: (from: string, to: string) => `Niveau : ${from} → ${to}`,
  field: (label: string, from: string | null, to: string | null) =>
    to === null ? label : `${label} : ${from === null ? to : `${from} → ${to}`}`,
  worked: 'Travaillée',
  showOthers: (count: number) => `Afficher ${count === 1 ? 'l’autre' : `les ${count} autres`}`,
} as const;
