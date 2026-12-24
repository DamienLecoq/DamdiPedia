import type { FieldDef } from '@damdipedia/shared';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { newRepo, renderApp } from './render';

/** Saving waits 600 ms after the last change. */
const SAVE = { timeout: 3000 };

const FIELDS: FieldDef[] = [
  { key: 'prix', label: 'Prix', kind: 'number', unit: '€', web_fillable: true },
  { key: 'duree', label: 'Durée moyenne', kind: 'duration', web_fillable: true },
  { key: 'statut', label: 'Statut', kind: 'text' },
];
const PAGE = 'https://www.nintendo.com/fr-fr/celeste';

async function celeste() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Jeux', color: 'blue', description: null });
  const type = await repo.createType({ name: 'Jeu', icon: 'gamepad', fields: FIELDS });
  const id = await repo.createEntry({ typeId: type.id, spaceIds: [space.id], title: 'Celeste' });
  await repo.updateEntry(id, {
    fields: { prix: 20, statut: 'Fini', _sources: { prix: { url: PAGE, date: '2026-12-24' } } },
  });
  return { repo, id };
}

describe('values found on the web', () => {
  it('shows the page a value comes from, and forgets it once the value is changed by hand', async () => {
    const { repo, id } = await celeste();
    const { user } = renderApp(`/fiches/${id}`, repo);

    const source = await screen.findByRole('link', { name: 'Source : nintendo.com' });
    expect(source.getAttribute('href')).toBe(PAGE);
    expect(source.getAttribute('target')).toBe('_blank');

    const price = screen.getByLabelText('Prix');
    await user.clear(price);
    await user.type(price, '15');
    expect(await screen.findByText('Enregistré', {}, SAVE)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Source : nintendo.com' })).toBeNull();
    expect((await repo.getEntry(id))?.fields).toEqual({ prix: 15, statut: 'Fini' });
  });

  it('asks Claude to look up the empty public values, through the connector', async () => {
    const { repo, id } = await celeste();
    const { user } = renderApp(`/fiches/${id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    const ask = await screen.findByRole('menuitem', { name: 'Compléter depuis le web' });
    const url = new URL(ask.getAttribute('href') ?? '');
    expect(url.origin + url.pathname).toBe('https://claude.ai/new');
    // Only the empty one: the price is there already.
    expect(url.searchParams.get('q')).toBe(
      `Avec DamdiPedia, complète depuis le web la fiche « Celeste » (Jeu, id ${id}) : Durée moyenne. Cherche chaque valeur sur le web et propose-la avec la page qui la donne.`,
    );
  });

  it('offers nothing to look up for a type without public values', async () => {
    const repo = newRepo();
    const space = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
    const type = await repo.createType({ name: 'Morceau', icon: 'music', fields: [FIELDS[2]!] });
    const id = await repo.createEntry({
      typeId: type.id,
      spaceIds: [space.id],
      title: 'Wonderwall',
    });
    const { user } = renderApp(`/fiches/${id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await waitFor(() => expect(screen.getAllByRole('menuitem').length).toBeGreaterThan(0));
    expect(screen.queryByRole('menuitem', { name: 'Compléter depuis le web' })).toBeNull();
  });
});
