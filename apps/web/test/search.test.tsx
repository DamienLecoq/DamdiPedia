import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { textToDoc } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { newRepo, renderApp } from './render';

/** Two songs in "Guitare", a notion in "UE5", and a session about Wonderwall. */
async function library() {
  const repo = newRepo();
  const guitar = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
  const ue5 = await repo.createSpace({ name: 'UE5', color: 'blue', description: null });
  const song = await repo.createType({ name: 'Morceau', icon: 'music', fields: [] });
  const notion = await repo.createType({ name: 'Notion', icon: 'book-open', fields: [] });
  const text = 'Intro en mi mineur avec capo 2. Le refrain est plus fort.';
  const wonderwall = await repo.createEntry({
    typeId: song.id,
    spaceIds: [guitar.id],
    title: 'Wonderwall',
  });
  await repo.updateEntry(wonderwall, { content: textToDoc(text), content_text: text });
  const hotel = await repo.createEntry({
    typeId: song.id,
    spaceIds: [guitar.id],
    title: 'Hotel California',
  });
  await repo.updateEntry(hotel, {
    content: textToDoc('Capo 7, arpèges.'),
    content_text: 'Capo 7, arpèges.',
  });
  const events = await repo.createEntry({
    typeId: notion.id,
    spaceIds: [ue5.id],
    title: 'Événements',
  });
  await repo.fileCaptureAsSession(
    (await repo.createCapture('Travaillé le capo de Wonderwall, 30 min.')).id,
    { spaceId: guitar.id, date: '2026-12-14' },
  );
  return { repo, guitar, song, wonderwall, hotel, events };
}

function pressPaletteKey() {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'k', ctrlKey: true });
}

