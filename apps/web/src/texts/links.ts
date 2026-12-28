/** Details of YouTube and GitHub links (spec 8.8). */
export const linkDetailsText = {
  loading: 'Lecture des détails du lien…',
  videoBy: (channel: string) => `Chaîne : ${channel}`,
  videoGone:
    'YouTube ne donne pas les détails de cette vidéo : elle est privée, supprimée, ou ne se montre pas hors de YouTube.',
  repoGone:
    'Repo introuvable sur GitHub : il est privé, renommé ou supprimé. Pour lire tes repos privés, donne un jeton GitHub à DamdiPedia dans Réglages.',
  /** With a token (step 10): the token does not see it. */
  repoGoneWithToken:
    'Repo introuvable sur GitHub, même avec ton jeton : il est renommé, supprimé, ou ton jeton ne le voit pas (sur GitHub, ajoute ce repo au jeton, puis « Relire les détails »).',
  limited:
    'GitHub limite les appels sans compte (60 par heure) : les détails reviendront plus tard.',
  limitedWithToken: 'GitHub limite les appels pour l’instant : les détails reviendront plus tard.',
  tokenRejected:
    'GitHub n’accepte plus ton jeton (expiré ou supprimé) : tes repos privés ne se relisent plus. Remplace-le dans Réglages.',
  private: 'privé',
  unavailable: 'Les détails du lien n’ont pas pu être lus pour l’instant.',
  stars: (count: number) =>
    count <= 1 ? `${count} étoile` : `${new Intl.NumberFormat('fr-FR').format(count)} étoiles`,
  pushed: (day: string) => `dernier push ${day}`,
  archived: 'archivé',
  /** What the AI can read of the repo (step 4 lot 3). */
  readForAi: (readme: boolean, files: number, more: boolean) =>
    `Pour l’IA : ${readme ? 'le README et ' : ''}la liste de ${more ? 'plus de ' : ''}${files} ${files === 1 ? 'fichier' : 'fichiers'}`,
  refresh: 'Relire les détails',
};
