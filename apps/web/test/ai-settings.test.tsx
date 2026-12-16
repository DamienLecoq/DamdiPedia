import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { newRepo, renderApp } from './render';

function card(title: string) {
  return within(screen.getByRole('region', { name: title }));
}

describe('AI settings', () => {
  it('keeps what the AI should know of the user', async () => {
    const repo = newRepo();
    const { user } = renderApp('/reglages', repo);

    const notes = await screen.findByRole('textbox', { name: 'Tes notes pour l’IA' });
    expect(screen.getByText('0 / 1000 caractères')).toBeTruthy();
    const save = card('Ce que l’IA sait de toi').getByRole<HTMLButtonElement>('button', {
      name: 'Enregistrer',
    });
    expect(save.disabled).toBe(true);
    await user.type(notes, 'Guitare folk depuis deux ans.');
    await user.click(save);
    expect(await screen.findByText('Enregistré')).toBeTruthy();
    expect(await repo.getAiProfileNotes()).toBe('Guitare folk depuis deux ans.');
  });

  it('sets what the AI does alone, type by type for rewriting, and where Étoffer is offered', async () => {
    const repo = newRepo();
    const song = await repo.createType({ name: 'Morceau', icon: 'music', fields: [] });
    const { user } = renderApp('/reglages', repo);

    const create = await screen.findByRole<HTMLSelectElement>('combobox', {
      name: 'Créer une fiche',
    });
    expect(create.value).toBe('confirm');
    await user.selectOptions(create, 'auto');
    await user.selectOptions(
      screen.getByRole('combobox', {
        name: 'Relier, ajouter une preuve, cocher une chose à savoir',
      }),
      'auto',
    );
    await user.selectOptions(screen.getByRole('combobox', { name: 'Morceau' }), 'auto');
    await waitFor(async () =>
      expect((await repo.getAiSettings()).validation).toEqual({
        create_entry: 'auto',
        update_entry: 'confirm',
        link: 'auto',
        rewrite_entry: { [song.id]: 'auto' },
      }),
    );
    // System types have their own screens: they are not listed.
    expect(screen.queryByRole('combobox', { name: 'Séance' })).toBeNull();
    expect(screen.getByText(/ta séance est rangée tout de suite/)).toBeTruthy();

    const enrich = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Morceau' });
    expect(enrich.checked).toBe(true);
    await user.click(enrich);
    await waitFor(async () =>
      expect((await repo.getAiSettings()).ai).toEqual({ enrich_off: [song.id] }),
    );
    expect((await repo.getAiSettings()).validation.create_entry).toBe('auto');
  });

  it('shows the AI use of the day, per feature', async () => {
    const repo = newRepo();
    repo.logAiUse('librarian');
    repo.logAiUse('librarian');
    repo.logAiUse('space_questions');
    repo.logAiUse('space_proposal', { ok: false });
    renderApp('/reglages', repo);

    const usage = card('Consommation IA du jour');
    expect(await usage.findByText('Bibliothécaire (rangement)')).toBeTruthy();
    expect(usage.getByText(/repart à zéro chaque jour vers/)).toBeTruthy();
    const lines = usage.getAllByRole('listitem').map((item) => item.textContent);
    expect(lines).toEqual([
      'Bibliothécaire (rangement)2 appels',
      'Création d’espace2 appels, dont 1 en échec',
      'Total4 appels',
    ]);
    expect(usage.getByRole('button', { name: 'Tester l’IA' })).toBeTruthy();
  });

  it('says when the AI was not used today', async () => {
    renderApp('/reglages', newRepo());
    expect(await screen.findByText('Aucun appel à l’IA aujourd’hui.')).toBeTruthy();
  });
});
