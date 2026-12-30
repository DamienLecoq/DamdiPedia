import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RepoError, type EntryBase, type Repo } from '../src/data/repo';
import { keepEdit, readKeptEdits, sendKeptEdits } from '../src/entry/kept-edits';
import { newRepo, renderApp } from './render';

/** Changing an entry without a network (step 13, lot 1). */

const SAVE = { timeout: 3000 };
/** The account of renderApp. */
const USER = 'user-a';

function setOnline(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
  act(() => {
    window.dispatchEvent(new Event(value ? 'online' : 'offline'));
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  window.dispatchEvent(new Event('online'));
});

async function accountWithEntry() {
  const repo = newRepo();
  const japanese = await repo.createSpace({ name: 'Japonais', color: 'blue', description: null });
  const lesson = await repo.createType({ name: 'Leçon', icon: 'book', fields: [] });
  const id = await repo.createEntry({
    typeId: lesson.id,
    spaceIds: [japanese.id],
    title: 'Particules',
  });
  const entry = await repo.getEntry(id);
  const base: EntryBase = { title: 'Particules', fields: {}, content: entry?.content ?? null };
  return { repo, id, base };
}

describe('changing an entry without a network', () => {
  it('keeps the changes on this device, then sends them once the network is back', async () => {
    const { repo, id } = await accountWithEntry();
    const { user } = renderApp(`/fiches/${id}`, repo);
    const title = await screen.findByRole('textbox', { name: 'Titre' });

    setOnline(false);
    await user.type(title, ' は');
    expect(await screen.findByText('Gardé sur cet appareil', {}, SAVE)).toBeTruthy();
    expect(
      screen.getByText(
        '« Particules は » modifiée sur cet appareil : elle partira au retour du réseau.',
      ),
    ).toBeTruthy();
    expect((await repo.getEntry(id))?.title).toBe('Particules');

    setOnline(true);
    await waitFor(async () => expect((await repo.getEntry(id))?.title).toBe('Particules は'));
    expect(await screen.findByText('Enregistré')).toBeTruthy();
    expect(screen.queryByText(/modifiée sur cet appareil/)).toBeNull();
    expect(readKeptEdits(USER)).toEqual([]);
  });

  it('keeps them too when the network drops on the way', async () => {
    const { repo, id } = await accountWithEntry();
    const dropping: Repo = {
      ...repo,
      updateEntry: () => Promise.reject(new RepoError('network')),
    };
    const { user } = renderApp(`/fiches/${id}`, dropping);

    await user.type(await screen.findByRole('textbox', { name: 'Titre' }), ' は');
    // Kept, then sent by the way of the changes kept, the network being there.
    await waitFor(async () => expect((await repo.getEntry(id))?.title).toBe('Particules は'), SAVE);
    expect(await screen.findByText('Enregistré')).toBeTruthy();
  });

  it('opens an entry with the changes kept on this device, even after the app was closed', async () => {
    const { repo, id, base } = await accountWithEntry();
    keepEdit(USER, id, base, { title: 'Particules : révision' });
    const unreachable: Repo = {
      ...repo,
      applyKeptEdit: () => Promise.reject(new RepoError('network')),
    };
    renderApp(`/fiches/${id}`, unreachable);

    expect(await screen.findByDisplayValue('Particules : révision')).toBeTruthy();
    expect(screen.getByText(/« Particules : révision » modifiée sur cet appareil/)).toBeTruthy();
    expect(readKeptEdits(USER)).toHaveLength(1);
  });

  it('says when the entry changed elsewhere meanwhile, the other state in its history', async () => {
    const { repo, id, base } = await accountWithEntry();
    keepEdit(USER, id, base, { title: 'Particules : révision' });
    await repo.updateEntry(id, { title: 'Particules (bis)' });
    const { user } = renderApp(`/fiches/${id}`, repo);

    expect(
      await screen.findByText(
        '« Particules : révision » avait aussi changé ailleurs pendant que tu étais sans réseau : ta version est gardée, l’autre est dans son historique.',
      ),
    ).toBeTruthy();
    expect((await repo.getEntry(id))?.title).toBe('Particules : révision');

    await user.click(screen.getByRole('button', { name: 'Plus' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Historique des versions' }));
    const history = within(await screen.findByRole('dialog', { name: 'Historique des versions' }));
    expect(await history.findByText('Avant tes modifications faites sans réseau')).toBeTruthy();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'OK' }));
    expect(screen.queryByText(/avait aussi changé ailleurs/)).toBeNull();
  });

  it('says when the entry was deleted elsewhere, and drops what was kept for it', async () => {
    const { repo, id, base } = await accountWithEntry();
    keepEdit(USER, id, base, { title: 'Particules : révision' });
    await repo.trashEntry(id);
    await repo.deleteEntryForever(id);
    renderApp('/journal', repo);

    expect(
      await screen.findByText(
        '« Particules : révision » a été supprimée ailleurs : ce que tu y as changé sans réseau n’a pas pu être gardé.',
      ),
    ).toBeTruthy();
    expect(readKeptEdits(USER)).toEqual([]);
  });
});

describe('the changes kept on this device', () => {
  it('gathers the changes of an entry, and sends again what came while sending', async () => {
    const base: EntryBase = { title: 'Kana', fields: { n: 0 }, content: null };
    keepEdit(USER, 'e1', base, { title: 'A' });
    keepEdit(USER, 'e1', { ...base, title: 'ignoré' }, { fields: { n: 1 } });
    expect(readKeptEdits(USER)).toEqual([
      { entryId: 'e1', title: 'A', base, patch: { title: 'A', fields: { n: 1 } }, rev: 2 },
    ]);

    const sent: unknown[] = [];
    const sender = {
      apply: (edit: { patch: unknown }) => {
        sent.push(edit.patch);
        if (sent.length === 1) keepEdit(USER, 'e1', base, { title: 'B' });
        return Promise.resolve({ conflict: false, fields: { n: 1, auto: true } });
      },
      applied: () => undefined,
    };
    expect(await sendKeptEdits(USER, sender)).toEqual({ sent: 1, failed: false });
    // What came meanwhile waits, from what the base now holds.
    expect(readKeptEdits(USER)).toEqual([
      {
        entryId: 'e1',
        title: 'B',
        base: { title: 'A', fields: { n: 1, auto: true }, content: null },
        patch: { title: 'B', fields: { n: 1 } },
        rev: 3,
      },
    ]);

    expect(await sendKeptEdits(USER, sender)).toEqual({ sent: 1, failed: false });
    expect(readKeptEdits(USER)).toEqual([]);
  });

  it('stops at the first that cannot be sent, and keeps it', async () => {
    keepEdit(USER, 'e1', { title: 'Kana', fields: {}, content: null }, { title: 'A' });
    const failing = {
      apply: () => Promise.reject(new RepoError('network')),
      applied: () => undefined,
    };
    expect(await sendKeptEdits(USER, failing)).toEqual({ sent: 0, failed: true });
    expect(readKeptEdits(USER)).toHaveLength(1);
  });
});
