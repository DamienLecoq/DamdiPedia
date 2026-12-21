import { textToDoc } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { download } from '../src/export/download';
import { newRepo, renderApp } from './render';

vi.mock('../src/export/download', () => ({ download: vi.fn() }));

const NOTEBOOK = 'https://notebooklm.google.com/notebook/abc-123';

/** The last file handed to the browser: its name and its text. */
async function downloaded() {
  const call = vi.mocked(download).mock.calls.at(-1);
  if (!call) throw new Error('nothing downloaded');
  return { name: call[1], text: await call[0].text() };
}

async function japanese() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'red', description: null });
  const lesson = await repo.createType({
    name: 'Leçon',
    icon: 'book-open',
    fields: [{ key: 'note', label: 'Note', kind: 'rating20' }],
  });
  const kana = await repo.createEntry({
    typeId: lesson.id,
    spaceIds: [space.id],
    title: 'Les kana',
  });
  await repo.updateEntry(kana, {
    fields: { note: 15 },
    content: textToDoc('Hiragana et katakana.'),
    content_text: 'Hiragana et katakana.',
  });
  const transcript = await repo.startTranscript({
    entryId: kana,
    name: 'cours-1.mp4',
    kind: 'mp4',
    durationS: 120,
  });
  await repo.saveTranscriptPart(transcript.id, {
    fromS: 0,
    segments: [{ start_s: 65, end_s: 70, text: 'Les voyelles : a i u e o.' }],
    doneS: 120,
    last: true,
    language: 'fr',
  });
  const kanji = await repo.createEntry({
    typeId: lesson.id,
    spaceIds: [space.id],
    title: 'Les kanji',
  });
  const reading = await repo.createSkill({ spaceId: space.id, title: 'Lire les kana' });
  await repo.addSkillItem(reading, 'Les voyelles');
  return { repo, space, kana, kanji };
}

beforeEach(() => {
  vi.mocked(download).mockClear();
});

describe('the bridge to Gemini Notebook', () => {
  it('links a space to its notebook from its settings, and opens it from the space', async () => {
    const { repo, space } = await japanese();
    const { user, router } = renderApp(`/espaces/${space.id}/reglages`, repo);

    const field = await screen.findByLabelText(/Lien Gemini Notebook/);
    await user.type(field, 'http://notebooklm.google.com/x');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(
      await screen.findByText('Colle une adresse qui commence par https://, sans espace.'),
    ).toBeTruthy();
    expect((await repo.listSpaces())[0]?.notebook_url).toBeNull();

    await user.clear(field);
    await user.type(field, NOTEBOOK);
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(async () => expect((await repo.listSpaces())[0]?.notebook_url).toBe(NOTEBOOK));

    await router.navigate(`/espaces/${space.id}`);
    const link = await screen.findByRole('link', { name: 'Gemini Notebook' });
    expect(link.getAttribute('href')).toBe(NOTEBOOK);
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('exports the entries checked of a space as one Markdown file', async () => {
    const { repo, space } = await japanese();
    await repo.updateSpace(space.id, { notebook_url: NOTEBOOK });
    const { user } = renderApp(`/espaces/${space.id}`, repo);

    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Exporter pour Gemini Notebook' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Exporter pour Gemini Notebook' });
    // Everything is checked at first, grouped by type.
    expect(within(dialog).getByRole('group', { name: /Leçon/ })).toBeTruthy();
    expect(within(dialog).getByRole('group', { name: /Compétences/ })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Télécharger les 3 fiches' })).toBeTruthy();

    await user.click(within(dialog).getByRole('checkbox', { name: 'Les kanji' }));
    await user.click(within(dialog).getByRole('button', { name: 'Télécharger les 2 fiches' }));

    expect(await within(dialog).findByText('Fichier téléchargé')).toBeTruthy();
    const file = await downloaded();
    expect(file.name).toBe('Japonais (DamdiPedia).md');
    expect(file.text).toContain('# Japonais');
    expect(file.text).toContain(': 2 fiches.');
    expect(file.text).toContain(
      '## Les kana\n\n- Type : Leçon\n- Note : 15/20\n\nHiragana et katakana.',
    );
    expect(file.text).toContain(
      '### Transcription de « cours-1.mp4 »\n\n- 1:05 — Les voyelles : a i u e o.',
    );
    expect(file.text).toContain('## Lire les kana');
    expect(file.text).toContain('### Choses à savoir\n\n- Les voyelles (à apprendre)');
    expect(file.text).not.toContain('Les kanji');

    const open = within(dialog).getByRole('link', { name: 'Ouvrir le carnet' });
    expect(open.getAttribute('href')).toBe(NOTEBOOK);

    // Another export starts from the list again, as it was left.
    await user.click(within(dialog).getByRole('button', { name: 'Exporter d’autres fiches' }));
    await user.click(within(dialog).getByRole('button', { name: 'Tout cocher' }));
    expect(within(dialog).getByRole('button', { name: 'Télécharger les 3 fiches' })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Tout décocher' }));
    expect(
      within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Télécharger' }).disabled,
    ).toBe(true);
  });

  it('exports an entry alone from its menu, as it is typed', async () => {
    const { repo, kanji } = await japanese();
    const { user } = renderApp(`/fiches/${kanji}`, repo);

    const title = await screen.findByRole('textbox', { name: 'Titre' });
    await user.type(title, ' N5');
    await user.click(screen.getByRole('button', { name: 'Plus' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Exporter pour Gemini Notebook' }),
    );

    expect(
      await screen.findByText('« Les kanji N5 (DamdiPedia).md » est dans tes téléchargements.'),
    ).toBeTruthy();
    const file = await downloaded();
    expect(file.name).toBe('Les kanji N5 (DamdiPedia).md');
    expect(file.text).toContain(': une fiche.');
    expect(file.text).toContain('## Les kanji N5\n\n- Type : Leçon\n');
    await user.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByText(/est dans tes téléchargements/)).toBeNull();
  });
});
