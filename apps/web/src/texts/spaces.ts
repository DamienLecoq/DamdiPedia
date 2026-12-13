import type { SpaceColor } from '../lib/space-colors';

export const spacesText = {
  newTitle: 'Nouvel espace',
  newIntro: 'Un thème que tu suis : Guitare, Japonais, UE5…',
  name: 'Nom',
  namePlaceholder: 'Guitare',
  color: 'Couleur',
  description: 'Une phrase de contexte',
  descriptionPlaceholder: 'Ce que tu fais dans cet espace',
  create: 'Créer l’espace',
  creating: 'Création…',

  newEntry: 'Nouvelle fiche',
  entries: 'Fiches',
  noEntries: 'Aucune fiche ici pour l’instant. Crée la première avec « Nouvelle fiche ».',
  sessions: 'Séances',
  settings: 'Réglages de l’espace',
  archived: 'Archivé',
  notFound: 'Cet espace n’existe pas, ou plus.',

  settingsTitle: 'Réglages de l’espace',
  backTo: (name: string) => `Retour à ${name}`,
  general: 'Général',
  proposedTypes: 'Types proposés ici',
  proposedTypesIntro:
    'Ils apparaissent en premier quand tu crées une fiche dans cet espace. Un type utilisé ici s’y ajoute tout seul.',
  noTypes: 'Aucun type de fiche pour l’instant.',
  archiveTitle: 'Archiver',
  archiveIntro: 'L’espace disparaît de la barre latérale. Ses fiches restent intactes.',
  archive: 'Archiver l’espace',
  unarchive: 'Désarchiver l’espace',
  deleteTitle: 'Supprimer',
  deleteIntro:
    'Possible seulement si chacune de ses fiches est aussi rangée ailleurs. Ces fiches restent dans leurs autres espaces.',
  delete: 'Supprimer l’espace',
  deleteConfirmTitle: (name: string) => `Supprimer l’espace « ${name} » ?`,
  deleteConfirmBody: 'L’espace et ses réglages disparaissent. Aucune fiche n’est supprimée.',
  deleteConfirm: 'Supprimer',
} as const;

export const spaceColorLabels: Record<SpaceColor, string> = {
  pink: 'Rose',
  orange: 'Orange',
  violet: 'Violet',
  blue: 'Bleu',
  lime: 'Vert',
  teal: 'Turquoise',
  slate: 'Gris',
};
