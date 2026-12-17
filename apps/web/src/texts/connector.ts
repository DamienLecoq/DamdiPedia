/** The connector for Claude (spec 9): the consent asked when Claude signs in, and the settings. */
export const connectorText = {
  consentTitle: (client: string) => `Autoriser ${client} ?`,
  consentIntro: (client: string) =>
    `${client} demande à se connecter à ton DamdiPedia. Il pourra :`,
  canRead: 'lire tes espaces, fiches, séances, compétences et fichiers ;',
  canLog: 'enregistrer une séance quand tu la lui racontes ;',
  canPropose:
    'proposer des changements, appliqués seulement quand tu es d’accord dans la conversation.',
  cannotDelete: 'Il ne pourra rien supprimer. Tu pourras retirer cet accès dans les Réglages.',
  redirectTo: 'Réponse envoyée à',
  approve: 'Autoriser',
  deny: 'Refuser',
  deciding: 'Un instant…',
  loading: 'Chargement de la demande…',
  missing: 'Cette demande de connexion est incomplète. Relance la connexion depuis Claude.',
  failed:
    'Impossible de lire cette demande : elle a peut-être expiré. Relance la connexion depuis Claude.',
  decideFailed: 'La réponse n’a pas pu être envoyée. Réessaie.',
  leaving: 'Retour vers Claude…',

  title: 'Connecteur Claude',
  intro:
    'Relie Claude à ta base : il pourra la lire, enregistrer tes séances et proposer des changements que tu valides dans la conversation.',
  howTo:
    'Sur claude.ai (web ou ordinateur) : Réglages, puis Connecteurs, puis « Ajouter un connecteur personnalisé ». Colle cette adresse, puis connecte-toi à DamdiPedia quand Claude le demande. Il sera aussi disponible sur ton téléphone.',
  urlLabel: 'Adresse du connecteur',
  copy: 'Copier l’adresse',
  copied: 'Adresse copiée',
  grants: 'Accès donnés',
  noGrant: 'Aucun pour l’instant.',
  grantedOn: (day: string) => `autorisé ${day}`,
  revoke: 'Retirer l’accès',
  revokeTitle: (client: string) => `Retirer l’accès de ${client} ?`,
  revokeBody:
    'Claude ne pourra plus lire ni écrire dans ta base. Pour le relier à nouveau, il faudra te reconnecter depuis Claude.',
  grantsFailed: 'Impossible de lire les accès donnés.',
  revokeFailed: 'L’accès n’a pas pu être retiré. Réessaie.',
} as const;
