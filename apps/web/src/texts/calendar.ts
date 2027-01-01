/** The calendar of days (step 14): what each day held, its mark and its words, and the recaps. */
const counted = (count: number, one: string, many: string) => `${count} ${count <= 1 ? one : many}`;

export const calendarText = {
  title: 'Calendrier',
  display: 'Affichage du calendrier',
  month: 'Mois',
  year: 'Année',
  today: 'Aujourd’hui',
  previousMonth: 'Mois précédent',
  nextMonth: 'Mois suivant',
  previousYear: 'Année précédente',
  nextYear: 'Année suivante',
  sessions: (count: number) => counted(count, 'séance', 'séances'),
  advances: (count: number) => counted(count, 'avancée', 'avancées'),
  onAverage: 'en moyenne',
  averageStars: (average: string) => `${average} étoiles sur 5 en moyenne`,
  emptyMonth: 'Rien de noté ce mois-là.',
  emptyYear: 'Rien de noté cette année-là.',
  toGoals: 'Objectifs',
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
  andOthers: (count: number) => `et ${counted(count, 'autre', 'autres')}`,

  legendHeld: 'Quelque chose de fait ou de noté',
  legendMarks: 'Ta note, de 1 à 5 étoiles',

  monthRecap: 'Récap du mois',
  yearRecap: 'Récap de l’année',
  timeTitle: 'Temps par espace',
  sessionsBySpace: 'Séances par espace',
  noSpace: 'Sans espace',
  goalsTitle: 'Objectifs atteints',
  skillsTitle: 'Compétences',
  learned: (count: number) => counted(count, 'chose apprise', 'choses apprises'),
  entriesTitle: 'Fiches qui ont avancé',
  /** « Jeu · Fini », « Leçon vidéo · Vue ». */
  state: (type: string, state: string) => [type, state].filter(Boolean).join(' · '),
  bestTitle: 'Meilleures journées',
} as const;
