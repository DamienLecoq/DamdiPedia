import type { CoachPathResponse } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SkillItem } from '../src/data/repo';
import { ApiError } from '../src/lib/api';
import { appendBlocks, orderAfterPath } from '../src/skills/coach-path';
import { newRepo, renderApp } from './render';

function item(id: string, done: boolean): SkillItem {
  return {
    id,
    skill_id: 'k',
    label: id,
    position: 0,
    done,
    done_at: null,
    evidence_entry_id: null,
    resource: null,
    created_at: '2026-12-01T10:00:00Z',
  };
}

describe('the order of the things to know once a path is kept', () => {
  it('keeps those checked first, then the path, then the others', () => {
    const items = [item('a', false), item('b', true), item('c', false), item('d', false)];
    expect(orderAfterPath(items, ['d', 'b', 'a', 'd', 'gone'])).toEqual(['b', 'd', 'a', 'c']);
  });
});

async function guitar() {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Guitare', color: 'teal', description: null });
  const skill = await repo.createSkill({ spaceId: space.id, title: 'Changements d’accords' });
  const cg = await repo.addSkillItem(skill, 'C → G');
  await repo.updateSkillItem(cg.id, { done: true });
  const em7 = await repo.addSkillItem(skill, 'Em7 → G');
  const dsus = await repo.addSkillItem(skill, 'Dsus4 → A7sus4');
  return { repo, space, skill, em7, dsus };
}

function pathFor(em7: string): CoachPathResponse {
  return {
    intro: 'Tu sais passer de C à G ; reste Em7 → G, qui te bloque.',
    steps: [
      { item_id: null, label: 'Placer Em7 sans regarder', advice: '5 minutes.', general: true },
      { item_id: em7, label: 'Em7 → G', advice: 'À 70 bpm, puis 80.', general: false },
      { item_id: null, label: 'G → D', advice: 'Même méthode.', general: true },
    ],
  };
}

beforeEach(() => localStorage.clear());

describe('« Proposer un parcours » in the panel of a skill (role Coach)', () => {
  it('shows the path, labelled, and keeps the new things to know chosen, in its order', async () => {
    const { repo, space, skill, em7, dsus } = await guitar();
    const coachPath = vi.fn(() => Promise.resolve(pathFor(em7.id)));
    const { user } = renderApp(`/espaces/${space.id}?competence=${skill}`, repo, { coachPath });

    const panel = await screen.findByRole('complementary', { name: 'Changements d’accords' });
    await user.click(within(panel).getByRole('button', { name: 'Proposer un parcours' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Parcours pour « Changements d’accords »',
    });
    expect(await within(dialog).findByText('Em7 → G')).toBeTruthy();
    expect(coachPath).toHaveBeenCalledWith(skill);
    expect(within(dialog).getByText(/qui te bloque/)).toBeTruthy();
    expect(
      within(within(dialog).getByRole('list')).getAllByText('🧠 Connaissance générale'),
    ).toHaveLength(2);
    expect(within(dialog).getByText('Dans tes choses à savoir')).toBeTruthy();

    // G → D is left out.
    await user.click(within(dialog).getByLabelText('Ajouter « G → D » à tes choses à savoir'));
    await user.click(within(dialog).getByRole('button', { name: 'Garder ce parcours' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const items = await repo.listSkillItems(skill);
    expect(items.map((one) => one.label)).toEqual([
      'C → G',
      'Placer Em7 sans regarder',
      'Em7 → G',
      'Dsus4 → A7sus4',
    ]);
    expect(items.find((one) => one.id === dsus.id)?.done).toBe(false);

    // Opened again, the path shows without asking the AI; the step kept is now a thing to know.
    await user.click(within(panel).getByRole('button', { name: 'Proposer un parcours' }));
    const again = await screen.findByRole('dialog');
    expect(await within(again).findByText('Placer Em7 sans regarder')).toBeTruthy();
    expect(coachPath).toHaveBeenCalledTimes(1);
    expect(within(again).getAllByText('Dans tes choses à savoir')).toHaveLength(2);
    expect(within(again).getByLabelText('Ajouter « G → D » à tes choses à savoir')).toBeTruthy();

    await user.click(within(again).getByRole('button', { name: 'Proposer un autre parcours' }));
    await waitFor(() => expect(coachPath).toHaveBeenCalledTimes(2));
  });

  it('says why the AI could not answer, and nothing changes', async () => {
    const { repo, space, skill } = await guitar();
    const coachPath = vi.fn(() =>
      Promise.reject(new ApiError('ai_quota', 'Quota IA du jour atteint (retour vers 9 h).')),
    );
    const { user } = renderApp(`/espaces/${space.id}?competence=${skill}`, repo, { coachPath });

    const panel = await screen.findByRole('complementary', { name: 'Changements d’accords' });
    await user.click(within(panel).getByRole('button', { name: 'Proposer un parcours' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    expect(within(dialog).getByText(/Quota IA du jour/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Réessayer' })).toBeTruthy();
    expect(await repo.listSkillItems(skill)).toHaveLength(3);
  });
});

describe('copying a path into the notes of its skill', () => {
  it('adds it at the end of the notes, an empty paragraph giving way', () => {
    const empty = { type: 'doc', content: [{ type: 'paragraph' }] };
    const block = { type: 'paragraph', content: [{ type: 'text', text: 'x' }] };
    expect(appendBlocks(empty, [block])).toEqual({ type: 'doc', content: [block] });
    expect(appendBlocks(null, [block])).toEqual({ type: 'doc', content: [block] });
    const notes = { type: 'doc', content: [block] };
    expect(appendBlocks(notes, [block]).content).toHaveLength(2);
  });

  it('keeps the advice and the labels in the notes, from the dialog', async () => {
    const { repo, space, skill, em7 } = await guitar();
    const coachPath = vi.fn(() => Promise.resolve(pathFor(em7.id)));
    const { user } = renderApp(`/espaces/${space.id}?competence=${skill}`, repo, { coachPath });

    const panel = await screen.findByRole('complementary', { name: 'Changements d’accords' });
    await user.click(within(panel).getByRole('button', { name: 'Proposer un parcours' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(
      await within(dialog).findByRole('button', { name: 'Copier dans les notes de la compétence' }),
    );
    expect(await within(dialog).findByRole('status')).toBeTruthy();
    expect(within(dialog).getByRole('link', { name: 'Ouvrir la fiche' }).getAttribute('href')).toBe(
      `/fiches/${skill}`,
    );
    const text = (await repo.getEntry(skill))?.content_text ?? '';
    expect(text).toContain('Parcours du Coach');
    expect(text).toContain('qui te bloque');
    expect(text).toContain('Em7 → G — À 70 bpm, puis 80.');
    expect(text).toContain('G → D — Même méthode. (🧠 Connaissance générale)');
    // Nothing else changed.
    expect(await repo.listSkillItems(skill)).toHaveLength(3);
  });
});
