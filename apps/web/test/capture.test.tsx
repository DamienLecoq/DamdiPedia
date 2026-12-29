import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { newRepo, renderApp } from './render';

async function withSpaces(...names: string[]) {
  const repo = newRepo();
  const spaces = [];
  for (const name of names) {
    spaces.push(await repo.createSpace({ name, color: 'pink', description: null }));
  }
  return { repo, spaces };
}

function zone() {
  return screen.getByLabelText<HTMLTextAreaElement>('Récit de ta séance');
}

/** Leaves "Aujourd'hui" for the journal, then comes back to a new "Aujourd'hui". */
async function leaveAndComeBack(router: { navigate: (to: string) => Promise<void> }) {
  await router.navigate('/journal');
  await screen.findByRole('heading', { level: 1, name: 'Journal' });
  await router.navigate('/');
  return screen.findByLabelText<HTMLTextAreaElement>('Récit de ta séance');
}

describe('telling a session', () => {
  it('files what was told as a session of a space, then shows it in the journal', async () => {
    const { repo, spaces } = await withSpaces('Guitare', 'Japonais');
    const { user } = renderApp('/', repo);

    expect(screen.getByRole('heading', { name: 'Qu’as-tu fait ?' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ranger avec l’IA' }).hasAttribute('disabled')).toBe(
      true,
    );
    expect(screen.getByRole('button', { name: 'Ranger moi-même' }).hasAttribute('disabled')).toBe(
      true,
    );
    await user.type(zone(), 'Séance de 45 min.{Enter}Wonderwall en entier.');
    await user.click(screen.getByRole('button', { name: 'Ranger moi-même' }));

    expect(await screen.findByRole('heading', { name: 'Où ranger ta séance ?' })).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Espace'), 'Japonais');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('journal de Japonais');
    const [session] = await repo.listSessions();
    expect(session).toMatchObject({
      content_text: 'Séance de 45 min.\nWonderwall en entier.',
      space_ids: [spaces[1]?.id],
    });
    expect(await repo.listPendingCaptures()).toEqual([]);

    await user.click(screen.getByRole('link', { name: 'journal de Japonais' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Journal' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>('Espace').value).toBe(spaces[1]?.id);
    expect(screen.getByRole('heading', { level: 2, name: 'Aujourd’hui' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Wonderwall en entier/ })).toBeTruthy();
  });

  it('undoes the filing: the session goes, and the text can be changed and filed again', async () => {
    const { repo } = await withSpaces('Guitare');
    const { user } = renderApp('/', repo);

    await user.type(zone(), 'Kana');
    await user.click(screen.getByRole('button', { name: 'Ranger moi-même' }));
    await user.click(await screen.findByRole('button', { name: 'Enregistrer' }));
    await user.click(await screen.findByRole('button', { name: 'Annuler' }));

    expect(await screen.findByRole('heading', { name: 'Où ranger ta séance ?' })).toBeTruthy();
    expect(await repo.listSessions()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Retour' }));
    expect(zone().value).toBe('Kana');
    await user.type(zone(), ' et katakana');
    await user.click(screen.getByRole('button', { name: 'Ranger moi-même' }));
    await screen.findByRole('heading', { name: 'Où ranger ta séance ?' });

    const pending = await repo.listPendingCaptures();
    expect(pending.map((capture) => capture.raw_text)).toEqual(['Kana et katakana']);
  });

  it('keeps a text not sent yet, and a text left unfiled waits in "À ranger"', async () => {
    const { repo } = await withSpaces('Japonais');
    const { user, router } = renderApp('/', repo);

    await user.type(zone(), 'Kana');
    expect((await leaveAndComeBack(router)).value).toBe('Kana');

    await user.click(screen.getByRole('button', { name: 'Ranger moi-même' }));
    await screen.findByRole('heading', { name: 'Où ranger ta séance ?' });
    // The text being filed is not counted as waiting.
    expect(screen.queryByRole('link', { name: /à ranger/ })).toBeNull();
    expect((await leaveAndComeBack(router)).value).toBe('');

    await user.click(await screen.findByRole('link', { name: '1 récit à ranger' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'À ranger' })).toBeTruthy();
    expect(screen.getByText('Kana')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Ranger' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Qu’as-tu fait ?' }));
    expect(dialog.getByLabelText<HTMLTextAreaElement>('Récit de ta séance').value).toBe('Kana');
    await user.click(dialog.getByRole('button', { name: 'Ranger moi-même' }));
    await dialog.findByRole('heading', { name: 'Où ranger ta séance ?' });
    await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));
    await user.click(await dialog.findByRole('button', { name: 'Terminé' }));

    expect(await screen.findByText('Tout est rangé.')).toBeTruthy();
    expect((await repo.listSessions()).map((session) => session.content_text)).toEqual(['Kana']);
  });

  it('discards a text from "À ranger"', async () => {
    const repo = newRepo();
    await repo.createCapture('Un brouillon');
    const { user } = renderApp('/a-ranger', repo);

    await user.click(await screen.findByRole('button', { name: 'Jeter' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Jeter ce récit ?' }));
    await user.click(dialog.getByRole('button', { name: 'Jeter' }));

    expect(await screen.findByText('Tout est rangé.')).toBeTruthy();
    expect(await repo.listPendingCaptures()).toEqual([]);
  });

  it('creates the first space on the way when there is none, keeping the text', async () => {
    const { repo } = await withSpaces();
    const { user, router } = renderApp('/', repo);

    await user.type(zone(), 'Première séance');
    await user.click(screen.getByRole('button', { name: 'Ranger moi-même' }));

    expect(await screen.findByText(/Crée le premier, ton texte t’attend/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect((await repo.listPendingCaptures()).map((capture) => capture.raw_text)).toEqual([
      'Première séance',
    ]);

    await user.click(screen.getByRole('button', { name: 'Créer un espace' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Nouvel espace' }));
    await user.type(dialog.getByLabelText('Nom'), 'Guitare');
    await user.click(dialog.getByRole('button', { name: 'Commencer vide' }));

    // Back to the text, with the new space chosen.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByLabelText<HTMLSelectElement>('Espace').selectedOptions[0]?.textContent).toBe(
      'Guitare',
    );
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('journal de Guitare');
  });

  it('opens with N from another screen, but not while typing', async () => {
    const { repo } = await withSpaces('Guitare');
    const { user } = renderApp('/journal', repo);
    await screen.findByText(/Tes séances apparaîtront ici/);

    screen.getByLabelText('Espace').focus();
    await user.keyboard('n');
    expect(screen.queryByRole('dialog')).toBeNull();

    // Clicking the page's title moves the focus out of the list.
    await user.click(screen.getByRole('heading', { level: 1, name: 'Journal' }));
    await user.keyboard('n');
    const dialog = within(await screen.findByRole('dialog', { name: 'Qu’as-tu fait ?' }));
    await user.type(dialog.getByLabelText('Récit de ta séance'), 'Accords barrés');
    await user.click(dialog.getByRole('button', { name: 'Ranger moi-même' }));
    await user.click(await dialog.findByRole('button', { name: 'Enregistrer' }));
    await dialog.findByRole('heading', { name: 'C’est rangé !' });
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByRole('link', { name: /Accords barrés/ })).toBeTruthy();
  });
});

describe('journal', () => {
  it('lists the sessions by day and space, with their duration, filtered by space', async () => {
    const { repo, spaces } = await withSpaces('Guitare', 'Japonais');
    const [guitar, japanese] = spaces.map((space) => space.id);
    const file = async (text: string, spaceId: string | undefined, date: string) =>
      repo.fileCaptureAsSession((await repo.createCapture(text)).id, {
        spaceId: spaceId ?? '',
        date,
      });
    await file('Accords', guitar, '2025-06-02');
    const kana = await file('Kana', japanese, '2025-06-03');
    await repo.updateEntry(kana, { fields: { date: '2025-06-03', duration_min: 90 } });
    const { user } = renderApp('/journal', repo);

    const days = await screen.findAllByRole('heading', { level: 2 });
    expect(days.map((day) => day.textContent)).toEqual(['Mardi 3 juin 2025', 'Lundi 2 juin 2025']);
    expect(screen.getByRole('link', { name: /Kana/ }).textContent).toContain('1 h 30');

    await user.selectOptions(screen.getByLabelText('Espace'), 'Guitare');
    expect(screen.queryByRole('link', { name: /Kana/ })).toBeNull();
    await user.click(screen.getByRole('link', { name: /Accords/ }));
    expect(await screen.findByDisplayValue('2025-06-02')).toBeTruthy();
  });

  it('shows the latest sessions of a space apart from its entries, all in the Journal (plan, line 55)', async () => {
    const { repo, spaces } = await withSpaces('Guitare');
    const spaceId = spaces[0]?.id ?? '';
    for (const [text, date] of [
      ['Gammes', '2025-06-01'],
      ['Accords', '2025-06-02'],
      ['Arpèges', '2025-06-03'],
      ['Rythme', '2025-06-04'],
    ] as const) {
      const capture = await repo.createCapture(text);
      await repo.fileCaptureAsSession(capture.id, { spaceId, date });
    }
    const { user } = renderApp(`/espaces/${spaceId}`, repo);

    // What was done here, the latest three, then what is followed here: no entry yet.
    const recent = await screen.findByRole('region', { name: 'Dernières séances' });
    const cards = within(recent)
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('/fiches/'));
    expect(cards.map((card) => card.textContent)).toEqual([
      'Mercredi 4 juin 2025Rythme',
      'Mardi 3 juin 2025Arpèges',
      'Lundi 2 juin 2025Accords',
    ]);
    expect(
      within(screen.getByRole('region', { name: 'Fiches' })).getByText(/Aucune fiche/),
    ).toBeTruthy();

    await user.click(within(recent).getByRole('link', { name: 'Les 4 dans le Journal' }));
    expect(await screen.findByRole('link', { name: /Gammes/ })).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>('Espace').value).toBe(spaceId);
  });

  it('shows no sessions on the page of a space that has none', async () => {
    const { repo, spaces } = await withSpaces('Guitare', 'Japonais');
    const capture = await repo.createCapture('Gammes');
    await repo.fileCaptureAsSession(capture.id, {
      spaceId: spaces[0]?.id ?? '',
      date: '2025-06-02',
    });
    renderApp(`/espaces/${spaces[1]?.id ?? ''}`, repo);

    expect(await screen.findByText(/Aucune fiche/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Dernières séances' })).toBeNull();
    expect(screen.queryByRole('link', { name: /dans le Journal/ })).toBeNull();
  });
});
