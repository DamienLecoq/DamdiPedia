import { mergeAttributes, Node } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { BLOCK_NODE, blockAttrs, type Block } from '@damdipedia/shared';
import { insertBlock } from './insert-block';
import { ConfigBlockView } from './ConfigBlockView';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    configBlock: {
      /** Adds a general block (spec 10.4) where the cursor is. */
      insertConfigBlock: (block: Block) => ReturnType;
    };
  }
}

function jsonAttribute(name: 'config' | 'data') {
  return {
    default: {},
    parseHTML: (element: HTMLElement) => {
      try {
        return JSON.parse(element.getAttribute(`data-${name}`) ?? '{}') as unknown;
      } catch {
        return {};
      }
    },
    renderHTML: (attributes: Record<string, unknown>) => ({
      [`data-${name}`]: JSON.stringify(attributes[name] ?? {}),
    }),
  };
}

/**
 * A general block of the content (spec 10.4): a table, sections or steps, with its settings
 * (`config`) and what was filled in (`data`). One atom node, changed from its window.
 */
export const ConfigBlock = Node.create({
  name: BLOCK_NODE,
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      kind: {
        default: 'sections',
        parseHTML: (element) => element.getAttribute('data-kind') ?? 'sections',
        renderHTML: (attributes) => ({ 'data-kind': String(attributes.kind) }),
      },
      config: jsonAttribute('config'),
      data: jsonAttribute('data'),
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-config-block]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-config-block': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ConfigBlockView);
  },

  addCommands() {
    return {
      insertConfigBlock:
        (block) =>
        ({ state, commands }) =>
          insertBlock(state, commands, { type: this.name, attrs: blockAttrs(block) }),
    };
  },
});
