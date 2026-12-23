import type { Stroke } from '@damdipedia/shared';

/** Songs (spec 10.3, 10.4, annex A3): chords, strum patterns, song grids, tablatures. */
export const musicText = {
  chordsPlaceholder: 'Em7 G Dsus4 A7sus4 Cadd9',
  chordsHint: 'Les accords séparés par des espaces : leurs diagrammes s’affichent dessous.',
  diagrams: (count: number) => (count === 1 ? 'Diagramme de l’accord' : 'Diagrammes des accords'),
  diagram: (name: string) => `Accord ${name}`,
  unknownChord: (name: string) => `Accord ${name} : position inconnue`,
  unknown: '?',
  baseFret: (fret: number) => `${fret}fr`,

  strumPlaceholder: '↓ ↓↑ ↑↓↑',
  strumHint:
    'Avec les boutons, ou au clavier : D (bas), U (haut), . (silence), x (étouffé), espace entre deux temps.',
  strumUnreadable: 'Motif illisible : utilise ↓, ↑, · (silence) et ✕ (étouffé).',
  strumKeys: 'Ajouter au motif',
  strokes: {
    down: 'Vers le bas',
    up: 'Vers le haut',
    rest: 'Silence',
    muted: 'Étouffé',
  } satisfies Record<Stroke, string>,
  nextBeat: 'Temps suivant',
  eraseStroke: 'Effacer le dernier',
  pattern: (spoken: string) => `Motif de grattage : ${spoken}`,
  beat: 'temps',

  songGrid: 'Grille de morceau',
  songGridEmpty: 'Grille vide : ajoute ses sections (intro, couplet, refrain…).',
  editGrid: 'Modifier la grille',
  gridTitle: 'Grille de morceau',
  gridIntro: 'Une section par partie du morceau, avec ses accords, ses répétitions et ses paroles.',
  section: (index: number) => `Section ${index}`,
  sectionName: 'Nom',
  sectionNamePlaceholder: 'Couplet',
  sectionChords: 'Accords',
  sectionRepeat: 'Répétitions',
  sectionLyrics: 'Paroles',
  sectionUp: (index: number) => `Monter la section ${index}`,
  sectionDown: (index: number) => `Descendre la section ${index}`,
  removeSection: (index: number) => `Retirer la section ${index}`,
  addSection: 'Ajouter une section',
  defaultSections: ['Intro', 'Couplet', 'Refrain'],
  newSection: 'Section',
  times: (count: number) => `×${count}`,
  lyrics: 'Paroles',
  save: 'Enregistrer la grille',

  tablature: 'Tablature',
  tablatureTemplate: [
    'e|----------------|',
    'B|----------------|',
    'G|----------------|',
    'D|----------------|',
    'A|----------------|',
    'E|----------------|',
  ].join('\n'),
} as const;
