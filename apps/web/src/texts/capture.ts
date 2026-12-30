/** "A", "A et B", "A, B et C". */
function frenchList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} et ${items.at(-1) ?? ''}`;
}

export const captureText = {
  title: 'Qu’as-tu fait ?',
  label: 'Récit de ta séance',
  placeholder: 'Raconte ta séance avec tes mots…',
  shortcut: 'N',
  shortcutHint: 'Touche N : raconter depuis n’importe quel écran',
  fileWithAi: 'Ranger avec l’IA',
  fileByHand: 'Ranger moi-même',
  saving: 'Enregistrement…',
  whereTitle: 'Où ranger ta séance ?',
  space: 'Espace',
  save: 'Enregistrer',
  back: 'Retour',
  noSpace:
    'Tes séances se rangent dans des espaces, un par activité : Guitare, Japonais… Crée le premier, ton texte t’attend.',
  createSpace: 'Créer un espace',
  doneTitle: 'C’est rangé !',
  doneBefore: 'Ta séance est dans le ',
  doneLink: (space: string) => `journal de ${space}`,
  doneAfter: ', avec ton récit. Tu pourras la compléter plus tard.',
  another: 'Raconter autre chose',
  finish: 'Terminé',
  undo: 'Annuler',
  pending: (count: number) => (count === 1 ? '1 récit à ranger' : `${count} récits à ranger`),
} as const;

/** Photos and files joined to what is told (step 12). */
export const captureFilesText = {
  join: 'Joindre',
  joinHint: 'Joindre des photos ou des fichiers à ton récit',
  joinInput: 'Photos ou fichiers à joindre',
  preparing: 'Préparation…',
  photo: (name: string) => `Photo « ${name} »`,
  remove: (name: string) => `Retirer « ${name} »`,
  max: (max: number) => `${max} au plus`,
  notTaken: (name: string) =>
    `« ${name} » n’est pas joint : seuls les photos, les PDF, les PowerPoint et les textes le sont.`,
  tooBig: (name: string) => `« ${name} » n’est pas joint : 50 Mo au plus par fichier.`,
  tooMany: (max: number) =>
    `${max} photos ou fichiers au plus par récit : les suivants ne sont pas joints.`,
  /** The name of a shared file that came without one. */
  unnamed: 'fichier',
} as const;

/** Telling without a network (step 9): the text waits in this browser. */
export const keptText = {
  title: 'Gardé sur cet appareil',
  withAi:
    'Pas de réseau : ton récit partira tout seul à son retour, puis l’IA le rangera. Ses propositions t’attendront dans « À ranger ».',
  byHand:
    'Pas de réseau : ton récit partira tout seul à son retour. Il t’attendra dans « À ranger », où tu choisiras son espace.',
  waiting: (count: number) =>
    count === 1
      ? '1 récit gardé sur cet appareil : il partira au retour du réseau.'
      : `${count} récits gardés sur cet appareil : ils partiront au retour du réseau.`,
} as const;

/** Filing with the AI: the Librarian (spec 6.1 and 8.5). */
export const librarianText = {
  thinkingTitle: 'Rangement en cours…',
  thinking:
    'L’IA lit ton récit et cherche ce qu’il change dans tes fiches. Cela prend quelques secondes.',
  failedTitle: 'Le rangement n’a pas abouti',
  retry: 'Réessayer',
  later: 'Plus tard',

  reviewTitle: 'Vérifie avant de ranger',
  reviewIntro: 'Ton texte est gardé tel quel. Décoche ce que tu ne veux pas.',
  session: (space: string, duration: string | null) =>
    duration
      ? `Ta séance de ${duration} est dans le journal de ${space}, avec ton texte d’origine.`
      : `Ta séance est dans le journal de ${space}, avec ton texte d’origine.`,
  someSpace: 'ton espace',
  create: (title: string) => `Créer la fiche « ${title} »`,
  update: (title: string) => `Modifier « ${title} »`,
  links: (titles: readonly string[]) => `Relier la séance à ${frenchList(titles)}`,
  addField: (label: string, type: string) => `Ajouter le champ « ${label} » au type ${type}`,
  evidence: (skill: string) => `Ajouter une preuve à « ${skill} »`,
  createType: (name: string, app: string) =>
    app ? `Ranger tes séances ${app} dans le type « ${name} »` : `Créer le type « ${name} »`,
  typeName: 'Nom du type',
  checks: (skill: string, items: readonly string[]) =>
    `Cocher dans « ${skill} » : ${frenchList(items.map((item) => `« ${item} »`))}`,
  alreadyDone: 'Déjà fait selon tes réglages :',
  quote: (quote: string) => `Tu as écrit : « ${quote} »`,
  before: (value: string) => `Avant : ${value}`,
  noValueBefore: 'Avant : vide',
  entryTitle: 'Titre de la fiche',
  validateAll: 'Tout valider',
  validateSome: (count: number) => `Valider (${count})`,
  keepSessionOnly: 'Garder seulement la séance',
  validating: 'Validation…',
  editText: 'Modifier mon texte',

  doneBefore: 'Ta séance est dans le ',
  journal: 'journal',
  doneAfter: '.',
  created: 'Fiche créée :',
  changed: 'Fiche modifiée :',
  fieldAdded: (label: string, type: string) => `Champ « ${label} » ajouté au type ${type}.`,
  typeCreated: 'Séance rangée dans le type',
  linked: (count: number) =>
    count === 1 ? 'La séance est reliée à 1 fiche.' : `La séance est reliée à ${count} fiches.`,
  evidenceAdded: 'Preuve ajoutée à',
  itemChecked: (item: string, skill: string) => `« ${item} » coché dans « ${skill} ».`,

  yes: 'Oui',
  no: 'Non',
  linkedEntry: 'Une fiche liée',
} as const;

/** What went wrong while filing with the AI, by code of the `api` Worker. */
export const librarianErrors = {
  ai_quota:
    'Quota IA du jour atteint (retour vers 9 h). Ton récit est gardé dans « À ranger » : range-le toi-même, ou réessaie plus tard.',
  rate_limited: 'Trop de demandes à la suite. Réessaie dans une minute.',
  ai_busy:
    'L’IA est surchargée ou trop lente en ce moment. Réessaie dans quelques minutes, ou range ton récit toi-même : il reste dans « À ranger ».',
  ai_error:
    'L’IA n’a pas su ranger ton récit. Réessaie, ou range-le toi-même : il reste dans « À ranger ».',
  network:
    'Le serveur ne répond pas. Vérifie ta connexion, puis réessaie. Ton récit est gardé dans « À ranger ».',
  needs_a_space: 'Crée d’abord un espace : chaque séance se range dans un espace.',
  capture_filed: 'Ce récit est déjà rangé.',
  capture_changed: 'Ton texte a changé pendant le rangement. Réessaie.',
  other: 'Le rangement a échoué. Ton récit est gardé dans « À ranger ».',
} as const;

export const inboxText = {
  title: 'À ranger',
  intro: 'Ce que tu as raconté sans le ranger. Rien n’est perdu.',
  empty: 'Tout est rangé.',
  told: (when: string) => `Raconté ${when}`,
  file: 'Ranger',
  waiting: 'Propositions de l’IA à vérifier',
  review: 'Vérifier',
  discard: 'Jeter',
  discardTitle: 'Jeter ce récit ?',
  discardBody: 'Il quitte « À ranger » et ne te sera plus proposé.',
} as const;
