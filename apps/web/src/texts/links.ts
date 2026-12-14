/** Details of YouTube and GitHub links (spec 8.8). */
export const linkDetailsText = {
  loading: 'Lecture des détails du lien…',
  videoBy: (channel: string) => `Chaîne : ${channel}`,
  videoGone:
    'YouTube ne donne pas les détails de cette vidéo : elle est privée, supprimée, ou ne se montre pas hors de YouTube.',
  repoGone:
    'Repo introuvable sur GitHub : il est privé, renommé ou supprimé. Les repos privés viendront plus tard.',
  limited:
    'GitHub limite les appels sans compte (60 par heure) : les détails reviendront plus tard.',
  unavailable: 'Les détails du lien n’ont pas pu être lus pour l’instant.',
  stars: (count: number) =>
    count <= 1 ? `${count} étoile` : `${new Intl.NumberFormat('fr-FR').format(count)} étoiles`,
  pushed: (day: string) => `dernier push ${day}`,
  archived: 'archivé',
  refresh: 'Relire les détails',
};
