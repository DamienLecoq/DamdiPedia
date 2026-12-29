import type { Editor } from '@tiptap/core';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { newRepo, renderApp } from './render';

const SAVE = { timeout: 3000 };

/** A space of notions, and a song elsewhere. */
async function notions() {
  const repo = newRepo();
  const ue5 = await repo.createSpace({ name: 'UE5', color: 'blue', description: null });
  const notion = await repo.createType({ name: 'Notion', icon: 'book-open', fields: [] });
  const create = (title: string) =>
    repo.createEntry({ typeId: notion.id, spaceIds: [ue5.id], title });
  const blueprints = await create('Blueprints');
  const events = await create('Événements');
  const variables = await create('Variables');
  return { repo, blueprints, events, variables };
}

async function openMenu(user: ReturnType<typeof renderApp>['user'], item: string) {
  await user.click(await screen.findByRole('button', { name: 'Plus' }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

/** The editor of the page, to type in it as a keyboard does for ProseMirror. */
function pageEditor(): Editor {
  const dom = screen.getByRole<HTMLElement & { editor?: Editor }>('textbox', {
    name: 'Contenu de la fiche',
  });
  if (!dom.editor) throw new Error('No editor');
  return dom.editor;
}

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

const mentionDoc = (...mentions: [string, string][]) => ({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Voir ' },
        ...mentions.map(([id, label]) => ({ type: 'mention', attrs: { id, label } })),
      ],
    },
  ],
});

describe('links between entries', () => {
  it('shows the sessions about an entry apart from its links, the latest five first (plan, line 55)', async () => {
    const { repo, blueprints, events } = await notions();
    await repo.linkEntries(events, blueprints, 'part_of');
    const [ue5] = await repo.listSpaces();
    for (let day = 1; day <= 7; day += 1) {
      const capture = await repo.createCapture(`Révision n° ${day}`);
      const session = await repo.fileCaptureAsSession(capture.id, {
        spaceId: ue5?.id ?? '',
        date: `2026-12-0${day}`,
      });
      // Both ways: a session tells about the entry, or the entry points to a session.
      if (day === 7) await repo.linkEntries(events, session, 'related_to');
      else await repo.linkEntries(session, events, 'related_to');
    }
    const { user } = renderApp(`/fiches/${events}`, repo);

    const sessions = within(await screen.findByRole('region', { name: 'Séances (7)' }));
    expect(
      sessions.getByText('Les séances qui parlent de cette fiche, les plus récentes d’abord.'),
    ).toBeTruthy();
    expect(sessions.getAllByText(/^Séance du/).map((title) => title.textContent)).toEqual([
      'Séance du 7 décembre 2026',
      'Séance du 6 décembre 2026',
      'Séance du 5 décembre 2026',
      'Séance du 4 décembre 2026',
      'Séance du 3 décembre 2026',
    ]);
    expect(sessions.getByText('Révision n° 7')).toBeTruthy();
    await user.click(sessions.getByRole('button', { name: 'Voir les 2 autres séances' }));
    expect(sessions.getAllByText(/^Séance du/)).toHaveLength(7);
    expect(sessions.queryByRole('button', { name: /autres séances/ })).toBeNull();

    // The other links keep their section, folded: the sessions are not counted there.
    await user.click(screen.getByText('Liens (1)'));
    const links = within(await screen.findByRole('region', { name: 'Fait partie de' }));
    expect(links.getByRole('link', { name: /Blueprints/ })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'En rapport avec' })).toBeNull();
  });

  it('links an entry to another by hand, and shows it from both ends', async () => {
    const { repo, blueprints, events } = await notions();
    const { user, router } = renderApp(`/fiches/${events}`, repo);

    await openMenu(user, 'Relier à une fiche');
    const dialog = within(await screen.findByRole('dialog', { name: 'Relier à une fiche' }));
    expect(dialog.getByText('Quel lien entre « Événements » et une autre fiche ?')).toBeTruthy();
    await user.selectOptions(dialog.getByRole('combobox', { name: 'Cette fiche…' }), 'part_of');
    // Nothing typed: the latest changed entries, without this one.
    const results = within(await dialog.findByRole('list', { name: 'Fiches trouvées' }));
    expect(results.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'VariablesNotion',
      'BlueprintsNotion',
    ]);
    await user.type(dialog.getByRole('searchbox', { name: 'Quelle fiche ?' }), 'blue');
    await waitFor(() => expect(results.queryByText('Variables')).toBeNull());
    await user.click(results.getByRole('button', { name: /Blueprints/ }));

    // The section opens on the new link.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const section = within(await screen.findByRole('region', { name: 'Fait partie de' }));
    expect(section.getByRole('link', { name: /Blueprints/ })).toBeTruthy();
    expect(screen.getByText('Liens (1)')).toBeTruthy();

    // From the other end, the same link reads the other way.
    await router.navigate(`/fiches/${blueprints}`);
    await user.click(await screen.findByText('Liens (1)'));
    const contains = within(await screen.findByRole('region', { name: 'Contient' }));
    await user.click(contains.getByRole('button', { name: 'Retirer le lien avec « Événements »' }));
    await waitFor(() => expect(screen.queryByText(/Liens \(/)).toBeNull());
    expect(await repo.listEntryLinks(events)).toEqual([]);
  });

  it('refuses a link that would go round in circles', async () => {
    const { repo, blueprints, events } = await notions();
    await repo.linkEntries(events, blueprints, 'prerequisite_of');
    const { user } = renderApp(`/fiches/${events}`, repo);

    await user.click(await screen.findByText('Liens (1)'));
    expect(
      within(screen.getByRole('region', { name: 'Prérequis de' })).getByText('Blueprints'),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Relier à une fiche' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.selectOptions(dialog.getByRole('combobox'), 'requires');
    await user.type(dialog.getByRole('searchbox'), 'blueprints');
    await waitFor(() => expect(dialog.queryByText('Variables')).toBeNull());
    // Enter takes the first entry found.
    await user.keyboard('{Enter}');
    expect((await dialog.findByRole('alert')).textContent).toContain('tournerait en rond');
    expect(await repo.listEntryLinks(events)).toHaveLength(1);
  });

  it('says when no entry matches', async () => {
    const { repo, events } = await notions();
    const { user } = renderApp(`/fiches/${events}`, repo);
    await openMenu(user, 'Relier à une fiche');
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(dialog.getByRole('searchbox'), 'zzz');
    expect(await dialog.findByText('Aucune fiche ne correspond.')).toBeTruthy();
  });
});

