/** Automations (spec 8.11, step 7 lot 4). */
export const automationsText = {
  title: 'Automatisations',
  intro:
    'Des règles qui changent un champ tout seuls : quand tu travailles sur une fiche, ou quand un autre de ses champs change. Elles ne t’envoient jamais rien.',
  none: 'Aucune règle pour l’instant.',
  add: 'Nouvelle règle',
  newTitle: 'Nouvelle règle',
  editTitle: 'Modifier la règle',
  type: 'Sur les fiches',
  noType: 'Aucun type de fiche n’a de champ à choix (liste, statut, case à cocher).',
  when: 'Quand',
  workedOn: 'J’y travaille',
  workedOnHelp: 'Une séance ou un entraînement la cite, ou tu coches une de ses choses à savoir.',
  fieldBecomes: (field: string, value: string) => `« ${field} » devient « ${value} »`,
  then: 'Alors',
  fieldTakes: (field: string, value: string) => `« ${field} » passe à « ${value} »`,
  onlyFrom: (field: string) => `Seulement si « ${field} » vaut`,
  anyValue: 'Peu importe',
  empty: 'Vide',
  either: (values: string[]) => values.map((value) => `« ${value} »`).join(' ou '),
  nothingToSet: 'Ce type n’a pas d’autre champ à choix à changer.',
  titleWorkedOn: (type: string) => `${type} · quand j’y travaille`,
  titleFieldSet: (type: string, field: string, value: string) =>
    `${type} · quand « ${field} » devient « ${value} »`,
  effect: (field: string, value: string) => `« ${field} » passe à « ${value} »`,
  effectFrom: (field: string, value: string, from: string) =>
    `« ${field} » passe à « ${value} », s’il vaut ${from}`,
  save: 'Enregistrer',
  menu: (title: string) => `Actions pour la règle « ${title} »`,
  edit: 'Modifier',
  remove: 'Retirer',
  given: 'Fournie',
} as const;
