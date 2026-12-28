import type { GithubPreview } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MemoryRepo } from '../src/data/memory-repo';
import { ApiError } from '../src/lib/api';
import { newRepo, renderApp } from './render';

/** Private GitHub repos (step 10): the token in the settings, then repos read with it. */

afterEach(() => vi.unstubAllGlobals());

function githubCard() {
  return within(screen.getByRole('region', { name: 'GitHub' }));
}

/** The Worker, played by the test: GitHub accepts the token, which works until 28/12/2099. */
function acceptingWorker(repo: MemoryRepo) {
  return vi.fn((token: string) => {
    expect(token).toBe('github_pat_abc');
    const account = { login: 'damien', expires_at: '2099-12-28T10:00:00.000Z' };
    repo.keepGithubAccount(account);
    return Promise.resolve(account);
  });
}

describe('the GitHub card of the settings', () => {
  it('opens GitHub’s form filled in, keeps the pasted token, then forgets it', async () => {
    const repo = newRepo();
    const saveGithubToken = acceptingWorker(repo);
    const { user } = renderApp('/reglages', repo, { saveGithubToken });

    const card = await waitFor(githubCard);
    const form = await card.findByRole('link', { name: 'Créer le jeton sur GitHub' });
    expect(form.getAttribute('href')).toContain('personal-access-tokens/new?name=DamdiPedia');
    expect(form.getAttribute('href')).toContain('contents=read');
    expect(form.getAttribute('target')).toBe('_blank');
    const save = card.getByRole('button', { name: 'Enregistrer le jeton' });
    expect(save.hasAttribute('disabled')).toBe(true);

    const field = card.getByLabelText('Jeton GitHub');
    expect(field.getAttribute('type')).toBe('password');
    await user.type(field, 'github_pat_abc');
    await user.click(save);

    expect(
      await card.findByText(
        'Relié à GitHub : damien. Tes repos privés se lisent comme les autres.',
      ),
    ).toBeTruthy();
    expect(card.getByText('Le jeton marche jusqu’au 28 déc. 2099.')).toBeTruthy();
    expect(card.queryByLabelText('Jeton GitHub')).toBeNull();
    expect(saveGithubToken).toHaveBeenCalledTimes(1);

    await user.click(card.getByRole('button', { name: 'Retirer' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Retirer le jeton GitHub ?' }));
    await user.click(dialog.getByRole('button', { name: 'Retirer' }));

    expect(await card.findByText(/Jeton retiré de DamdiPedia/)).toBeTruthy();
    expect(card.getByRole('link', { name: 'tes jetons sur GitHub' }).getAttribute('href')).toBe(
      'https://github.com/settings/personal-access-tokens',
    );
    expect(await repo.getGithubAccount()).toBeNull();
    expect(card.getByLabelText('Jeton GitHub')).toBeTruthy();
  });

  it('says why GitHub refused the token, and keeps nothing', async () => {
    const repo = newRepo();
    const saveGithubToken = vi.fn(() =>
      Promise.reject(
        new ApiError(
          'github_token_rejected',
          'GitHub ne reconnaît pas ce jeton : copie-le en entier, ou crée-en un autre.',
        ),
      ),
    );
    const { user } = renderApp('/reglages', repo, { saveGithubToken });

    const card = await waitFor(githubCard);
    await user.type(await card.findByLabelText('Jeton GitHub'), 'github_pat_faux');
    await user.click(card.getByRole('button', { name: 'Enregistrer le jeton' }));

    expect(
      (await card.findByRole('alert')).textContent?.includes('GitHub ne reconnaît pas ce jeton'),
    ).toBe(true);
    expect(await repo.getGithubAccount()).toBeNull();
  });

  it('asks for another token once this one has expired', async () => {
    const repo = newRepo();
    repo.keepGithubAccount({ login: 'damien', expires_at: '2026-01-15T10:00:00.000Z' });
    const saveGithubToken = acceptingWorker(repo);
    const { user } = renderApp('/reglages', repo, { saveGithubToken });

    const card = await waitFor(githubCard);
    expect(
      (await card.findByRole('alert')).textContent?.startsWith('Ce jeton a expiré le 15 janv.'),
    ).toBe(true);
    await user.type(card.getByLabelText('Jeton GitHub'), 'github_pat_abc');
    await user.click(card.getByRole('button', { name: 'Enregistrer le jeton' }));
    expect(await card.findByText('Le jeton marche jusqu’au 28 déc. 2099.')).toBeTruthy();
    expect(card.queryByRole('alert')).toBeNull();
  });
});

const PRIVATE_REPO: GithubPreview = {
  status: 'ok',
  full_name: 'damien/jeu-ue5',
  description: 'Mon FPS sous Unreal Engine 5.',
  stars: 0,
  languages: ['C++'],
  topics: [],
  pushed_at: '2026-12-20T10:00:00Z',
  archived: false,
  private: true,
  readme: '# Jeu',
  tree: ['README.md', 'Source/', 'Source/main.cpp'],
  tree_truncated: false,
};

/** A project of the space UE5 whose « Repo » field holds a private repo. */
async function project(repo: MemoryRepo) {
  const space = await repo.createSpace({ name: 'UE5', color: 'blue', description: null });
  const type = await repo.createType({
    name: 'Projet',
    icon: 'code',
    fields: [{ key: 'repo', label: 'Repo', kind: 'github_repo' }],
  });
  const id = await repo.createEntry({ typeId: type.id, spaceIds: [space.id], title: 'Jeu' });
  await repo.updateEntry(id, { fields: { repo: 'https://github.com/damien/jeu-ue5' } });
  return id;
}

describe('a private repo under a field', () => {
  it('is read by the Worker with the token, and says it is private', async () => {
    const repo = newRepo();
    const id = await project(repo);
    repo.keepGithubAccount({ login: 'damien', expires_at: null });
    const fetch = vi.fn(() => Promise.reject(new Error('the browser does not ask GitHub')));
    vi.stubGlobal('fetch', fetch);
    const githubRepo = vi.fn(() => Promise.resolve(PRIVATE_REPO));

    renderApp(`/fiches/${id}`, repo, { githubRepo });

    expect(await screen.findByText('damien/jeu-ue5')).toBeTruthy();
    expect(screen.getByText('privé')).toBeTruthy();
    expect(screen.getByText('Pour l’IA : le README et la liste de 2 fichiers')).toBeTruthy();
    expect(githubRepo).toHaveBeenCalledWith('damien/jeu-ue5');
    expect(fetch).not.toHaveBeenCalled();
    expect(await repo.listLinkPreviews('github_repo', ['damien/jeu-ue5'])).toMatchObject([
      { data: { private: true, readme: '# Jeu' } },
    ]);
  });

  it('reads again a repo not found before the token was given', async () => {
    const repo = newRepo();
    const id = await project(repo);
    await repo.saveLinkPreview({
      kind: 'github_repo',
      ref: 'damien/jeu-ue5',
      data: { status: 'not_found' },
    });
    repo.passTime(60_000);
    repo.keepGithubAccount({ login: 'damien', expires_at: null });
    const githubRepo = vi.fn(() => Promise.resolve(PRIVATE_REPO));

    renderApp(`/fiches/${id}`, repo, { githubRepo });

    expect(await screen.findByText('Mon FPS sous Unreal Engine 5.')).toBeTruthy();
    expect(githubRepo).toHaveBeenCalledTimes(1);
  });

  it('keeps what was read when GitHub no longer accepts the token', async () => {
    const repo = newRepo();
    const id = await project(repo);
    await repo.saveLinkPreview({ kind: 'github_repo', ref: 'damien/jeu-ue5', data: PRIVATE_REPO });
    repo.keepGithubAccount({ login: 'damien', expires_at: null });
    const githubRepo = vi.fn(() =>
      Promise.reject(new ApiError('github_token_rejected', 'GitHub n’accepte plus le jeton.')),
    );
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);

    const { user } = renderApp(`/fiches/${id}`, repo, { githubRepo });
    await user.click(await screen.findByRole('button', { name: 'Relire les détails' }));

    expect(await screen.findByText(/GitHub n’accepte plus ton jeton/)).toBeTruthy();
    expect(screen.getByText('Mon FPS sous Unreal Engine 5.')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    expect(await repo.listLinkPreviews('github_repo', ['damien/jeu-ue5'])).toMatchObject([
      { data: { status: 'ok', private: true } },
    ]);
  });

  it('without a token, says how to read private repos', async () => {
    const repo = newRepo();
    const id = await project(repo);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))),
    );

    renderApp(`/fiches/${id}`, repo);

    expect(
      await screen.findByText(/donne un jeton GitHub à DamdiPedia dans Réglages/),
    ).toBeTruthy();
  });
});
