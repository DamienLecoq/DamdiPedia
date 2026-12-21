/** The next step (spec 6.7): one idea at a time, never a task to do. */
export const nextStepText = {
  todayTitle: 'Une idée pour la suite',
  panelTitle: 'Prochaine étape',
  nothing: 'Tout est coché, rien ne presse ici.',

  // The next thing to know.
  itemReason: 'La prochaine chose à savoir de',
  itemSeen: 'C’est vu',
  // Its lesson or page, from a path built on a source.
  itemWhere: 'À voir dans',
  itemAnd: ' et ',
  itemMore: (count: number) =>
    count === 1 ? ' et une autre ressource' : ` et ${count} autres ressources`,
  itemOpenLesson: 'Ouvrir la leçon',
  itemOpenPage: 'Ouvrir la page',
  // A thing to know whose lesson was seen.
  itemLessonSeen: 'Tu as vu',
  itemLessonSeenThen: ' : tu sais maintenant cette chose à savoir de',
  itemKnown: 'Je le sais',
  // The next lesson of a playlist.
  lessonReason: 'La leçon suivante de la playlist',
  lessonsLeft: (count: number) =>
    count === 1 ? ', la dernière à voir.' : ` : encore ${count} à voir.`,
  lessonOpen: 'Ouvrir la leçon',
  lessonSeen: 'C’est vue',
  // A difficulty of a recent session.
  difficultyReason: 'Noté dans ta séance du',
  difficultyDone: 'C’est réglé',
  // A level suggestion.
  levelTitle: (skill: string) => `Le niveau de « ${skill} »`,
  levelReason: (chosen: string, done: number, total: number, suggested: string) =>
    `Tu l’as mis à « ${chosen} » ; avec ${done} sur ${total} ${total === 1 ? 'cochée' : 'cochées'}, la règle propose « ${suggested} ».`,
  levelTake: (level: string) => `Passer à « ${level} »`,

  other: 'Autre idée',
  notNow: 'Pas maintenant',

  // Réglages.
  settingsTitle: 'Prochaine étape',
  settingsIntro:
    'Une idée à la fois pour la suite, en haut d’« Aujourd’hui » et dans le panneau d’une compétence : la prochaine chose à savoir, la leçon suivante d’une playlist, une difficulté notée dans une séance, un niveau à revoir. Jamais d’échéance ni de rappel.',
  settingsShow: 'Proposer une idée pour la suite',
};
