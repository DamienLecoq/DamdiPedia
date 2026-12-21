import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { newRepo, renderApp } from './render';

const READINGS: Record<string, string> = { ア: 'o', シ: 'si', カ: 'ka' };

async function katakana(labels: string[]) {
  const repo = newRepo();
  const space = await repo.createSpace({ name: 'Japonais', color: 'red', description: null });
  const skill = await repo.createSkill({ spaceId: space.id, title: 'Katakana' });
  const items = [];
  for (const label of labels) items.push(await repo.addSkillItem(skill, label));
  return { repo, space, skill, items };
}

/** The kana shown by the exercise on screen. */
function shownKana(): string {
  return screen.getByText((_content, element) => element?.getAttribute('lang') === 'ja')
    .textContent;
}

describe('training', () => {
  it('reads katakana without the AI, corrects at once, and keeps the review', async () => {
    const { repo, space, skill, items } = await katakana(['ア', 'シ', 'règles de katakanisation']);
    const { user, router } = renderApp(`/espaces/${space.id}?competence=${skill}`, repo);

    await user.click(await screen.findByRole('button', { name: 'S’entraîner' }));
    const dialog = await screen.findByRole('dialog', { name: 'S’entraîner' });
    expect(within(dialog).getByText(/2 lectures à tirer de tes choses à savoir/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Commencer' }));

    await screen.findByRole('main', { name: 'Entraînement' });
    expect(router.state.location.pathname).toMatch(/^\/entrainements\//);
    for (let index = 0; index < 2; index += 1) {
      expect(await screen.findByText(`Exercice ${index + 1} sur 2`)).toBeTruthy();
      const kana = shownKana();
      await user.type(screen.getByLabelText('Ta réponse, en romaji'), READINGS[kana] ?? '');
      await user.click(screen.getByRole('button', { name: 'Vérifier' }));
      const status = await screen.findByRole('status');
      if (kana === 'シ') {
        expect(status.textContent).toContain('Juste ! On l’écrit aussi « shi ».');
      } else {
        expect(status.textContent).toContain('Pas tout à fait : la réponse est « a ».');
        expect(status.textContent).toContain('Ta réponse : « o »');
      }
      const next = screen.getByRole<HTMLButtonElement>('button', {
        name: index === 0 ? 'Continuer' : 'Voir le bilan',
      });
      await waitFor(() => expect(next.disabled).toBe(false));
      await user.click(next);
    }

    // The review: the score, a session in the Journal, and what to keep, checked.
    expect(await screen.findByText('1 sur 2')).toBeTruthy();
    expect(screen.getByText(/50 % de réponses justes/)).toBeTruthy();
    const evidence = await screen.findByRole<HTMLInputElement>('checkbox', {
      name: 'Preuve pour « Katakana »',
    });
    const check = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Cocher « シ »' });
    expect(evidence.checked).toBe(true);
    expect(check.checked).toBe(true);
    expect(screen.queryByRole('checkbox', { name: 'Cocher « ア »' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Garder' }));
    expect(await screen.findByText('C’est noté.')).toBeTruthy();

    const sessions = await repo.listSessions();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.content_text).toBe('Entraînement Lecture : Katakana : 1 sur 2 juste.');
    expect(await repo.listSkillEvidence(skill)).toMatchObject([
      { entry_id: sessions[0]?.id, note: 'Entraînement : 1 sur 2 juste.' },
    ]);
    expect((await repo.listSkillItems(skill)).map((item) => item.done)).toEqual([
      false,
      true,
      false,
    ]);
    expect(items[1]?.label).toBe('シ');

    await user.click(screen.getByRole('button', { name: 'Retour à l’espace' }));
    expect(router.state.location.search).toBe(`?competence=${skill}`);
  });

  it('keeps nothing when every line is unchecked, and shows the answer of a skipped one', async () => {
    const { repo, space, skill } = await katakana(['カ']);
    const { user } = renderApp(`/espaces/${space.id}?competence=${skill}`, repo);
    await user.click(await screen.findByRole('button', { name: 'S’entraîner' }));
    await user.click(await screen.findByRole('button', { name: 'Commencer' }));

    await user.click(await screen.findByRole('button', { name: 'Je ne sais pas' }));
    expect((await screen.findByRole('status')).textContent).toContain('La réponse est « ka ».');
    const next = screen.getByRole<HTMLButtonElement>('button', { name: 'Voir le bilan' });
    await waitFor(() => expect(next.disabled).toBe(false));
    await user.click(next);

    expect(await screen.findByText('0 sur 1')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /Cocher/ })).toBeNull();
    await user.click(await screen.findByRole('checkbox', { name: 'Preuve pour « Katakana »' }));
    await user.click(screen.getByRole('button', { name: 'Ne rien garder' }));
    expect(await screen.findByText('C’est noté.')).toBeTruthy();
    expect(await repo.listSkillEvidence(skill)).toEqual([]);
  });

  it('offers no training for a skill without kana to read', async () => {
    const { repo, space, skill } = await katakana(['règles de katakanisation']);
    renderApp(`/espaces/${space.id}?competence=${skill}`, repo);
    expect(await screen.findByRole('heading', { name: 'Katakana' })).toBeTruthy();
    // Once its things to know are read.
    expect(await screen.findByText('règles de katakanisation')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'S’entraîner' })).toBeNull();
  });

  it('takes a training up again where it was left, from its entry', async () => {
    const { repo, space, skill, items } = await katakana(['ア', 'カ']);
    const id = await repo.startTraining({
      spaceId: space.id,
      title: 'Lecture : Katakana',
      format: 'recognition',
      generator: 'local',
      knowledge: 'base',
      targetIds: [skill],
      items: [
        {
          kind: 'recognition',
          prompt: { text: 'ア' },
          expected: { answers: ['a'] },
          targets: [items[0]?.id ?? ''],
        },
        {
          kind: 'recognition',
          prompt: { text: 'カ' },
          expected: { answers: ['ka'] },
          targets: [items[1]?.id ?? ''],
        },
      ],
    });
    const first = (await repo.getTraining(id))?.items[0];
    await repo.answerTrainingItem(first?.id ?? '', { text: 'a' }, 'correct');

    const { user } = renderApp(`/fiches/${id}`, repo);
    await user.click(await screen.findByRole('link', { name: 'Reprendre l’entraînement' }));
    expect(await screen.findByText('Exercice 2 sur 2')).toBeTruthy();
    expect(shownKana()).toBe('カ');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('1');

    await user.click(screen.getByRole('link', { name: 'Quitter' }));
    expect(await screen.findByRole('heading', { name: 'Katakana' })).toBeTruthy();
  });
});
