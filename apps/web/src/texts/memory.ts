/** The Memory (spec 6.3 and 8.6): a question asked in the « Chercher » palette. */
export const memoryText = {
  ask: (question: string) => `Demander à l’IA : « ${question} »`,
  title: 'Demander à l’IA',
  starting: 'Je lis ta question…',
  answer: 'Réponse',
  modeBase: '📚 Ta base',
  modeGeneral: '🧠 Ta base et la connaissance générale',
  widen: 'Élargir à la connaissance générale',
  widenHint: 'Cette réponse vient seulement de ce que tu as noté.',
  retry: 'Réessayer',
  back: 'Revenir à la recherche',
  steps: 'Ce que je fais',
  page: (title: string, page: number | null, slide = false) =>
    page === null ? title : `${title}, ${slide ? 'diapo.' : 'p.'} ${page}`,
  keys: 'Échap pour fermer',
} as const;
