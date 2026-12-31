/** The installable app (spec 14): its card in the settings and the update notice. */
export const pwaText = {
  title: 'Application',
  intro:
    'Installe DamdiPedia pour l’ouvrir dans sa propre fenêtre, comme une application : depuis le menu Démarrer, la barre des tâches ou l’écran d’accueil.',
  install: 'Installer DamdiPedia',
  installed: 'DamdiPedia est installée sur cet appareil : elle s’ouvre dans sa propre fenêtre.',
  howTo: 'Pour l’installer :',
  hints: [
    'Chrome ou Edge sur ordinateur : l’icône d’installation, à droite de la barre d’adresse.',
    'Android (Chrome) : le menu ⋮, puis « Installer l’application ».',
    'iPhone ou iPad (Safari) : le bouton Partager, puis « Sur l’écran d’accueil ».',
  ],
  version: ({ id, date }: { id: string; date: string }) =>
    date
      ? `Version ${id} du ${new Date(date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).replace(' ', ' à ')}`
      : `Version ${id}`,
  updateReady: 'Une nouvelle version de DamdiPedia est prête.',
  update: 'Mettre à jour',
  offline:
    'Pas de connexion : tu vois ce que tu as déjà ouvert sur cet appareil. Raconter, modifier une fiche, cocher et déplacer marchent quand même ; le reste attend le réseau.',
} as const;
