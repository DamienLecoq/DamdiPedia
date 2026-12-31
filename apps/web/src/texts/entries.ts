import { frenchList } from './list';

export const entriesText = {
  pickTitle: 'Nouvelle fiche',
  pickIntro: 'Quel genre de fiche ?',
  proposedHere: 'Proposés ici',
  otherTypes: 'Autres types',
  firstTypeIntro:
    'Chaque fiche a un type : Morceau, Jeu, Notion… Donne un nom à ton premier type. Tu lui ajouteras des champs plus tard.',
  newTypeInline: 'Nouveau type…',
  newTypeName: 'Nom du nouveau type',
  createTypeAndEntry: 'Créer le type et la fiche',
  creating: 'Création…',

  title: 'Titre',
  untitled: 'Sans titre',
  spaces: 'Espaces de la fiche',
  addToSpace: 'Espaces',
  lastSpace: 'Une fiche garde au moins un espace.',
  editType: (name: string) => `Modifier le type « ${name} »`,
  trash: 'Mettre à la corbeille',
  trashConfirmTitle: 'Mettre cette fiche à la corbeille ?',
  trashConfirmBody:
    'Elle quitte ses espaces et reste 30 jours dans la corbeille, d’où tu peux la restaurer.',
  trashConfirm: 'Mettre à la corbeille',
  inTrash: 'Cette fiche est dans la corbeille.',
  inTrashSince: (day: string, purge: string) =>
    `Mise à la corbeille ${day}, elle sera supprimée définitivement ${purge}.`,
  restore: 'Restaurer la fiche',
  openTrash: 'Voir la corbeille',
  notFound: 'Cette fiche n’existe pas, ou plus.',
  fields: 'Champs',
  saving: 'Enregistrement…',
  saved: 'Enregistré',
  saveFailed: 'Pas encore enregistré : nouvel essai dans un instant.',
  saveNow: 'Réessayer maintenant',
  updated: (when: string) => `Modifiée ${when}`,
  rawText: 'Texte d’origine',

  noValue: 'Aucun',
  fillFromWeb: 'Compléter depuis le web',
  fillFromWebHint:
    'Ouvre Claude, qui cherche ces valeurs sur le web et te les propose avec leur source.',
  /** What Claude is asked, through the DamdiPedia connector. */
  fillFromWebPrompt: (title: string, typeName: string, labels: string[], id: string) =>
    `Avec DamdiPedia, complète depuis le web la fiche « ${title} » (${typeName}, id ${id}) : ${labels.join(', ')}. Cherche chaque valeur sur le web et propose-la avec la page qui la donne.`,
  fieldSource: (host: string) => `Source : ${host}`,
  fieldSourceTitle: (url: string, day: string | null) => (day ? `${url}, lue ${day}` : url),
  openLink: 'Ouvrir le lien',
  outOf20: '/ 20',
  minutes: 'min',
  unavailableKind: 'Ce genre de champ arrive avec une prochaine étape.',
  refChoose: 'Choisir une fiche',
  refChange: 'Changer',
  refRemove: (title: string) => `Retirer « ${title} » de ce champ`,
  refIntro: (typeName: string | null) =>
    typeName ? `Une fiche de type « ${typeName} ».` : 'Une fiche de n’importe quel type.',
  refNoEntries: (typeName: string | null) =>
    typeName
      ? `Aucune fiche de type « ${typeName} » pour l’instant.`
      : 'Aucune autre fiche pour l’instant.',
  refInTrash: '(à la corbeille)',
  refGone: 'Fiche supprimée',
  problems: {
    required: 'À remplir.',
    below_min: (min: number) => `Au moins ${min}.`,
    above_max: (max: number) => `Au plus ${max}.`,
    not_a_url: 'Une adresse complète, qui commence par https://',
    not_a_number: 'Un nombre, par exemple 12 ou 7,5.',
    not_a_duration: 'Par exemple 45 min, 1 h 30 ou 1:30.',
  },
} as const;

