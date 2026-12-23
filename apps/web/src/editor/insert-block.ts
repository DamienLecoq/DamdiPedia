import type { Content, SingleCommands } from '@tiptap/core';
import { NodeSelection, type EditorState } from '@tiptap/pm/state';

/**
 * Adds a block where the cursor is. A selected block (a song grid just changed, for instance)
 * stays: the new one goes after it instead of replacing it.
 */
export function insertBlock(state: EditorState, commands: SingleCommands, content: Content) {
  const { selection } = state;
  return selection instanceof NodeSelection
    ? commands.insertContentAt(selection.to, content)
    : commands.insertContent(content);
}
