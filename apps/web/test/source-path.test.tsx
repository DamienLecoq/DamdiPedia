import type { SourcePath, SourcePathRequest } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/lib/api';
import { common } from '../src/texts/common';
import { newRepo, renderApp } from './render';

/** Japanese, a playlist of two lessons imported, and Kana, a skill already there. */
async function japanese() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'pink', description: null });
  const imported = await repo.importPlaylist(space.id, {
    id: 'PLabcdefghij',
    title: 'Cours de japonais',
    channel: 'Sensei',
    truncated: false,
    videos: [
      { video_id: 'aaaaaaaaaa1', title: 'Les hiragana', position: 1 },
      { video_id: 'aaaaaaaaaa2', title: 'Les katakana', position: 2 },
    ],
  });
  const lessons = await repo.listSpaceEntries(space.id);
  const lessonId = (title: string) => lessons.find((lesson) => lesson.title === title)?.id ?? '';
  const kana = await repo.createSkill({ spaceId: space.id, title: 'Kana' });
  return { repo, space, sourceId: imported.source_id, lessonId, kana };
}

function proposal(lessonId: (title: string) => string, kana: string): SourcePath {
  const lesson = (title: string, label: string) => ({
    entry_id: lessonId(title),
    file_id: null,
    page: null,
    transcript_id: null,
    start_s: null,
    label,
  });
  return {
    intro: 'Un parcours pour lire les kana.',
    truncated: false,
    skills: [
      {
        id: 'k1',
        existing_id: null,
        title: 'Hiragana',
        part_of: 's1',
        after: [],
        items: [
          {
            label: 'Lire あ, い, う',
            existing_item_id: null,
            resources: [lesson('Les hiragana', 'Leçon 1 : Les hiragana')],
            general: false,
          },
          { label: 'Écrire son prénom', existing_item_id: null, resources: [], general: true },
        ],
      },
      {
        id: 'k2',
        existing_id: null,
        title: 'Katakana',
        part_of: 's1',
        after: ['k1'],
        items: [
          {
            label: 'Lire ア',
            existing_item_id: null,
            resources: [lesson('Les katakana', 'Leçon 2 : Les katakana')],
            general: false,
          },
        ],
      },
      { id: 's1', existing_id: kana, title: 'Kana', part_of: null, after: [], items: [] },
    ],
  };
}

