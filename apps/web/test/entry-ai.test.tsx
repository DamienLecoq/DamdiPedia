import { textToDoc, type FieldDef, type ProposalInput } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MemoryRepo } from '../src/data/memory-repo';
import { ApiError, type ApiClient } from '../src/lib/api';
import { newRepo, renderApp } from './render';

const CAPO: FieldDef = { key: 'capo', label: 'Capo', kind: 'number', min: 0, max: 12 };
const SAVE = { timeout: 3000 };
const NOTES = 'jouer avec capo 2 sinon ca sonne faux';
const CLEAN = 'Jouer avec un capodastre en case 2, sinon ça sonne faux.';

/** Wonderwall with notes to complete it from, and Hotel California to link it to. */
async function songs() {
  const repo = newRepo();
  const guitar = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
  const song = await repo.createType({ name: 'Morceau', icon: 'music', fields: [CAPO] });
  const wonderwall = await repo.createEntry({
    typeId: song.id,
    spaceIds: [guitar.id],
    title: 'Wonderwall',
  });
  await repo.updateEntry(wonderwall, { content: textToDoc(NOTES), content_text: NOTES });
  const hotel = await repo.createEntry({
    typeId: song.id,
    spaceIds: [guitar.id],
    title: 'Hotel California',
  });
  return { repo, guitar, song, wonderwall, hotel };
}

type Songs = Awaited<ReturnType<typeof songs>>;

const preview = { title: 'Wonderwall', type_name: 'Morceau', before: {}, note: null };

function enrichment({ wonderwall, hotel }: Songs): ProposalInput[] {
  return [
    {
      id: crypto.randomUUID(),
      op: 'update_entry',
      target_entry_id: wonderwall,
      payload: { fields: { capo: 2 }, only_empty: true },
      preview: { ...preview, fields: [CAPO] },
      reason: 'Tu l’as noté sur la fiche.',
      quote: 'capo 2',
    },
    {
      id: crypto.randomUUID(),
      op: 'link',
      target_entry_id: hotel,
      payload: { from: { entry_id: wonderwall }, to: { entry_id: hotel }, kind: 'related_to' },
      preview: { ...preview, title: 'Hotel California', fields: [] },
      reason: 'Deux morceaux au capo.',
      quote: null,
    },
  ];
}

/** The `api` Worker's Étoffer and rewrite, played by the test through the in-memory repo. */
function fakeEntryAi(
  repo: MemoryRepo,
  plan: { enrich?: () => ProposalInput[]; rewrite?: boolean },
): Pick<ApiClient, 'enrichEntry' | 'rewriteEntry'> {
  return {
    enrichEntry: (entryId) =>
      repo.storeEntryProposals({ entryId, kind: 'enrich', proposals: plan.enrich?.() ?? [] }),
    async rewriteEntry(entryId) {
      const entry = await repo.getEntry(entryId);
      const proposals: ProposalInput[] = plan.rewrite
        ? [
            {
              id: crypto.randomUUID(),
              op: 'rewrite_entry',
              target_entry_id: entryId,
              payload: {
                content: textToDoc(CLEAN),
                content_text: CLEAN,
                before_text: entry?.content_text ?? '',
              },
              preview: { ...preview, fields: [] },
              reason: '',
              quote: null,
            },
          ]
        : [];
      const stored = await repo.storeEntryProposals({ entryId, kind: 'rewrite', proposals });
      return plan.rewrite ? stored : { ...stored, already_clean: true };
    },
  };
}

function line(name: string) {
  const box = screen.getByRole<HTMLInputElement>('checkbox', { name });
  const item = box.closest('li');
  if (!item) throw new Error(`no line ${name}`);
  return { box, item: within(item) };
}

function aiPanel(title: string) {
  return within(screen.getByRole('region', { name: title }));
}

