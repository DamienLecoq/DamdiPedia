import type { FieldDef } from '@damdipedia/shared';
import type { JSONContent } from '@tiptap/core';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { newRepo, renderApp } from './render';

const SAVE = { timeout: 3000 };

const CHORDS: FieldDef = { key: 'accords', label: 'Accords', kind: 'chords' };
const STRUM: FieldDef = { key: 'grattage', label: 'Grattage', kind: 'strum' };

/** Wonderwall, a song of the guitar space (annex A3). */
async function wonderwall() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
  const song = await repo.createType({ name: 'Morceau', icon: 'music', fields: [CHORDS, STRUM] });
  const id = await repo.createEntry({ typeId: song.id, spaceIds: [space.id], title: 'Wonderwall' });
  return { repo, id };
}

describe('a song', () => {
  it('shows its chords as diagrams, and builds its strum pattern with the buttons', async () => {
    const { repo, id } = await wonderwall();
    const { user } = renderApp(`/fiches/${id}`, repo);

    await user.type(await screen.findByLabelText('Accords'), 'Em7 G Dsus4 A7sus4 Cadd9 H9');
    const diagrams = within(screen.getByRole('list', { name: 'Diagrammes des accords' }));
    expect(diagrams.getAllByRole('img').map((figure) => figure.getAttribute('aria-label'))).toEqual(
      ['Accord Em7', 'Accord G', 'Accord Dsus4', 'Accord A7sus4', 'Accord Cadd9'],
    );

    const keys = within(screen.getByRole('group', { name: 'Ajouter au motif' }));
    await user.click(keys.getByRole('button', { name: 'Vers le bas' }));
    await user.click(keys.getByRole('button', { name: 'Temps suivant' }));
    await user.click(keys.getByRole('button', { name: 'Vers le bas' }));
    await user.click(keys.getByRole('button', { name: 'Vers le haut' }));
    expect(
      screen.getByRole('img', {
        name: 'Motif de grattage : vers le bas ; vers le bas, vers le haut',
      }),
    ).toBeTruthy();
    // Typed with letters: they become arrows.
    await user.type(screen.getByLabelText('Grattage'), ' UDU');
    expect(screen.getByLabelText<HTMLInputElement>('Grattage').value).toBe('↓ ↓↑ ↑↓↑');
    await user.type(screen.getByLabelText('Grattage'), 'z');
    expect(screen.getByText(/Motif illisible/)).toBeTruthy();

    await waitFor(async () => {
      expect((await repo.getEntry(id))?.fields).toEqual({
        accords: 'Em7 G Dsus4 A7sus4 Cadd9 H9',
        grattage: '↓ ↓↑ ↑↓↑',
      });
    }, SAVE);
  });

  it('has a song grid with its lyrics, and a tablature, in its content', async () => {
    const { repo, id } = await wonderwall();
    const { user } = renderApp(`/fiches/${id}`, repo);

    const toolbar = within(await screen.findByRole('toolbar', { name: 'Mise en forme' }));
    await user.click(toolbar.getByRole('button', { name: 'Grille de morceau' }));
    expect(await screen.findByText(/Grille vide/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Modifier la grille' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Grille de morceau' }));
    const section = (n: number) => within(dialog.getByRole('listitem', { name: `Section ${n}` }));
    await user.type(section(1).getByLabelText('Accords'), 'Em7 G Dsus4 A7sus4');
    await user.clear(section(1).getByLabelText('Répétitions'));
    await user.type(section(1).getByLabelText('Répétitions'), '2');
    await user.type(section(2).getByLabelText('Accords'), 'Em7 G Dsus4 A7sus4');
    await user.type(section(2).getByLabelText('Paroles'), 'Today is gonna be the day');
    await user.click(dialog.getByRole('button', { name: 'Retirer la section 3' }));
    await user.click(dialog.getByRole('button', { name: 'Ajouter une section' }));
    await user.clear(section(3).getByLabelText('Nom'));
    await user.type(section(3).getByLabelText('Nom'), 'Refrain');
    await user.type(section(3).getByLabelText('Accords'), 'Cadd9 Em7 G');
    await user.click(dialog.getByRole('button', { name: 'Enregistrer la grille' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('heading', { name: 'Intro ×2' })).toBeTruthy();
    expect(screen.getAllByText('Today is gonna be the day').length).toBeGreaterThan(0);
    // The diagrams of every chord of the grid, each once.
    expect(
      within(screen.getByRole('list', { name: 'Diagrammes des accords' })).getAllByRole('img'),
    ).toHaveLength(5);

    await user.click(toolbar.getByRole('button', { name: 'Tablature' }));
    await waitFor(async () => {
      const entry = await repo.getEntry(id);
      const content = (entry?.content as JSONContent | null)?.content ?? [];
      expect(content.map((node) => node.type)).toContain('tablature');
      expect(content.find((node) => node.type === 'songGrid')?.attrs?.sections).toEqual([
        { name: 'Intro', chords: 'Em7 G Dsus4 A7sus4', repeat: 2, lyrics: '' },
        {
          name: 'Couplet',
          chords: 'Em7 G Dsus4 A7sus4',
          repeat: 1,
          lyrics: 'Today is gonna be the day',
        },
        { name: 'Refrain', chords: 'Cadd9 Em7 G', repeat: 1, lyrics: '' },
      ]);
      expect(entry?.content_text).toContain('Couplet : Em7 G Dsus4 A7sus4');
      expect(entry?.content_text).toContain('e|----------------|');
    }, SAVE);
  });
});