describe('search', () => {
  it('opens the palette with Ctrl+K: recent entries, then results, Enter opens one', async () => {
    const { repo, hotel } = await library();
    const { user, router } = renderApp('/', repo);
    await screen.findByText('Salut !');

    pressPaletteKey();
    const palette = within(await screen.findByRole('dialog', { name: 'Recherche rapide' }));
    const input = palette.getByRole('combobox', { name: 'Chercher une fiche ou une séance' });
    expect(document.activeElement).toBe(input);
    // Nothing typed: the entries changed last, sessions aside.
    const recent = within(await palette.findByRole('listbox', { name: 'Modifiées récemment' }));
    expect(recent.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'ÉvénementsNotion',
      'Hotel CaliforniaMorceau',
      'WonderwallMorceau',
    ]);

    await user.type(input, 'capo');
    const results = within(await palette.findByRole('listbox', { name: 'Résultats' }));
    await waitFor(() => expect(results.getAllByRole('option')).toHaveLength(5));
    const options = results.getAllByRole('option');
    const titles = options.map((option) => option.textContent?.slice(0, 16) ?? '');
    // Best first: here all equal, so the latest changed; all the results last.
    expect(titles.slice(0, 3).sort()).toEqual([
      'Hotel California',
      'Séance du 14 déc',
      'WonderwallIntro ',
    ]);
    expect(titles[3]).toBe('Voir tous les ré');
    expect(titles[4]).toBe('Demander à l’IA ');
    expect(options[0]?.getAttribute('aria-selected')).toBe('true');
    // The words found stand out.
    const hotelAt = titles.indexOf('Hotel California');
    expect(within(options[hotelAt] as HTMLElement).getByText('Capo').tagName).toBe('MARK');

    await user.keyboard('{ArrowUp}{ArrowDown}' + '{ArrowDown}'.repeat(hotelAt) + '{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe(`/fiches/${hotel}`));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes with Ctrl+K again, and leads to all the results', async () => {
    const { repo } = await library();
    const { user, router } = renderApp('/journal', repo);
    await screen.findByRole('heading', { name: 'Journal' });

    pressPaletteKey();
    await screen.findByRole('dialog', { name: 'Recherche rapide' });
    pressPaletteKey();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    pressPaletteKey();
    const palette = within(await screen.findByRole('dialog', { name: 'Recherche rapide' }));
    await user.type(palette.getByRole('combobox'), 'zzz');
    await palette.findByText('Rien trouvé pour l’instant.');
    await user.click(palette.getByRole('option', { name: 'Voir tous les résultats pour « zzz »' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/chercher'));
    expect(router.state.location.search).toBe('?q=zzz');
    await screen.findByText('Rien trouvé pour « zzz ».');
  });

  it('searches on its screen, with excerpts, by space and by type', async () => {
    const { repo, guitar, song, wonderwall } = await library();
    const { user, router } = renderApp('/chercher', repo);
    await screen.findByText(/Cherche dans les titres/);

    const box = screen.getByRole('searchbox', { name: 'Ce que tu cherches' });
    expect(document.activeElement).toBe(box);
    await user.type(box, 'refrain');
    const results = within(await screen.findByRole('region', { name: 'Résultats' }));
    const link = results.getByRole('link', { name: /Wonderwall/ });
    expect(link.getAttribute('href')).toBe(`/fiches/${wonderwall}`);
    expect(within(link).getByText('refrain').tagName).toBe('MARK');
    expect(within(link).getByText('Guitare')).toBeTruthy();
    expect(router.state.location.search).toBe('?q=refrain');

    await user.clear(box);
    await user.type(box, 'capo');
    await screen.findByText('3 résultats');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Type' }), song.id);
    await screen.findByText('2 résultats');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Espace' }), guitar.id);
    expect(router.state.location.search).toBe(`?q=capo&type=${song.id}&espace=${guitar.id}`);
    await screen.findByText('2 résultats');

    await user.clear(box);
    await user.type(box, 'beginplay');
    await screen.findByText(
      'Rien trouvé pour « beginplay » avec ces filtres. Essaie « Tous les espaces » et « Tous les types ».',
    );
  });

  it('adds the entries that speak of it with other words, without showing one twice', async () => {
    const { repo, guitar, song, wonderwall, hotel, events } = await library();
    const close = (entryId: string, title: string, typeId: string) => ({
      entry_id: entryId,
      type_id: typeId,
      title,
      fields: {},
      space_ids: [guitar.id],
      excerpt: 'Capo 7, arpèges.',
      similarity: 0.71,
    });
    const searchMeaning = vi.fn(() =>
      Promise.resolve([
        close(wonderwall, 'Wonderwall', song.id),
        close(hotel, 'Hotel California', song.id),
      ]),
    );
    const { user } = renderApp('/chercher', repo, { searchMeaning });
    await screen.findByText(/Cherche dans les titres/);

    await user.type(screen.getByRole('searchbox', { name: 'Ce que tu cherches' }), 'refrain');
    const meaning = within(await screen.findByRole('region', { name: 'Proches par le sens' }));
    expect(
      meaning.getByText('Ces fiches parlent de ce que tu cherches, avec d’autres mots.'),
    ).toBeTruthy();
    // Wonderwall holds the word: it is only among the results by words.
    expect(meaning.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      `/fiches/${hotel}`,
    ]);
    expect(searchMeaning).toHaveBeenLastCalledWith({ query: 'refrain' });
    expect(screen.queryByText('Je cherche aussi par le sens…')).toBeNull();

    // Nothing by words, something by meaning: no « Rien trouvé ».
    searchMeaning.mockResolvedValue([close(events, 'Événements', song.id)]);
    await user.clear(screen.getByRole('searchbox', { name: 'Ce que tu cherches' }));
    await user.type(screen.getByRole('searchbox', { name: 'Ce que tu cherches' }), 'boucle de jeu');
    expect(
      await within(await screen.findByRole('region', { name: 'Proches par le sens' })).findByRole(
        'link',
        { name: /Événements/ },
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Rien trouvé/)).toBeNull();
  });

  it('keeps the results by words alone when the search by meaning does not answer', async () => {
    const { repo } = await library();
    const searchMeaning = vi.fn(() => Promise.reject(new Error('Gemini en panne')));
    const { user } = renderApp('/chercher', repo, { searchMeaning });
    await screen.findByText(/Cherche dans les titres/);
    await user.type(screen.getByRole('searchbox', { name: 'Ce que tu cherches' }), 'refrain');
    await screen.findByRole('region', { name: 'Résultats' });
    await waitFor(() => expect(searchMeaning).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Je cherche aussi par le sens…')).toBeNull());
    expect(screen.queryByRole('region', { name: 'Proches par le sens' })).toBeNull();

    await user.clear(screen.getByRole('searchbox', { name: 'Ce que tu cherches' }));
    await user.type(screen.getByRole('searchbox', { name: 'Ce que tu cherches' }), 'zzz');
    await screen.findByText('Rien trouvé pour « zzz ».');
  });
});