export const editorText = {
  label: 'Contenu de la fiche',
  placeholder:
    'Écris librement. Raccourcis : ## titre, - liste, [ ] case à cocher, > citation, ``` code, @ pour mentionner une fiche.',
  loading: 'Chargement de l’éditeur…',
  unreadable:
    'Ce contenu vient d’une version plus récente de DamdiPedia. Recharge la page pour le voir et le modifier.',
  toolbar: 'Mise en forme',
  heading2: 'Titre',
  heading3: 'Sous-titre',
  bold: 'Gras',
  italic: 'Italique',
  strike: 'Barré',
  code: 'Code dans le texte',
  bulletList: 'Liste à puces',
  orderedList: 'Liste numérotée',
  taskList: 'Cases à cocher',
  blockquote: 'Citation',
  callout: 'Encadré',
  codeBlock: 'Bloc de code',
  table: 'Insérer un tableau',
  divider: 'Séparateur',
  undo: 'Annuler',
  redo: 'Rétablir',
  tableTools: 'Tableau',
  addRow: 'Ajouter une ligne',
  addColumn: 'Ajouter une colonne',
  deleteRow: 'Supprimer la ligne',
  deleteColumn: 'Supprimer la colonne',
  deleteTable: 'Supprimer le tableau',
  mentionMenu: 'Fiches à mentionner',
  mentionNone: 'Aucune fiche ne correspond.',
  mentionTrashed: 'Cette fiche est dans la corbeille.',
} as const;

/** The AI on an entry (spec 6.5): Étoffer, rewriting, and the links. */
export const entryAiText = {
  enrich: 'Étoffer',
  enrichPill: '✨ Étoffer',
  enrichPillHint: 'Compléter cette fiche avec tes notes et tes séances',
  rewrite: 'Réécrire proprement',
  panel: 'Proposition de l’IA',
  enrichTitle: '✨ Étoffer la fiche',
  rewriteTitle: '✨ Réécrire proprement',
  enrichWorking: 'L’IA relit ta fiche, tes séances et tes autres fiches pour la compléter…',
  rewriteWorking: 'L’IA remet ton texte au propre…',
  failed: 'L’IA n’a pas abouti.',
  retry: 'Réessayer',
  close: 'Fermer',

  enrichIntro: 'Tiré de ta fiche et de tes séances. Décoche ce que tu ne veux pas.',
  actionTitle: (name: string) => `✨ ${name}`,
  actionIntro: 'Les changements que ton action propose. Décoche ce que tu ne veux pas.',
  before: (value: string) => `avant : ${value}`,
  fieldLine: (label: string, value: string) => `${label} : ${value}`,
  linkLine: (title: string) => `Relier à « ${title} »`,
  quote: (quote: string) => `Tu as écrit : « ${quote} »`,
  validateAll: 'Tout valider',
  validateSome: (count: number) => `Valider (${count})`,
  ignoreAll: 'Tout ignorer',
  ignore: 'Ignorer',
  validating: 'Validation…',
  alreadyDone: 'Déjà fait selon tes réglages :',
  alreadyDoneParts: (parts: readonly string[]) => `${parts.join(', ')}.`,
  nothing:
    'Rien à ajouter : l’IA n’a rien trouvé dans ta fiche ni dans tes séances qui manque ici.',

  rewriteIntro:
    'Voici ton texte remis au propre. Si tu le prends, ton texte actuel reste sous « Texte d’origine ».',
  replace: 'Remplacer le contenu',
  replacing: 'Remplacement…',
  keepMine: 'Garder le mien',
  alreadyClean: 'Ton texte est déjà propre : rien à changer.',

  filled: (count: number) => (count === 1 ? '1 champ rempli' : `${count} champs remplis`),
  linked: (count: number) => (count === 1 ? '1 lien ajouté' : `${count} liens ajoutés`),
  enrichDone: (parts: readonly string[]) => `Fiche étoffée : ${parts.join(', ')}.`,
  rewriteDone: 'Contenu réécrit. Ton texte d’avant est sous « Texte d’origine ».',
  undo: 'Annuler',
  undoing: 'Annulation…',
} as const;

