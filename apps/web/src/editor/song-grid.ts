import { mergeAttributes, Node } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { readSongSections, type SongSection } from '@damdipedia/shared';
import { musicText } from '@/texts/music';
import { insertBlock } from './insert-block';
import { SongGridView } from './SongGridView';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    songGrid: {
      /** Adds a song grid with a few sections to fill. */
      insertSongGrid: () => ReturnType;
    };
  }
}

/** The sections of a new grid: intro, verse, chorus, empty. */
export function starterSections(): SongSection[] {
  return musicText.defaultSections.map((name) => ({ name, chords: '', repeat: 1, lyrics: '' }));
}

/**
 * A song grid (spec 10.4): its sections (name, chords, repeats) with their lyrics beside, and the
 * diagrams of its chords. One block, changed from its "Modifier la grille" window; stored as
 * { sections } in the document.
 */
export const SongGrid = Node.create({
  name: 'songGrid',
  group: 'block',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      sections: {
        default: [],
        parseHTML: (element) => {
          try {
            return readSongSections(JSON.parse(element.getAttribute('data-sections') ?? '[]'));
          } catch {
            return [];
          }
        },
        renderHTML: (attributes) => ({
          'data-sections': JSON.stringify(readSongSections(attributes.sections)),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-song-grid]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-song-grid': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SongGridView);
  },

  addCommands() {
    return {
      insertSongGrid:
        () =>
        ({ state, commands }) =>
          insertBlock(state, commands, { type: this.name, attrs: { sections: starterSections() } }),
    };
  },
});
