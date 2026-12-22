import { repoErrorCode, type RepoErrorCode } from '../data/repo';

const repoErrors: Record<RepoErrorCode, string> = {
  network: 'Le serveur ne répond pas. Vérifie ta connexion, puis réessaie.',
  not_found: 'Introuvable : cet élément a peut-être été supprimé.',
  needs_a_space: 'Une fiche garde toujours au moins un espace.',
  space_not_empty:
    'Des fiches n’ont que cet espace (corbeille comprise). Range-les aussi ailleurs, ou archive l’espace.',
  type_in_use: 'Des fiches utilisent encore ce type (corbeille comprise).',
  capture_filed: 'Ce récit est déjà rangé.',
  proposal_decided:
    'Ces propositions sont déjà traitées. Recharge la page pour voir où en est ta fiche.',
  entry_changed:
    'Ta fiche a changé depuis que l’IA l’a lue : la réécriture n’est plus à jour. Relance-la.',
  link_loop:
    'Ce lien tournerait en rond : l’autre fiche dépend déjà de celle-ci, ou c’est la même fiche.',
  file_refused:
    'Ce fichier n’est pas accepté : PDF, PowerPoint (.pptx), texte (.txt, .md) ou image, jusqu’à 50 Mo.',
  other_account:
    'Cette sauvegarde vient d’un autre compte : elle ne peut revenir que dans le compte qui l’a faite.',
  training_done: 'Cet entraînement est déjà terminé : recharge la page pour voir son bilan.',
  invalid: 'Ces informations ne sont pas valides.',
  unknown: 'Une erreur inattendue est survenue. Réessaie dans un instant.',
};

/** A sentence for the screen, whatever the error. */
export function describeError(error: unknown): string {
  // The Worker words its own errors (quota of the AI, AI overloaded…): an ApiError of lib/api.
  if (error instanceof Error && error.name === 'ApiError' && error.message !== '') {
    return error.message;
  }
  return repoErrors[repoErrorCode(error)];
}

export const apiErrorsText = {
  signInRequired: 'Connexion requise.',
  network: 'Le serveur ne répond pas. Vérifie ta connexion.',
  timeout: 'L’IA est trop lente en ce moment. Réessaie dans quelques minutes.',
  unexpected: (status: number) => `Erreur inattendue (${status}).`,
  unknown: 'Erreur inattendue.',
} as const;