/** The sessions that tell about an entry, in their own section (plan, line 55). */
export const entrySessionsText = {
  section: (count: number) => `Séances (${count})`,
  intro: 'Les séances qui parlent de cette fiche, les plus récentes d’abord.',
  more: (count: number) =>
    count === 1 ? 'Voir l’autre séance' : `Voir les ${count} autres séances`,
} as const;

/** The links of an entry, both ways (spec 5 and 7), and linking by hand. */
export const linksText = {
  section: (count: number) => `Liens (${count})`,
  groups: {
    part_of: 'Fait partie de',
    contains: 'Contient',
    prerequisite_of: 'Prérequis de',
    requires: 'Demande d’abord',
    related_to: 'En rapport avec',
    mentions: 'Mentionne',
    mentioned_in: 'Mentionnée dans',
    evidence_for: 'Preuve de',
    evidence: 'Preuves',
  },
  session: (day: string) => `Séance du ${day}`,
  sessionUndated: 'Séance',
  inText: 'mentionnée dans ton texte',
  inField: (label: string) => `par le champ « ${label} »`,
  removeLink: (title: string) => `Retirer le lien avec « ${title} »`,
  add: 'Relier à une fiche',

  dialogTitle: 'Relier à une fiche',
  dialogIntro: (title: string) => `Quel lien entre « ${title} » et une autre fiche ?`,
  kind: 'Cette fiche…',
  choices: {
    related_to: 'est en rapport avec…',
    part_of: 'fait partie de…',
    contains: 'contient…',
    prerequisite_of: 'est un prérequis de…',
    requires: 'demande d’abord…',
  },
  search: 'Quelle fiche ?',
  searchPlaceholder: 'Tape un titre',
  results: 'Fiches trouvées',
  noResult: 'Aucune fiche ne correspond.',
  noEntries: 'Aucune autre fiche pour l’instant.',
} as const;

/** Changing an entry without a network (step 13). */
/** "« A », « B » et « C »", then "« A », « B » et 4 autres". */
function named(titles: readonly string[]): string {
  const shown = titles.slice(0, titles.length > 3 ? 2 : 3).map((title) => `« ${title} »`);
  const others = titles.length - shown.length;
  return frenchList(others > 0 ? [...shown, `${others} autres`] : shown);
}

export const keptEditsText = {
  saved: 'Gardé sur cet appareil',
  waiting: (titles: readonly string[]) =>
    titles.length === 1
      ? `${named(titles)} modifiée sur cet appareil : elle partira au retour du réseau.`
      : `${named(titles)} modifiées sur cet appareil : elles partiront au retour du réseau.`,
  conflict: (title: string) =>
    `« ${title} » avait aussi changé ailleurs entre-temps : ta version est gardée, l’autre est dans son historique.`,
  gone: (title: string) =>
    `« ${title} » a été supprimée ailleurs : ce que tu y as changé n’a pas pu être gardé.`,
  open: 'Ouvrir la fiche',
  dismiss: 'OK',
} as const;

export const historyText = {
  menu: 'Historique des versions',
  title: 'Historique des versions',
  intro:
    'Les états que cette fiche a eus. Un état est gardé quand tu la modifies après une pause de 10 minutes, et avant chaque changement de l’IA.',
  empty:
    'Pas encore d’autre version. La première viendra à ta prochaine modification après une pause, ou au prochain changement de l’IA.',
  list: 'Versions',
  reasons: {
    edit: 'Avant tes modifications',
    librarian: 'Avant le rangement d’un récit par l’IA',
    enrich: 'Avant « Étoffer »',
    rewrite: 'Avant « Réécrire proprement »',
    undo: 'Avant une annulation',
    restore: 'Avant une restauration',
    automation: 'Avant une automatisation',
    offline: 'Avant tes modifications faites sans réseau',
  } as Record<string, string>,
  other: 'Version',
  viaClaude: ' (via Claude)',
  preview: 'Ce que la fiche contenait',
  noText: 'Pas de texte.',
  restore: 'Restaurer cette version',
  restoreNote: 'L’état actuel reste dans l’historique : tu pourras y revenir.',
  back: 'Retour aux versions',
} as const;
