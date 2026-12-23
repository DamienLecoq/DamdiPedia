import type { BlockKind, ColumnKind } from '@damdipedia/shared';

/** General blocks of the content (spec 10.4): table, sections, steps; templates of the types. */
export const blocksText = {
  addBlock: 'Ajouter un bloc',
  kinds: {
    table: 'Tableau',
    sections: 'Sections',
    steps: 'Étapes',
  } satisfies Record<BlockKind, string>,
  kindHints: {
    table: 'Des lignes, en colonnes : ingrédients, séries, vocabulaire…',
    sections: 'Des parties nommées : structure d’un morceau, plan…',
    steps: 'Dans l’ordre, à cocher : recette, échauffement…',
  } satisfies Record<BlockKind, string>,
  monospace: 'Texte à chasse fixe',
  monospaceHint: 'Gardé tel quel : tablature, grille…',

  edit: 'Modifier',
  editTitle: (title: string) => `Modifier « ${title} »`,
  editIntro: 'Remplis le bloc. Ses réglages sont repliés en bas.',
  save: 'Enregistrer',
  empty: 'Vide : « Modifier » pour le remplir.',
  toFill: 'à remplir',

  settings: 'Réglages du bloc',
  title: 'Titre',

  columns: 'Colonnes',
  columnLabel: 'Nom de la colonne',
  columnKind: 'Genre',
  columnUnit: 'Unité',
  columnKinds: {
    text: 'Texte',
    number: 'Nombre',
    checkbox: 'Case à cocher',
  } satisfies Record<ColumnKind, string>,
  addColumn: 'Ajouter une colonne',
  removeColumn: (label: string) => `Retirer la colonne ${label}`,
  newColumn: 'Colonne',
  noColumns: 'Ajoute d’abord une colonne, dans les réglages.',
  row: (index: number) => `Ligne ${index}`,
  addRow: 'Ajouter une ligne',
  removeRow: (index: number) => `Retirer la ligne ${index}`,
  cell: (column: string, row: number) => `${column}, ligne ${row}`,

  sectionsLine: 'Nom de la ligne courte',
  sectionsLineHint: 'Accords, Rythme… Vide : pas de ligne.',
  sectionsText: 'Nom du texte',
  sectionsTextHint: 'Paroles, Remarques… Vide : pas de texte.',
  sectionsRepeats: 'Une section peut se répéter (×2)',
  section: (index: number) => `Section ${index}`,
  sectionName: 'Nom',
  sectionRepeat: 'Répétitions',
  addSection: 'Ajouter une section',
  removeSection: (index: number) => `Retirer la section ${index}`,
  newSection: 'Section',
  times: (count: number) => `×${count}`,

  stepsDurations: 'Chaque étape a une durée',
  withDurations: 'avec durées',
  step: (index: number) => `Étape ${index}`,
  stepText: 'Étape',
  stepMinutes: 'Minutes',
  addStep: 'Ajouter une étape',
  removeStep: (index: number) => `Retirer l’étape ${index}`,
  stepDone: (index: number) => `Étape ${index} faite`,
  total: (time: string) => `Total : ${time}`,

  moveUp: (what: string) => `Monter : ${what}`,
  moveDown: (what: string) => `Descendre : ${what}`,

  template: 'Modèle de fiche',
  proposeBlocks: 'Proposer des blocs',
  proposing: 'L’IA cherche les blocs utiles…',
  proposed: (count: number) =>
    count === 1
      ? 'Un bloc ajouté au modèle : enregistre pour le garder.'
      : `${count} blocs ajoutés au modèle : enregistre pour les garder.`,
  noneProposed: 'L’IA ne voit pas de bloc utile pour ce type : ses champs suffisent.',
  templateIntro:
    'Chaque nouvelle fiche de ce type commence avec ce contenu : ses blocs, vides, à remplir.',
  templateBlocks: (titles: string[]) => `Blocs : ${titles.join(', ')}`,
  templateBlock: (kind: string, title: string) => (title ? `${kind} « ${title} »` : kind),
} as const;