async function openMenu(user: ReturnType<typeof renderApp>['user'], item: string) {
  await user.click(await screen.findByRole('button', { name: 'Plus' }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

describe('the AI on an entry', () => {
  it('enriches an entry once reviewed, shows its links, and undoes it', async () => {
    const account = await songs();
    const { repo, wonderwall, hotel } = account;
    const { user } = renderApp(
      `/fiches/${wonderwall}`,
      repo,
      fakeEntryAi(repo, { enrich: () => enrichment(account) }),
    );

    await openMenu(user, 'Étoffer');
    expect(await screen.findByRole('heading', { name: '✨ Étoffer la fiche' })).toBeTruthy();
    const capo = line('Capo : 2');
    expect(capo.box.checked).toBe(true);
    expect(line('Relier à « Hotel California »').box.checked).toBe(true);
    // Nothing changes before it is reviewed.
    expect((await repo.getEntry(wonderwall))?.fields).toEqual({});

    await user.click(screen.getByRole('button', { name: 'Tout valider' }));
    expect(await screen.findByText('Fiche étoffée : 1 champ rempli, 1 lien ajouté.')).toBeTruthy();
    expect((await repo.getEntry(wonderwall))?.fields).toEqual({ capo: 2 });
    await waitFor(() =>
      expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Capo' }).value).toBe('2'),
    );
    expect(await screen.findByText('Liens (1)')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Hotel California/ })).toBeTruthy();

    await user.click(aiPanel('✨ Étoffer la fiche').getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByRole('button', { name: 'Tout valider' })).toBeTruthy();
    expect((await repo.getEntry(wonderwall))?.fields).toEqual({});
    await waitFor(() =>
      expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Capo' }).value).toBe(''),
    );
    expect(await repo.listEntryLinks(hotel)).toEqual([]);

    // Everything unchecked: nothing is applied, and the panel goes.
    await user.click(line('Capo : 2').box);
    await user.click(line('Relier à « Hotel California »').box);
    await user.click(screen.getByRole('button', { name: 'Tout ignorer' }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: '✨ Étoffer la fiche' })).toBeNull(),
    );
    expect(await repo.listEntryProposals(wonderwall)).toEqual([]);
  });

  it('applies at once what the settings allow, and opens again on what still waits', async () => {
    const account = await songs();
    const { repo, wonderwall } = account;
    const policy = (await repo.getAiSettings()).validation;
    await repo.saveAiSettings({ validation: { ...policy, update_entry: 'auto' } });
    // Asked before: the link still waits.
    await repo.storeEntryProposals({
      entryId: wonderwall,
      kind: 'enrich',
      proposals: enrichment(account),
    });
    expect((await repo.getEntry(wonderwall))?.fields).toEqual({ capo: 2 });

    renderApp(`/fiches/${wonderwall}`, repo);
    expect(
      await screen.findByRole('checkbox', { name: 'Relier à « Hotel California »' }),
    ).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Capo : 2' })).toBeNull();
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Capo' }).value).toBe('2');
  });

  it('says when there is nothing to add, and when the AI fails', async () => {
    const { repo, wonderwall } = await songs();
    let fail = false;
    const { user } = renderApp(`/fiches/${wonderwall}`, repo, {
      enrichEntry: (entryId) =>
        fail
          ? Promise.reject(
              new ApiError('ai_quota', 'Quota IA du jour atteint. Ta fiche n’a pas changé.'),
            )
          : repo.storeEntryProposals({ entryId, kind: 'enrich', proposals: [] }),
    });

    await openMenu(user, 'Étoffer');
    expect(await screen.findByText(/Rien à ajouter/)).toBeTruthy();

    fail = true;
    await openMenu(user, 'Étoffer');
    expect(
      await screen.findByText('Quota IA du jour atteint. Ta fiche n’a pas changé.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByText(/Quota IA du jour/)).toBeNull();
  });

  it('offers Étoffer for a while after a change', async () => {
    const { repo, wonderwall } = await songs();
    const { user } = renderApp(`/fiches/${wonderwall}`, repo);

    await user.type(await screen.findByRole('textbox', { name: 'Titre' }), ' (live)');
    expect(await screen.findByRole('button', { name: '✨ Étoffer' }, SAVE)).toBeTruthy();
  });

  it('does not offer Étoffer after a change for a type the settings leave out', async () => {
    const { repo, wonderwall, song } = await songs();
    await repo.saveAiSettings({ ai: { enrich_off: [song.id] } });
    const { user } = renderApp(`/fiches/${wonderwall}`, repo);

    await user.type(await screen.findByRole('textbox', { name: 'Titre' }), ' (live)');
    expect(await screen.findByText('Enregistré', {}, SAVE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '✨ Étoffer' })).toBeNull();
  });

  it('rewrites the content cleanly, keeps the original, and undoes it', async () => {
    const { repo, wonderwall } = await songs();
    const { user } = renderApp(`/fiches/${wonderwall}`, repo, fakeEntryAi(repo, { rewrite: true }));

    await openMenu(user, 'Réécrire proprement');
    const panel = await screen.findByRole('region', { name: '✨ Réécrire proprement' });
    expect(within(panel).getByText(CLEAN)).toBeTruthy();
    // Nothing changes before it is chosen.
    expect((await repo.getEntry(wonderwall))?.content_text).toBe(NOTES);

    await user.click(within(panel).getByRole('button', { name: 'Remplacer le contenu' }));
    expect(await screen.findByText(/Contenu réécrit/)).toBeTruthy();
    expect(await repo.getEntry(wonderwall)).toMatchObject({ content_text: CLEAN, raw_text: NOTES });
    const editor = await screen.findByRole('textbox', { name: 'Contenu de la fiche' });
    await waitFor(() => expect(editor.textContent).toContain(CLEAN));
    expect(screen.getByText('Texte d’origine')).toBeTruthy();

    await user.click(aiPanel('✨ Réécrire proprement').getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByRole('button', { name: 'Garder le mien' })).toBeTruthy();
    expect(await repo.getEntry(wonderwall)).toMatchObject({ content_text: NOTES, raw_text: null });
    await user.click(screen.getByRole('button', { name: 'Garder le mien' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: '✨ Réécrire proprement' })).toBeNull(),
    );
    expect((await repo.getEntry(wonderwall))?.content_text).toBe(NOTES);
  });

  it('says when the text is already clean, and offers no rewrite for an empty text', async () => {
    const { repo, wonderwall, hotel } = await songs();
    const { user, router } = renderApp(`/fiches/${wonderwall}`, repo, fakeEntryAi(repo, {}));

    await openMenu(user, 'Réécrire proprement');
    expect(await screen.findByText('Ton texte est déjà propre : rien à changer.')).toBeTruthy();

    await router.navigate(`/fiches/${hotel}`);
    await screen.findByDisplayValue('Hotel California');
    await user.click(await screen.findByRole('button', { name: 'Plus' }));
    expect(await screen.findByRole('menuitem', { name: 'Étoffer' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Réécrire proprement' })).toBeNull();
  });

  it('lists the sessions that mention an entry, and removes a link', async () => {
    const { repo, guitar, wonderwall } = await songs();
    const capture = await repo.createCapture('Wonderwall en entier à 87 bpm.');
    await repo.fileCaptureWithAi({
      captureId: capture.id,
      rawText: capture.raw_text,
      session: {
        space_id: guitar.id,
        date: '2026-12-12',
        duration_min: null,
        content: textToDoc('Wonderwall en entier à 87 bpm.'),
        content_text: 'Wonderwall en entier à 87 bpm.',
      },
      proposals: [],
    });
    const [session] = await repo.listSessions();
    const policy = (await repo.getAiSettings()).validation;
    await repo.saveAiSettings({ validation: { ...policy, link: 'auto' } });
    await repo.storeEntryProposals({
      entryId: wonderwall,
      kind: 'enrich',
      proposals: [
        {
          id: crypto.randomUUID(),
          op: 'link',
          target_entry_id: session!.id,
          payload: {
            from: { entry_id: wonderwall },
            to: { entry_id: session!.id },
            kind: 'related_to',
          },
          preview: { ...preview, fields: [] },
          reason: '',
          quote: null,
        },
      ],
    });
    const { user } = renderApp(`/fiches/${wonderwall}`, repo);

    // Apart from the links, open (plan, line 55).
    const sessions = within(await screen.findByRole('region', { name: 'Séances (1)' }));
    expect(sessions.getByText('Séance du 12 décembre 2026')).toBeTruthy();
    expect(sessions.getByText('Wonderwall en entier à 87 bpm.')).toBeTruthy();
    expect(screen.queryByText(/Liens \(/)).toBeNull();
    await user.click(
      sessions.getByRole('button', { name: 'Retirer le lien avec « Séance du 12 décembre 2026 »' }),
    );
    await waitFor(() => expect(screen.queryByRole('region', { name: /Séances/ })).toBeNull());
    expect(await repo.listEntryLinks(wonderwall)).toEqual([]);
  });
});