describe('« Construire un parcours » from a source', () => {
  it('builds a path from a playlist, reviewed, then opens its first skill', async () => {
    const { repo, space, sourceId, lessonId, kana } = await japanese();
    const sourcePath = vi.fn((request: SourcePathRequest) => {
      void request;
      return Promise.resolve(proposal(lessonId, kana));
    });
    const { user, router } = renderApp(`/fiches/${sourceId}`, repo, { sourcePath });

    // On a Source, the path is offered in sight.
    await user.click(await screen.findByRole('button', { name: 'Construire un parcours' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('Les compétences seront créées dans l’espace « Japonais ».'),
    ).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Construire le parcours' }));
    expect(sourcePath).toHaveBeenCalledWith({ source_id: sourceId, space_id: space.id });

    expect(await within(dialog).findByText('Un parcours pour lire les kana.')).toBeTruthy();
    expect(within(dialog).getByText('Créer « Hiragana »')).toBeTruthy();
    expect(within(dialog).getByText('Compléter « Kana » (déjà là)')).toBeTruthy();
    // The chapter first, its skills under it.
    expect(within(dialog).getByText('Chapitre de 2 compétences')).toBeTruthy();
    const lines = within(dialog)
      .getAllByRole('listitem')
      .filter((li) => li.className.includes('border-2'));
    expect(lines.map((li) => li.querySelector('label')?.textContent)).toEqual([
      'Compléter « Kana » (déjà là)',
      'Créer « Hiragana »',
      'Créer « Katakana »',
    ]);
    expect(
      within(dialog).getByText('Dans « Kana » · Après « Hiragana » · 1 chose à savoir'),
    ).toBeTruthy();

    // Hiragana renamed, its general thing to know left out; Katakana left out.
    const hiragana = within(dialog).getAllByRole('button', { name: common.details })[0];
    await user.click(hiragana as HTMLElement);
    const name = within(dialog).getByLabelText('Nom de la compétence');
    await user.clear(name);
    await user.type(name, 'Les hiragana');
    expect(within(dialog).getByText('Leçon 1 : Les hiragana')).toBeTruthy();
    expect(within(dialog).getByText('hors source')).toBeTruthy();
    await user.click(within(dialog).getByLabelText('Garder « Écrire son prénom »'));
    await user.click(within(dialog).getByLabelText('Créer « Katakana »'));
    await user.click(
      within(dialog).getByRole('button', { name: 'Créer le parcours (2 compétences)' }),
    );

    await waitFor(() => expect(router.state.location.pathname).toBe(`/espaces/${space.id}`));
    const skills = await repo.listSkills();
    expect(skills.map((skill) => skill.title).sort()).toEqual(['Kana', 'Les hiragana']);
    const created = skills.find((skill) => skill.title === 'Les hiragana');
    expect(router.state.location.search).toBe(`?competence=${created?.id}`);
    expect(await repo.listSkillLinks()).toMatchObject([
      { from_id: created?.id, to_id: kana, kind: 'part_of' },
    ]);

    // The panel shows the thing to know with its lesson.
    const panel = await screen.findByRole('complementary', { name: 'Les hiragana' });
    // Its next step names it too: the thing to know is found by its box.
    expect(await within(panel).findByLabelText('Lire あ, い, う')).toBeTruthy();
    expect(within(panel).getByRole('link', { name: 'Les hiragana' }).getAttribute('href')).toBe(
      `/fiches/${lessonId('Les hiragana')}`,
    );
    expect(within(panel).queryByText('Écrire son prénom')).toBeNull();
  });

  it('extends a path: resources added to a thing to know already there', async () => {
    const { repo, space, sourceId, lessonId, kana } = await japanese();
    const known = await repo.addSkillItem(kana, 'Lire les kana');
    const sourcePath = vi.fn(() =>
      Promise.resolve({
        intro: 'Des leçons de plus.',
        truncated: false,
        skills: [
          {
            id: 's1',
            existing_id: kana,
            title: 'Kana',
            part_of: null,
            after: [],
            items: [
              {
                label: 'Lire les kana',
                existing_item_id: known.id,
                resources: [
                  {
                    entry_id: lessonId('Les katakana'),
                    file_id: null,
                    page: null,
                    transcript_id: null,
                    start_s: null,
                    label: 'Leçon 2 : Les katakana',
                  },
                ],
                general: false,
              },
            ],
          },
        ],
      } satisfies SourcePath),
    );
    const { user, router } = renderApp(`/fiches/${sourceId}`, repo, { sourcePath });
    await user.click(await screen.findByRole('button', { name: 'Construire un parcours' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Construire le parcours' }));
    expect(
      await within(dialog).findByText('des ressources pour 1 chose à savoir déjà là'),
    ).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: common.details }));
    expect(within(dialog).getByText('Ajouter à « Lire les kana » (déjà là)')).toBeTruthy();
    expect(
      within(dialog).getByLabelText('Ajouter ces ressources à « Lire les kana »'),
    ).toBeTruthy();
    await user.click(
      within(dialog).getByRole('button', { name: 'Créer le parcours (1 compétence)' }),
    );
    await waitFor(() => expect(router.state.location.search).toBe(`?competence=${kana}`));
    expect(await repo.listSkillItems(kana)).toMatchObject([
      { label: 'Lire les kana', resources: [{ entry_id: lessonId('Les katakana') }] },
    ]);
    // The panel shows the lesson under the thing to know.
    const panel = await screen.findByRole('complementary', { name: 'Kana' });
    expect(await within(panel).findByRole('link', { name: 'Les katakana' })).toBeTruthy();
    void space;
  });

  it('says why no path could be built', async () => {
    const { repo, sourceId } = await japanese();
    const sourcePath = vi.fn(() =>
      Promise.reject(new ApiError('quota', 'Le quota du jour est atteint. Rien n’a été créé.')),
    );
    const { user } = renderApp(`/fiches/${sourceId}`, repo, { sourcePath });
    await user.click(await screen.findByRole('button', { name: 'Construire un parcours' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Construire le parcours' }));
    expect(await within(dialog).findByText(/Le quota du jour est atteint/)).toBeTruthy();
    expect(await repo.listSkills()).toHaveLength(1);
  });

  it('is not offered on an entry with nothing to read', async () => {
    const { repo, space } = await japanese();
    const notes = await repo.createType({ name: 'Note', icon: 'file-text', fields: [] });
    const entry = await repo.createEntry({
      typeId: notes.id,
      spaceIds: [space.id],
      title: 'Notes',
    });
    const { user } = renderApp(`/fiches/${entry}`, repo);
    await user.click(await screen.findByRole('button', { name: common.more }));
    expect(await screen.findByRole('menuitem', { name: 'Relier à une fiche' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Construire un parcours' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Construire un parcours' })).toBeNull();
  });
});
