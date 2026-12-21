/**
 * « Construire un parcours » (lot added to step 4): a path of skills proposed from a source, a
 * playlist or files read, reviewed before anything is created.
 */
export const sourcePathText = {
  menu: 'Construire un parcours',
  title: 'Construire un parcours',
  intro:
    'L’IA lit cette source et propose des compétences à acquérir, chacune avec ses choses à savoir. Une chose à savoir peut renvoyer à une leçon ou à une page : tu la verras dans la prochaine étape.',
  space: 'Espace du parcours',
  spaceHint: 'Les compétences y sont créées, à côté de celles qui y sont déjà.',
  inSpace: (name: string) => `Les compétences seront créées dans l’espace « ${name} ».`,
  noSpace:
    'Cette fiche n’est dans aucun espace. Ajoute-la à un espace (en haut de la fiche), puis reviens ici.',
  build: 'Construire le parcours',
  building: 'L’IA lit la source…',
  buildingLong: 'Une longue source se lit en plusieurs parties : cela peut prendre une minute.',

  reviewTitle: 'Le parcours proposé',
  reviewIntro:
    'Décoche ce que tu ne veux pas, renomme ce qui ne te va pas. Rien n’est créé avant que tu valides ; tu pourras réorganiser les compétences ensuite, dans l’espace.',
  truncated:
    'La source est très longue : l’IA n’en a lu que le début. Les leçons ou pages suivantes ne sont pas dans le parcours.',
  createSkill: (title: string) => `Créer « ${title} »`,
  completeSkill: (title: string) => `Compléter « ${title} » (déjà là)`,
  chapter: (count: number) =>
    count === 1 ? 'Chapitre d’une compétence' : `Chapitre de ${count} compétences`,
  partOf: (title: string) => `Dans « ${title} »`,
  after: (titles: string[]) => `Après ${titles.map((title) => `« ${title} »`).join(', ')}`,
  itemCount: (count: number) =>
    count === 0
      ? 'Aucune chose à savoir'
      : count === 1
        ? '1 chose à savoir'
        : `${count} choses à savoir`,
  skillTitle: 'Nom de la compétence',
  skillTitleMissing: 'Donne un nom à cette compétence, ou décoche-la.',
  items: 'Choses à savoir',
  keepItem: (label: string) => `Garder « ${label} »`,
  attachTo: (label: string) => `Ajouter à « ${label} » (déjà là)`,
  keepAttach: (label: string) => `Ajouter ces ressources à « ${label} »`,
  attachedCount: (count: number) =>
    count === 1
      ? 'des ressources pour 1 chose à savoir déjà là'
      : `des ressources pour ${count} choses à savoir déjà là`,
  itemLabel: 'Chose à savoir',
  general: 'Connaissance générale : rien dans la source n’en parle.',
  generalMark: 'hors source',
  fixFirst: 'Une compétence cochée n’a pas de nom.',
  createSome: (count: number) =>
    count === 1 ? 'Créer le parcours (1 compétence)' : `Créer le parcours (${count} compétences)`,
  creating: 'Création…',
  nothing: 'Rien n’est coché : il n’y a rien à créer.',
  again: 'Reconstruire',
};
