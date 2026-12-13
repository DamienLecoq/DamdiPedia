import { repoErrorCode, type RepoErrorCode } from '../data/repo';

const repoErrors: Record<RepoErrorCode, string> = {
  network: 'Le serveur ne répond pas. Vérifie ta connexion, puis réessaie.',
  not_found: 'Introuvable : cet élément a peut-être été supprimé.',
  needs_a_space: 'Une fiche garde toujours au moins un espace.',
  space_not_empty:
    'Des fiches n’ont que cet espace (corbeille comprise). Range-les aussi ailleurs, ou archive l’espace.',
  type_in_use: 'Des fiches utilisent encore ce type (corbeille comprise).',
  capture_filed: 'Ce récit est déjà rangé.',
  invalid: 'Ces informations ne sont pas valides.',
  unknown: 'Une erreur inattendue est survenue. Réessaie dans un instant.',
};

/** A sentence for the screen, whatever the error. */
export function describeError(error: unknown): string {
  return repoErrors[repoErrorCode(error)];
}

export const apiErrorsText = {
  signInRequired: 'Connexion requise.',
  network: 'Le serveur ne répond pas. Vérifie ta connexion.',
  unexpected: (status: number) => `Erreur inattendue (${status}).`,
  unknown: 'Erreur inattendue.',
} as const;
