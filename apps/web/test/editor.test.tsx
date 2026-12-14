import { docToText } from '@damdipedia/shared';
import { Editor, type JSONContent } from '@tiptap/core';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ContentEditor from '../src/editor/ContentEditor';
import { contentExtensions } from '../src/editor/extensions';
import { newRepo, renderApp, renderWithServices } from './render';

const paragraph = (text: string): JSONContent => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

/** The extensions of the entry editor, on a view outside the page. */
function bareEditor() {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: contentExtensions(''),
    content: doc({ type: 'paragraph' }),
  });
  editors.push(editor);
  return editor;
}

/** Types like a keyboard does for ProseMirror: the Markdown shortcuts (input rules) run. */
function typeIn(editor: Editor, text: string) {
  for (const char of text) {
    const { view } = editor;
    const { from, to } = view.state.selection;
    const handled = view.someProp('handleTextInput', (handle) =>
      handle(view, from, to, char, () => view.state.tr.insertText(char, from, to)),
    );
    if (!handled) view.dispatch(view.state.tr.insertText(char, from, to));
  }
}

describe('Markdown shortcuts', () => {
  it.each([
    ['## ', 'heading', { level: 2 }],
    ['### ', 'heading', { level: 3 }],
    ['- ', 'bulletList', undefined],
    ['1. ', 'orderedList', undefined],
    ['[ ] ', 'taskList', undefined],
    ['> ', 'blockquote', undefined],
    ['!> ', 'callout', undefined],
    ['```js ', 'codeBlock', { language: 'js' }],
  ])('"%s" starts a %s', (shortcut, type, attrs) => {
    const editor = bareEditor();
    typeIn(editor, `${shortcut}Gamme de sol`);
    const [first] = editor.getJSON().content ?? [];
    expect(first?.type).toBe(type);
    if (attrs) expect(first?.attrs).toMatchObject(attrs);
    expect(docToText(editor.getJSON())).toBe('Gamme de sol');
  });

  it('turns a typed address into a link', () => {
    const editor = bareEditor();
    typeIn(editor, 'Voir example.org ');
    expect(editor.getHTML()).toContain('href="https://example.org"');
  });
});

describe('ContentEditor', () => {
  it('formats from the toolbar and reports the document with its text', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderWithServices(
      <ContentEditor
        entryId="entry-1"
        initialContent={doc(paragraph('Accords : G C D'))}
        onChange={onChange}
      />,
    );
    const toolbar = within(screen.getByRole('toolbar', { name: 'Mise en forme' }));
    expect(screen.getByRole('textbox', { name: 'Contenu de la fiche' }).textContent).toBe(
      'Accords : G C D',
    );
    expect(toolbar.getByRole('button', { name: 'Annuler' }).hasAttribute('disabled')).toBe(true);

    await user.click(toolbar.getByRole('button', { name: 'Encadré' }));
    expect(toolbar.getByRole('button', { name: 'Encadré' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    const [calloutDoc, calloutText] = onChange.mock.lastCall as [JSONContent, string];
    expect(calloutDoc.content?.[0]?.type).toBe('callout');
    expect(calloutText).toBe('Accords : G C D');

    await user.click(toolbar.getByRole('button', { name: 'Insérer un tableau' }));
    const tableTools = within(await screen.findByRole('group', { name: 'Tableau' }));
    await user.click(tableTools.getByRole('button', { name: 'Ajouter une ligne' }));
    const [tableDoc] = onChange.mock.lastCall as [JSONContent, string];
    const table = JSON.stringify(tableDoc).match(/"type":"tableRow"/g) ?? [];
    expect(table).toHaveLength(4);

    await user.click(tableTools.getByRole('button', { name: 'Supprimer le tableau' }));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Tableau' })).toBeNull());
    // Changes close in time are undone together: only check that something was undone.
    const [beforeUndo] = onChange.mock.lastCall as [JSONContent, string];
    expect(toolbar.getByRole('button', { name: 'Rétablir' }).hasAttribute('disabled')).toBe(true);
    await user.click(toolbar.getByRole('button', { name: 'Annuler' }));
    const [afterUndo] = onChange.mock.lastCall as [JSONContent, string];
    expect(afterUndo).not.toEqual(beforeUndo);
    expect(toolbar.getByRole('button', { name: 'Rétablir' }).hasAttribute('disabled')).toBe(false);
  });

  it('opens an empty editor when there is no content yet', () => {
    renderWithServices(
      <ContentEditor entryId="entry-1" initialContent={doc()} onChange={() => {}} />,
    );
    expect(screen.getByRole('textbox', { name: 'Contenu de la fiche' }).textContent).toBe('');
  });

  it.each([
    ['a block it does not know', doc({ type: 'chordGrid', attrs: { sections: [] } })],
    ['something that is not a document', { text: 'pas un document' }],
  ])('does not open %s, so that it is never saved over', (_case, content) => {
    const onChange = vi.fn();
    renderWithServices(
      <ContentEditor entryId="entry-1" initialContent={content} onChange={onChange} />,
    );
    expect(screen.getByRole('alert').textContent).toContain('version plus récente');
    expect(screen.queryByRole('textbox', { name: 'Contenu de la fiche' })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('saves the content of an entry with its plain text', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
    const type = await repo.createType({ name: 'Morceau', icon: 'music', fields: [] });
    const id = await repo.createEntry({
      typeId: type.id,
      spaceIds: [space.id],
      title: 'Blackbird',
    });
    await repo.updateEntry(id, { content: doc(paragraph('Intro en sol')) });
    const { user } = renderApp(`/fiches/${id}`, repo);

    const toolbar = within(await screen.findByRole('toolbar', { name: 'Mise en forme' }));
    await user.click(toolbar.getByRole('button', { name: 'Titre' }));
    await waitFor(
      async () => {
        const entry = await repo.getEntry(id);
        // An empty paragraph follows the heading, to keep writing after it.
        expect((entry?.content as JSONContent | null)?.content).toMatchObject([
          { type: 'heading', attrs: { level: 2 } },
          { type: 'paragraph' },
        ]);
        expect(entry?.content_text).toBe('Intro en sol');
      },
      { timeout: 3000 },
    );
  });
});
