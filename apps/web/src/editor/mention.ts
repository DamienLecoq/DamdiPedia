import { Mention } from '@tiptap/extension-mention';
import { ReactNodeViewRenderer, ReactRenderer } from '@tiptap/react';
import type { EntrySummary } from '@/data/repo';
import {
  MentionList,
  MentionView,
  type MentionListHandle,
  type MentionListProps,
} from './MentionViews';

/** Mentions in the schema only: enough to read and check a stored document. */
export const MentionNode = Mention;

/**
 * @ mentions of entries (spec 10.4): typing @ opens a menu of entries, and the chosen one is
 * stored as { id, label }. In the text, a mention shows the entry's current title and opens it.
 * The database links the entry to each entry it mentions.
 */
export function mentionExtension(find: (query: string) => Promise<EntrySummary[]>) {
  return Mention.extend({
    addNodeView() {
      return ReactNodeViewRenderer(MentionView, { as: 'span' });
    },
  }).configure({
    suggestion: {
      char: '@',
      debounce: 120,
      items: ({ query }) => find(query),
      render: () => {
        let renderer: ReactRenderer<MentionListHandle, MentionListProps> | null = null;
        let unmount: (() => void) | null = null;
        return {
          onStart(props) {
            renderer = new ReactRenderer(MentionList, { props, editor: props.editor });
            renderer.element.classList.add('z-50');
            unmount = props.mount(renderer.element);
          },
          onUpdate(props) {
            renderer?.updateProps(props);
          },
          // Escape closes the menu: the suggestion plugin handles it.
          onKeyDown({ event }) {
            return renderer?.ref?.onKeyDown(event) ?? false;
          },
          onExit() {
            unmount?.();
            renderer?.destroy();
            renderer = null;
            unmount = null;
          },
        };
      },
    },
  });
}
