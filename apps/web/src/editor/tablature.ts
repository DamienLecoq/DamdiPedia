import { mergeAttributes, Node } from '@tiptap/core';
import { musicText } from '@/texts/music';
import { insertBlock } from './insert-block';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tablature: {
      /** Adds a tablature, six empty strings to fill. */
      insertTablature: () => ReturnType;
    };
  }
}

/**
 * A tablature (spec 10.4): text in a fixed-width font, kept as typed, spaces and lines included.
 * Enter makes a new line; three in a row at the end, or Ctrl+Enter, leave it.
 */
export const Tablature = Node.create({
  name: 'tablature',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,

  parseHTML() {
    return [{ tag: 'pre[data-tablature]', preserveWhitespace: 'full' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'pre',
      mergeAttributes(HTMLAttributes, {
        'data-tablature': '',
        class: 'tablature',
        'aria-label': musicText.tablature,
      }),
      ['code', 0],
    ];
  },

  addCommands() {
    return {
      insertTablature:
        () =>
        ({ state, commands }) =>
          insertBlock(state, commands, {
            type: this.name,
            content: [{ type: 'text', text: musicText.tablatureTemplate }],
          }),
    };
  },

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parent.type !== this.type) return false;
        const atEnd = $from.parentOffset === $from.parent.content.size;
        if (!atEnd || !$from.parent.textContent.endsWith('\n\n')) return false;
        return editor
          .chain()
          .command(({ tr }) => {
            tr.delete($from.pos - 2, $from.pos);
            return true;
          })
          .exitCode()
          .run();
      },
      Backspace: ({ editor }) => {
        const { $anchor, empty } = editor.state.selection;
        if (!empty || $anchor.parent.type !== this.type) return false;
        if ($anchor.parent.textContent.length > 0) return false;
        return editor.commands.clearNodes();
      },
    };
  },
});
