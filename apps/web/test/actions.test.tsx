import type { MemoryEvent, MemoryMode } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { MemoryActionTarget } from '../src/lib/api';
import { formatCalendarDay, localDay } from '../src/lib/dates';
import { newRepo, renderApp } from './render';

async function japanese() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'pink', description: null });
  const lesson = await repo.createType({ name: 'Leçon', icon: 'book', fields: [] });
  const word = await repo.createType({ name: 'Mot', icon: 'book', fields: [] });
  const kana = await repo.createEntry({
    typeId: lesson.id,
    spaceIds: [space.id],
    title: 'Les kana',
  });
  const neko = await repo.createEntry({ typeId: word.id, spaceIds: [space.id], title: 'Neko' });
  return { repo, space, lesson, word, kana, neko };
}

/** The Memory as the Worker plays it, focused on the entry. */
function memory(answers: Partial<Record<MemoryMode, string>>) {
  return vi.fn(
    (
      _instruction: string,
      mode: MemoryMode,
      onEvent: (event: MemoryEvent) => void,
      _signal?: AbortSignal,
      _action?: MemoryActionTarget,
    ) => {
      onEvent({ type: 'step', text: 'Je lis la fiche…' });
      const text = answers[mode];
      if (text !== undefined) onEvent({ type: 'answer', text, mode });
      return Promise.resolve();
    },
  );
}

