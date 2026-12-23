/** Chord diagrams (spec 10.4): kept for the « accords » format of the Notation block (lot 5). */
export const musicText = {
  diagrams: (count: number) => (count === 1 ? 'Diagramme de l’accord' : 'Diagrammes des accords'),
  diagram: (name: string) => `Accord ${name}`,
  unknownChord: (name: string) => `Accord ${name} : position inconnue`,
  unknown: '?',
  baseFret: (fret: number) => `${fret}fr`,
} as const;
