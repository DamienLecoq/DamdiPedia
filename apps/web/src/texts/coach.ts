/** The Coach's path for a skill (spec 6.4, 8.2 and 8.3). */
export const coachText = {
  open: 'Proposer un parcours',
  openHint: 'L’IA propose des étapes pour progresser, à partir de ta base et de ce qu’elle sait.',
  title: (skill: string) => `Parcours pour « ${skill} »`,
  mode: '🧠 Connaissance générale',
  modeHint: 'Chaque étape qui vient de ce que sait l’IA, et pas de ta base, porte cette étiquette.',
  general: '🧠 Connaissance générale',
  thinking: 'Le Coach prépare un parcours…',
  proposedOn: (day: string) => `Proposé le ${day}.`,
  again: 'Proposer un autre parcours',
  retry: 'Réessayer',

  inItems: 'Dans tes choses à savoir',
  alreadyDone: 'Déjà cochée',
  addItem: (label: string) => `Ajouter « ${label} » à tes choses à savoir`,
  addShort: 'Ajouter à tes choses à savoir',
  reorder: 'Ranger tes choses à savoir dans l’ordre du parcours',
  keep: 'Garder ce parcours',
  keeping: 'Enregistrement…',
  close: 'Fermer',
  nothingToKeep: 'Rien à ajouter ni à ranger : tu peux fermer.',
};
