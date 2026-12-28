/** The GitHub card of the settings (step 10): the token that reads private repos. */
export const githubText = {
  title: 'GitHub',
  intro:
    'Pour que la Mémoire et Claude lisent aussi tes repos privés (README, liste et contenu des fichiers), donne à DamdiPedia un jeton GitHub qui ne fait que lire.',
  step1: 'Ouvre le formulaire de GitHub, déjà rempli : lecture du contenu seulement, pour un an.',
  openForm: 'Créer le jeton sur GitHub',
  step2:
    'Sous « Repository access », choisis « All repositories » (ou seulement les repos à lire), puis « Generate token ». Copie le jeton.',
  step3: 'Colle-le ici, puis enregistre.',
  tokenLabel: 'Jeton GitHub',
  save: 'Enregistrer le jeton',
  saving: 'Vérification auprès de GitHub…',
  cancel: 'Annuler',
  linked: (login: string) =>
    `Relié à GitHub : ${login}. Tes repos privés se lisent comme les autres.`,
  expires: (day: string) => `Le jeton marche jusqu’au ${day}.`,
  noExpiry: 'Le jeton n’a pas de date de fin.',
  expired: (day: string) =>
    `Ce jeton a expiré ${day} : tes repos privés ne se lisent plus. Crée-en un autre et colle-le ici.`,
  replace: 'Remplacer le jeton',
  remove: 'Retirer',
  removeTitle: 'Retirer le jeton GitHub ?',
  removeBody:
    'DamdiPedia ne lira plus tes repos privés. Ce qui en a déjà été lu reste dans tes fiches.',
  removeFailed: 'Le jeton n’a pas pu être retiré. Réessaie.',
  removed: 'Jeton retiré de DamdiPedia. Pour le supprimer aussi chez GitHub :',
  tokensPage: 'tes jetons sur GitHub',
  loadFailed: 'Le compte GitHub n’a pas pu être lu.',
};