describe('@ mentions', () => {
  it('mentions an entry from the @ menu, which links to it', async () => {
    const { repo, blueprints, variables } = await notions();
    const { user } = renderApp(`/fiches/${blueprints}`, repo);
    await screen.findByRole('toolbar', { name: 'Mise en forme' });

    typeIn(pageEditor(), 'Voir @var');
    const menu = within(await screen.findByRole('listbox', { name: 'Fiches à mentionner' }));
    await waitFor(() =>
      expect(menu.getAllByRole('option').map((option) => option.textContent)).toEqual([
        'VariablesNotion',
      ]),
    );
    await user.click(menu.getByRole('option', { name: /Variables/ }));
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());

    const textbox = screen.getByRole('textbox', { name: 'Contenu de la fiche' });
    expect(within(textbox).getByRole('link', { name: '@Variables' })).toBeTruthy();
    await waitFor(async () => {
      expect(await repo.listEntryLinks(blueprints)).toMatchObject([
        { kind: 'mentions', outgoing: true, entry_id: variables },
      ]);
      expect((await repo.getEntry(blueprints))?.content_text).toBe('Voir Variables');
    }, SAVE);

    // In the links, a mention still in the text cannot be removed there.
    await user.click(await screen.findByText('Liens (1)'));
    const section = within(screen.getByRole('region', { name: 'Mentionne' }));
    expect(section.getByText('Notion · mentionnée dans ton texte')).toBeTruthy();
    expect(section.queryByRole('button', { name: /Retirer/ })).toBeNull();
  });

  it('shows the current title of a mentioned entry, and opens it', async () => {
    const { repo, blueprints, events, variables } = await notions();
    await repo.updateEntry(blueprints, {
      content: mentionDoc([events, 'Événements'], [variables, 'Variables']),
    });
    await repo.updateEntry(events, { title: 'Événements de jeu' });
    await repo.trashEntry(variables);
    const { user, router } = renderApp(`/fiches/${blueprints}`, repo);

    const textbox = within(await screen.findByRole('textbox', { name: 'Contenu de la fiche' }));
    const link = await textbox.findByRole('link', { name: '@Événements de jeu' });
    expect((await textbox.findByTitle('Cette fiche est dans la corbeille.')).textContent).toBe(
      '@Variables',
    );
    await user.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/fiches/${events}`));
    // The other end lists who mentions it.
    await user.click(await screen.findByText('Liens (1)'));
    const mentionedIn = within(screen.getByRole('region', { name: 'Mentionnée dans' }));
    expect(mentionedIn.getByText('Blueprints')).toBeTruthy();
    expect(mentionedIn.queryByRole('button', { name: /Retirer/ })).toBeNull();
  });
});