describe('custom AI actions (spec 8.11, step 7)', () => {
  it('lists the app’s « Résumer », adds, changes and removes actions in Réglages', async () => {
    const { repo, lesson } = await japanese();
    const { user } = renderApp('/reglages', repo);

    const card = within(await screen.findByRole('region', { name: 'Actions IA' }));
    expect(await card.findByText('Résumer')).toBeTruthy();
    expect(card.getAllByText('Fournie')).toHaveLength(3);
    expect(card.getByText('Chaque espace · les 30 derniers jours')).toBeTruthy();
    expect(card.getByText('Fiche de révision')).toBeTruthy();
    expect(card.getByText('Toutes les fiches · crée une fiche')).toBeTruthy();

    await user.click(card.getByRole('button', { name: 'Nouvelle action' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Nouvelle action' }));
    const save = dialog.getByRole('button', { name: 'Enregistrer' });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await user.type(dialog.getByLabelText('Nom'), 'Fiche mémo');
    await user.type(dialog.getByLabelText('Consigne'), 'Fais une fiche mémo avec 5 exemples.');
    await user.selectOptions(dialog.getByLabelText('Sur'), `type:${lesson.id}`);
    await user.click(save);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await card.findByText('Fiche mémo')).toBeTruthy();
    expect(card.getByText('Fiches « Leçon »')).toBeTruthy();
    expect((await repo.listActions()).map((action) => action.name)).toEqual(['Fiche mémo']);

    // Changing the app's one keeps it under its key.
    await user.click(card.getByRole('button', { name: 'Actions pour « Résumer »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Modifier' }));
    const edit = within(await screen.findByRole('dialog', { name: 'Modifier l’action' }));
    await user.clear(edit.getByLabelText('Nom'));
    await user.type(edit.getByLabelText('Nom'), 'Résumé');
    await user.click(edit.getByRole('button', { name: 'Enregistrer' }));
    expect(await card.findByText('Résumé')).toBeTruthy();
    expect((await repo.listActions()).find((action) => action.builtin)?.name).toBe('Résumé');

    // Removed: the app's one stays hidden, one's own goes.
    await user.click(card.getByRole('button', { name: 'Actions pour « Résumé »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Retirer' }));
    await waitFor(() => expect(card.queryByText('Résumé')).toBeNull());
    await user.click(card.getByRole('button', { name: 'Actions pour « Fiche mémo »' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Retirer' }));
    await waitFor(() => expect(card.queryByText('Fiche mémo')).toBeNull());
    expect(await repo.listActions()).toHaveLength(1);
  });

  it('runs an action from the entry’s menu, shows its answer, and widens it', async () => {
    const { repo, lesson, kana } = await japanese();
    await repo.saveAction({
      id: null,
      builtin: null,
      draft: {
        name: 'Fiche mémo',
        instruction: 'Fais une fiche mémo.',
        type_id: lesson.id,
        space_id: null,
        knowledge: 'base',
        output: 'answer',
        target: 'entry',
        period_days: null,
        result_type_id: null,
      },
    });
    const askMemory = memory({
      base: 'Les kana : **hiragana** et katakana.',
      base_general: 'Les kana viennent des kanji.',
    });
    const { user } = renderApp(`/fiches/${kana}`, repo, { askMemory });

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    expect(await screen.findByRole('menuitem', { name: 'Résumer' })).toBeTruthy();
    await user.click(screen.getByRole('menuitem', { name: 'Fiche mémo' }));

    expect(askMemory).toHaveBeenCalledWith(
      'Fais une fiche mémo.',
      'base',
      expect.any(Function),
      expect.any(AbortSignal),
      { entry_id: kana, output: 'answer', action_name: 'Fiche mémo' },
    );
    const run = within(await screen.findByRole('region', { name: 'Action « Fiche mémo »' }));
    expect(await run.findByText('hiragana')).toBeTruthy();

    await user.click(run.getByRole('button', { name: 'Élargir à la connaissance générale' }));
    expect(await run.findByText('Les kana viennent des kanji.')).toBeTruthy();
    expect(askMemory).toHaveBeenLastCalledWith(
      'Fais une fiche mémo.',
      'base_general',
      expect.any(Function),
      expect.any(AbortSignal),
      { entry_id: kana, output: 'answer', action_name: 'Fiche mémo' },
    );

    await user.click(run.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('region', { name: 'Action « Fiche mémo »' })).toBeNull();
  });

  it('offers an action of a type only on its entries', async () => {
    const { repo, lesson, neko } = await japanese();
    await repo.saveAction({
      id: null,
      builtin: null,
      draft: {
        name: 'Fiche mémo',
        instruction: 'Fais une fiche mémo.',
        type_id: lesson.id,
        space_id: null,
        knowledge: 'base',
        output: 'answer',
        target: 'entry',
        period_days: null,
        result_type_id: null,
      },
    });
    const { user } = renderApp(`/fiches/${neko}`, repo);
    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    expect(await screen.findByRole('menuitem', { name: 'Résumer' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Fiche mémo' })).toBeNull();
  });

  it('creates an entry from the answer: « Fiche de révision », linked, in the same spaces', async () => {
    const { repo, lesson, kana, space } = await japanese();
    const askMemory = vi.fn(
      (
        _instruction: string,
        mode: MemoryMode,
        onEvent: (event: MemoryEvent) => void,
        _signal?: AbortSignal,
        _action?: MemoryActionTarget,
      ) => {
        onEvent({
          type: 'source',
          source: {
            ref: 'e1',
            kind: 'entry',
            entry_id: kana,
            title: 'Les kana',
            file_id: null,
            page: null,
          },
        });
        onEvent({
          type: 'answer',
          text: 'À retenir :\n- **46** hiragana [[e1]]\n1. Combien de kana ? 46',
          mode,
        });
        return Promise.resolve();
      },
    );
    const { user, router } = renderApp(`/fiches/${kana}`, repo, { askMemory });

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Fiche de révision' }));
    expect(askMemory.mock.calls[0]?.[4]).toEqual({
      entry_id: kana,
      output: 'new_entry',
      action_name: 'Fiche de révision',
    });
    const run = within(await screen.findByRole('region', { name: 'Action « Fiche de révision »' }));
    expect(await run.findByText('Nouvelle fiche « Leçon », reliée à celle-ci.')).toBeTruthy();
    await user.click(run.getByRole('button', { name: 'Créer la fiche' }));

    await waitFor(() => expect(router.state.location.pathname).not.toBe(`/fiches/${kana}`));
    const id = router.state.location.pathname.split('/').at(-1) ?? '';
    const created = await repo.getEntry(id);
    expect(created).toMatchObject({
      title: 'Fiche de révision : Les kana',
      type_id: lesson.id,
      space_ids: [space.id],
    });
    expect(created?.content).toEqual({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'À retenir :' }] },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    { type: 'text', text: '46', marks: [{ type: 'bold' }] },
                    { type: 'text', text: ' hiragana ' },
                    { type: 'mention', attrs: { id: kana, label: 'Les kana' } },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: 'orderedList',
          content: [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Combien de kana ? 46' }] },
              ],
            },
          ],
        },
      ],
    });
    expect((await repo.listEntryLinks(id)).map((link) => link.entry_id)).toContain(kana);
  });

  it('proposes changes to the entry, any field, to validate in the usual panel', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Jeux', color: 'blue', description: null });
    const game = await repo.createType({
      name: 'Jeu',
      icon: 'gamepad',
      fields: [{ key: 'note', label: 'Note', kind: 'number' }],
    });
    const hades = await repo.createEntry({ typeId: game.id, spaceIds: [space.id], title: 'Hades' });
    await repo.updateEntry(hades, { fields: { note: 14 } });
    await repo.saveAction({
      id: null,
      builtin: null,
      draft: {
        name: 'Noter selon mes critères',
        instruction: 'Note ce jeu sur 20 selon mes critères.',
        type_id: game.id,
        space_id: null,
        knowledge: 'base',
        output: 'proposals',
        target: 'entry',
        period_days: null,
        result_type_id: null,
      },
    });
    const askMemory = vi.fn(
      async (
        _instruction: string,
        mode: MemoryMode,
        onEvent: (event: MemoryEvent) => void,
        _signal?: AbortSignal,
        _action?: MemoryActionTarget,
      ) => {
        onEvent({ type: 'answer', text: '- Note : 17, pour sa rejouabilité.', mode });
        const stored = await repo.storeEntryProposals({
          entryId: hades,
          kind: 'action',
          proposals: [
            {
              id: crypto.randomUUID(),
              op: 'update_entry',
              target_entry_id: hades,
              payload: { fields: { note: 17 } },
              preview: {
                title: 'Hades',
                type_name: 'Jeu',
                fields: [{ key: 'note', label: 'Note', kind: 'number' }],
                before: { note: 14 },
                note: 'Noter selon mes critères',
              },
              reason: 'Sa rejouabilité.',
              quote: null,
            },
          ],
        });
        onEvent({ type: 'proposals', pending: stored.pending, applied: stored.applied });
      },
    );
    const { user } = renderApp(`/fiches/${hades}`, repo, { askMemory });

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Noter selon mes critères' }));
    expect(await screen.findByText('1 changement à valider, juste dessous.')).toBeTruthy();
    const panel = within(
      await screen.findByRole('region', { name: '✨ Noter selon mes critères' }),
    );
    expect(panel.getByText('Note : 17')).toBeTruthy();
    expect(panel.getByText('avant : 14')).toBeTruthy();
    await user.click(panel.getByRole('button', { name: 'Tout valider' }));
    await waitFor(async () => expect((await repo.getEntry(hades))?.fields.note).toBe(17));
  });

  it('sets what an action gives, and the type of the entry it creates', async () => {
    const { repo, word } = await japanese();
    const { user } = renderApp('/reglages', repo);
    const card = within(await screen.findByRole('region', { name: 'Actions IA' }));
    await user.click(await card.findByRole('button', { name: 'Nouvelle action' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Nouvelle action' }));
    await user.type(dialog.getByLabelText('Nom'), 'Exemples');
    await user.type(dialog.getByLabelText('Consigne'), 'Donne 5 exemples.');
    expect(dialog.queryByLabelText('Type de la nouvelle fiche')).toBeNull();
    await user.selectOptions(dialog.getByLabelText('Ce que fait l’IA'), 'new_entry');
    await user.selectOptions(dialog.getByLabelText('Type de la nouvelle fiche'), word.id);
    await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(async () =>
      expect(await repo.listActions()).toEqual([
        expect.objectContaining({ name: 'Exemples', output: 'new_entry', result_type_id: word.id }),
      ]),
    );
  });

  it('runs « Bilan du mois » on a space, over its last 30 days, from the space’s menu', async () => {
    const { repo, space } = await japanese();
    const askMemory = memory({ base: 'Ce mois-ci : **6 séances**, les katakana avancent.' });
    const { user } = renderApp(`/espaces/${space.id}`, repo, { askMemory });

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    // Entry actions are not offered on a space.
    expect(screen.queryByRole('menuitem', { name: 'Résumer' })).toBeNull();
    await user.click(await screen.findByRole('menuitem', { name: 'Bilan du mois' }));
    expect(askMemory.mock.calls[0]?.[4]).toEqual({
      space_id: space.id,
      period_days: 30,
      output: 'answer',
      action_name: 'Bilan du mois',
    });
    const run = within(await screen.findByRole('region', { name: 'Action « Bilan du mois »' }));
    expect(await run.findByText('6 séances')).toBeTruthy();
    await user.click(run.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('region', { name: 'Action « Bilan du mois »' })).toBeNull();
  });

  it('keeps the review of a space as an entry of it, when the action creates one', async () => {
    const { repo, space, lesson } = await japanese();
    await repo.saveAction({
      id: null,
      builtin: null,
      draft: {
        name: 'Bilan de la semaine',
        instruction: 'Fais le bilan de ma semaine.',
        target: 'space',
        type_id: null,
        space_id: space.id,
        period_days: 7,
        knowledge: 'base',
        output: 'new_entry',
        result_type_id: null,
      },
    });
    const askMemory = memory({ base: 'Trois séances.' });
    const { user, router } = renderApp(`/espaces/${space.id}`, repo, { askMemory });

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Bilan de la semaine' }));
    expect(askMemory.mock.calls[0]?.[4]).toMatchObject({ space_id: space.id, period_days: 7 });
    const run = within(
      await screen.findByRole('region', { name: 'Action « Bilan de la semaine »' }),
    );
    expect(
      await run.findByText('Nouvelle fiche « Leçon », dans l’espace « Japonais ».'),
    ).toBeTruthy();
    await user.click(run.getByRole('button', { name: 'Créer la fiche' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/fiches\//));
    const id = router.state.location.pathname.split('/').at(-1) ?? '';
    expect(await repo.getEntry(id)).toMatchObject({
      title: `Bilan de la semaine : Japonais (${formatCalendarDay(localDay())})`,
      type_id: lesson.id,
      space_ids: [space.id],
    });
  });

  it('sets an action on a whole space, with its period, and no proposals there', async () => {
    const { repo, space } = await japanese();
    const { user } = renderApp('/reglages', repo);
    const card = within(await screen.findByRole('region', { name: 'Actions IA' }));
    await user.click(await card.findByRole('button', { name: 'Nouvelle action' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Nouvelle action' }));
    await user.type(dialog.getByLabelText('Nom'), 'Bilan de la semaine');
    await user.type(dialog.getByLabelText('Consigne'), 'Fais le bilan de ma semaine.');
    expect(dialog.queryByLabelText('Sur la période')).toBeNull();
    await user.selectOptions(dialog.getByLabelText('Sur'), `whole:${space.id}`);
    await user.selectOptions(dialog.getByLabelText('Sur la période'), '7');
    expect(
      dialog.queryByRole('option', { name: 'Proposer des changements à la fiche' }),
    ).toBeNull();
    await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));
    expect(await card.findByText('L’espace « Japonais » · les 7 derniers jours')).toBeTruthy();
    expect((await repo.listActions())[0]).toMatchObject({
      target: 'space',
      space_id: space.id,
      period_days: 7,
      type_id: null,
    });
  });
});
