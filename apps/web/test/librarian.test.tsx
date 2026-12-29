import { textToDoc, type FieldDef, type ProposalInput } from '@damdipedia/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MemoryRepo } from '../src/data/memory-repo';
import { ApiError, type ApiClient } from '../src/lib/api';
import { localDay } from '../src/lib/dates';
import { fakeLibrarian, newRepo, renderApp, type LibrarianFiling } from './render';

const STATUS: FieldDef = {
  key: 'statut',
  label: 'Statut',
  kind: 'status',
  options: [
    { value: 'a_apprendre', label: 'À apprendre' },
    { value: 'en_cours', label: 'En cours' },
    { value: 'appris', label: 'Appris' },
  ],
};
const CAPO: FieldDef = { key: 'capo', label: 'Capo', kind: 'number', min: 0, max: 12 };

const TOLD =
  'Séance de 45 min. Wonderwall en entier avec le capo en 2 : je la connais. Envie d’apprendre Hotel California.';

/** A guitar space with a "Morceau" type and Wonderwall, being learnt. */
async function guitarAccount() {
  const repo = newRepo();
  const guitar = await repo.createSpace({ name: 'Guitare', color: 'pink', description: null });
  const song = await repo.createType({ name: 'Morceau', icon: 'music', fields: [STATUS, CAPO] });
  const wonderwall = await repo.createEntry({
    typeId: song.id,
    spaceIds: [guitar.id],
    title: 'Wonderwall',
  });
  await repo.updateEntry(wonderwall, { fields: { statut: 'en_cours' } });
  return { repo, guitarId: guitar.id, songId: song.id, wonderwall };
}

type Account = Awaited<ReturnType<typeof guitarAccount>>;

function session(account: Account): LibrarianFiling['session'] {
  const summary = 'Wonderwall en entier, capo 2.';
  return {
    space_id: account.guitarId,
    date: localDay(),
    duration_min: 45,
    content: textToDoc(summary),
    content_text: summary,
  };
}

/** What the Librarian makes of TOLD (spec annex A1): Wonderwall learnt, a song to learn. */
function a1(account: Account) {
  return (): LibrarianFiling => {
    const creation = crypto.randomUUID();
    const preview = { type_name: 'Morceau', before: {}, note: null };
    const proposals: ProposalInput[] = [
      {
        id: crypto.randomUUID(),
        op: 'update_entry',
        target_entry_id: account.wonderwall,
        payload: { fields: { statut: 'appris', capo: 2 } },
        preview: {
          ...preview,
          title: 'Wonderwall',
          fields: [STATUS, CAPO],
          before: { statut: 'en_cours' },
        },
        reason: 'Tu la joues en entier.',
        quote: 'je la connais',
      },
      {
        id: creation,
        op: 'create_entry',
        target_entry_id: null,
        payload: {
          type_id: account.songId,
          space_ids: [account.guitarId],
          title: 'Hotel California',
          fields: { statut: 'a_apprendre' },
        },
        preview: { ...preview, title: 'Hotel California', fields: [STATUS] },
        reason: 'Un morceau que tu veux apprendre.',
        quote: 'Envie d’apprendre Hotel California',
      },
      {
        id: crypto.randomUUID(),
        op: 'link',
        target_entry_id: account.wonderwall,
        payload: {
          from: { session: true },
          to: { entry_id: account.wonderwall },
          kind: 'mentions',
        },
        preview: { ...preview, title: 'Wonderwall', fields: [] },
        reason: '',
        quote: null,
      },
      {
        id: crypto.randomUUID(),
        op: 'link',
        target_entry_id: null,
        payload: { from: { session: true }, to: { proposal_id: creation }, kind: 'mentions' },
        preview: { ...preview, title: 'Hotel California', fields: [] },
        reason: '',
        quote: null,
      },
    ];
    return { session: session(account), proposals };
  };
}

function zone() {
  return screen.getByLabelText<HTMLTextAreaElement>('Récit de ta séance');
}

function line(name: string) {
  const box = screen.getByRole<HTMLInputElement>('checkbox', { name });
  const item = box.closest('li');
  if (!item) throw new Error(`no line ${name}`);
  return { box, item: within(item) };
}

async function fieldsOf(repo: MemoryRepo, id: string) {
  return (await repo.getEntry(id))?.fields;
}

async function titlesIn(repo: MemoryRepo, spaceId: string) {
  return (await repo.listSpaceEntries(spaceId)).map((entry) => entry.title).sort();
}

async function tellWithAi(user: ReturnType<typeof renderApp>['user'], text = TOLD) {
  await user.type(zone(), text);
  await user.click(screen.getByRole('button', { name: 'Ranger avec l’IA' }));
}

describe('filing with the AI', () => {
  it('reviews the proposals, all checked, applies them, then undoes them', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    const { user } = renderApp('/', repo, fakeLibrarian(repo, a1(account)));

    await tellWithAi(user);
    expect(await screen.findByRole('heading', { name: 'Vérifie avant de ranger' })).toBeTruthy();
    expect(
      await screen.findByText(
        'Ta séance de 45 min est dans le journal de Guitare, avec ton texte d’origine.',
      ),
    ).toBeTruthy();
    const update = line('Modifier « Wonderwall »');
    expect(update.box.checked).toBe(true);
    expect(update.item.getByText('Statut : En cours → Appris · Capo : 2')).toBeTruthy();
    const creation = line('Créer la fiche « Hotel California »');
    expect(creation.box.checked).toBe(true);
    expect(creation.item.getByText('Morceau · Statut : À apprendre')).toBeTruthy();
    expect(line('Relier la séance à Wonderwall et Hotel California').box.checked).toBe(true);
    // Nothing changes before it is reviewed.
    expect(await fieldsOf(repo, account.wonderwall)).toEqual({ statut: 'en_cours' });

    await user.click(screen.getByRole('button', { name: 'Tout valider' }));
    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();
    const done = within(screen.getByRole('status'));
    expect(await done.findByRole('link', { name: 'Hotel California' })).toBeTruthy();
    expect(done.getByRole('link', { name: 'Wonderwall' })).toBeTruthy();
    expect(done.getByText('La séance est reliée à 2 fiches.')).toBeTruthy();
    expect(await fieldsOf(repo, account.wonderwall)).toEqual({ statut: 'appris', capo: 2 });
    expect(await titlesIn(repo, account.guitarId)).toEqual(['Hotel California', 'Wonderwall']);
    expect(await repo.listPendingCaptures()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByRole('heading', { name: 'Vérifie avant de ranger' })).toBeTruthy();
    expect(await fieldsOf(repo, account.wonderwall)).toEqual({ statut: 'en_cours' });
    expect(await titlesIn(repo, account.guitarId)).toEqual(['Wonderwall']);
    expect((await repo.listPendingCaptures()).map((capture) => capture.status)).toEqual([
      'proposed',
    ]);
  });

  it('leaves out what is unchecked, with its links, and keeps the values changed', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    const librarian = fakeLibrarian(repo, a1(account));
    let captureId = '';
    const api: Pick<ApiClient, 'fileWithAi'> = {
      fileWithAi: (id, hint) => {
        captureId = id;
        return librarian.fileWithAi(id, hint);
      },
    };
    const { user } = renderApp('/', repo, api);

    await tellWithAi(user);
    await user.click(await screen.findByRole('checkbox', { name: /Hotel California »$/ }));
    // The link to an entry left out goes with it.
    expect(line('Relier la séance à Wonderwall').box.checked).toBe(true);

    const update = line('Modifier « Wonderwall »');
    await user.click(update.item.getByRole('button', { name: 'Détails' }));
    expect(update.item.getByText('Tu as écrit : « je la connais »')).toBeTruthy();
    expect(update.item.getByText('Avant : En cours')).toBeTruthy();
    expect(update.item.getByText('Avant : vide')).toBeTruthy();
    const capo = update.item.getByLabelText('Capo');
    await user.clear(capo);
    await user.type(capo, '3');
    expect(update.item.getByText('Statut : En cours → Appris · Capo : 3')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Valider (2)' }));
    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();
    expect(await fieldsOf(repo, account.wonderwall)).toEqual({ statut: 'appris', capo: 3 });
    expect(await titlesIn(repo, account.guitarId)).toEqual(['Wonderwall']);
    const decided = await repo.listProposals(captureId);
    expect(decided.map((proposal) => [proposal.op, proposal.status])).toEqual([
      ['update_entry', 'applied'],
      ['create_entry', 'rejected'],
      ['link', 'applied'],
      ['link', 'rejected'],
    ]);
  });

  it('keeps only the session when everything is unchecked', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    const { user } = renderApp('/', repo, fakeLibrarian(repo, a1(account)));

    await tellWithAi(user);
    await user.click(await screen.findByRole('checkbox', { name: 'Modifier « Wonderwall »' }));
    await user.click(screen.getByRole('checkbox', { name: /Hotel California »$/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Relier la séance à Wonderwall' }));
    await user.click(screen.getByRole('button', { name: 'Garder seulement la séance' }));

    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();
    expect(await fieldsOf(repo, account.wonderwall)).toEqual({ statut: 'en_cours' });
    expect((await repo.listSessions()).map((entry) => entry.content_text)).toEqual([
      'Wonderwall en entier, capo 2.',
    ]);
    expect(await repo.listPendingCaptures()).toEqual([]);
  });

  it('goes back to the text, which can be changed and filed by hand', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    const { user } = renderApp('/', repo, fakeLibrarian(repo, a1(account)));

    await tellWithAi(user);
    await user.click(await screen.findByRole('button', { name: 'Modifier mon texte' }));
    expect(await screen.findByRole('heading', { name: 'Qu’as-tu fait ?' })).toBeTruthy();
    expect(zone().value).toBe(TOLD);
    expect(await repo.listSessions()).toEqual([]);

    await user.type(zone(), ' Puis des gammes.');
    await user.click(screen.getByRole('button', { name: 'Ranger moi-même' }));
    await user.click(await screen.findByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();
    expect((await repo.listSessions()).map((entry) => entry.content_text)).toEqual([
      `${TOLD} Puis des gammes.`,
    ]);
  });

  it('files the session alone when there is nothing to propose, and undoes it', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    const alone = (): LibrarianFiling => ({ session: session(account), proposals: [] });
    const { user } = renderApp('/', repo, fakeLibrarian(repo, alone));

    await tellWithAi(user, 'Gammes');
    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();
    expect(
      await within(screen.getByRole('status')).findByRole('link', { name: 'journal de Guitare' }),
    ).toBeTruthy();

    const undo = screen.getByRole<HTMLButtonElement>('button', { name: 'Annuler' });
    // What to undo is known once the proposals are read.
    await waitFor(() => expect(undo.disabled).toBe(false));
    await user.click(undo);
    expect(await screen.findByRole('heading', { name: 'Qu’as-tu fait ?' })).toBeTruthy();
    expect(zone().value).toBe('Gammes');
    expect(await repo.listSessions()).toEqual([]);
  });

  it('offers to file by hand when the AI quota is used up', async () => {
    const { repo } = await guitarAccount();
    const api: Pick<ApiClient, 'fileWithAi'> = {
      fileWithAi: () => Promise.reject(new ApiError('ai_quota', 'Quota')),
    };
    const { user } = renderApp('/', repo, api);

    await tellWithAi(user, 'Gammes');
    expect(
      await screen.findByRole('heading', { name: 'Le rangement n’a pas abouti' }),
    ).toBeTruthy();
    expect(screen.getByText(/Quota IA du jour atteint/)).toBeTruthy();
    expect((await repo.listPendingCaptures()).map((capture) => capture.raw_text)).toEqual([
      'Gammes',
    ]);

    await user.click(screen.getByRole('button', { name: 'Ranger moi-même' }));
    await user.click(await screen.findByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();
  });

  it('tries again after a failure, or leaves the text for later', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    const librarian = fakeLibrarian(repo, a1(account));
    let calls = 0;
    const api: Pick<ApiClient, 'fileWithAi'> = {
      fileWithAi: (captureId, hint) => {
        calls += 1;
        if (calls === 1) return Promise.reject(new ApiError('ai_error', 'Gemini a répondu 500'));
        if (calls === 2) return Promise.reject(new TypeError('Failed to fetch'));
        return librarian.fileWithAi(captureId, hint);
      },
    };
    const { user } = renderApp('/', repo, api);

    await tellWithAi(user);
    expect(await screen.findByText(/L’IA n’a pas su ranger ton récit/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText(/Le rangement a échoué/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Plus tard' }));

    expect(await screen.findByRole('heading', { name: 'Qu’as-tu fait ?' })).toBeTruthy();
    expect(zone().value).toBe('');
    await user.click(await screen.findByRole('link', { name: '1 récit à ranger' }));
    await user.click(await screen.findByRole('button', { name: 'Ranger' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Qu’as-tu fait ?' }));
    await user.click(dialog.getByRole('button', { name: 'Ranger avec l’IA' }));
    expect(await dialog.findByRole('heading', { name: 'Vérifie avant de ranger' })).toBeTruthy();
  });

  it('keeps proposals to review in "À ranger", without discarding them', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    const capture = await repo.createCapture(TOLD);
    await fakeLibrarian(repo, a1(account)).fileWithAi(capture.id, null);
    const { user } = renderApp('/a-ranger', repo);

    expect(await screen.findByText('Propositions de l’IA à vérifier')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Jeter' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Vérifier' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Vérifie avant de ranger' }));
    await user.click(await dialog.findByRole('button', { name: 'Tout valider' }));
    await user.click(await dialog.findByRole('button', { name: 'Terminé' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Tout est rangé.')).toBeTruthy();
    expect(await fieldsOf(repo, account.wonderwall)).toEqual({ statut: 'appris', capo: 2 });
  });

  it('shows the session with the text as it was told', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    const capture = await repo.createCapture(TOLD);
    const { session_id } = await fakeLibrarian(repo, a1(account)).fileWithAi(capture.id, null);
    const { user } = renderApp(`/fiches/${session_id}`, repo);

    const told = await screen.findByText('Texte d’origine');
    await user.click(told);
    expect(screen.getByText(TOLD)).toBeTruthy();
    expect(await screen.findByText('Wonderwall en entier, capo 2.')).toBeTruthy();
  });

  it('applies at once what the settings allow, and reviews the rest', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    const policy = (await repo.getAiSettings()).validation;
    await repo.saveAiSettings({ validation: { ...policy, update_entry: 'auto', link: 'auto' } });
    const { user } = renderApp('/', repo, fakeLibrarian(repo, a1(account)));

    await tellWithAi(user);
    expect(await screen.findByRole('heading', { name: 'Vérifie avant de ranger' })).toBeTruthy();
    expect(await screen.findByText('Déjà fait selon tes réglages :')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Wonderwall' })).toBeTruthy();
    expect(screen.getByText('La séance est reliée à 1 fiche.')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Modifier « Wonderwall »' })).toBeNull();
    expect(line('Créer la fiche « Hotel California »').box.checked).toBe(true);
    expect(await fieldsOf(repo, account.wonderwall)).toEqual({ statut: 'appris', capo: 2 });

    await user.click(screen.getByRole('button', { name: 'Tout valider' }));
    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();
    expect(await titlesIn(repo, account.guitarId)).toEqual(['Hotel California', 'Wonderwall']);
  });

  it('files at once when the settings let the AI do everything, and undoes it', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    await repo.saveAiSettings({
      validation: { create_entry: 'auto', update_entry: 'auto', link: 'auto', rewrite_entry: {} },
    });
    const { user } = renderApp('/', repo, fakeLibrarian(repo, a1(account)));

    await tellWithAi(user);
    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();
    const done = within(screen.getByRole('status'));
    expect(await done.findByRole('link', { name: 'Hotel California' })).toBeTruthy();
    expect(await repo.listPendingCaptures()).toEqual([]);

    const undo = screen.getByRole<HTMLButtonElement>('button', { name: 'Annuler' });
    await waitFor(() => expect(undo.disabled).toBe(false));
    await user.click(undo);
    // Everything waits again, to be reviewed by hand.
    expect(await screen.findByRole('checkbox', { name: 'Modifier « Wonderwall »' })).toBeTruthy();
    expect(await fieldsOf(repo, account.wonderwall)).toEqual({ statut: 'en_cours' });
  });

  it('proposes a missing field, and adds it to the type once validated', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    const field: FieldDef = {
      key: 'difficulte',
      label: 'Difficulté',
      kind: 'select',
      options: [
        { value: 'facile', label: 'Facile' },
        { value: 'dure', label: 'Dure' },
      ],
    };
    const withField = (): LibrarianFiling => ({
      session: session(account),
      proposals: [
        {
          id: crypto.randomUUID(),
          op: 'add_field',
          target_entry_id: null,
          payload: { type_id: account.songId, field },
          preview: {
            title: 'Morceau',
            type_name: 'Morceau',
            fields: [field],
            before: {},
            note: null,
          },
          reason: 'Tu parles souvent de la difficulté.',
          quote: 'elle est dure',
        },
      ],
    });
    const { user } = renderApp('/', repo, fakeLibrarian(repo, withField));

    await tellWithAi(user, 'Wonderwall, elle est dure.');
    await screen.findByRole('checkbox', {
      name: 'Ajouter le champ « Difficulté » au type Morceau',
    });
    const proposal = line('Ajouter le champ « Difficulté » au type Morceau');
    expect(proposal.item.getByText('Choix unique : Facile, Dure')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Tout valider' }));
    expect(await screen.findByText('Champ « Difficulté » ajouté au type Morceau.')).toBeTruthy();
    const song = (await repo.listTypes()).find((type) => type.id === account.songId);
    expect(song?.fields.map((def) => def.key)).toEqual(['statut', 'capo', 'difficulte']);
  });
});

describe('filing with the AI, a text from an app (plan, line 54)', () => {
  it('proposes the type of the app, renamed on the review, and files the session in it', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    const volume: FieldDef = { key: 'volume', label: 'Volume', kind: 'number', unit: 'kg' };
    const fromApp = (): LibrarianFiling => ({
      session: session(account),
      proposals: [
        {
          id: crypto.randomUUID(),
          op: 'create_type',
          target_entry_id: null,
          payload: {
            app: 'Hevy',
            title: 'Séance Hevy',
            field_defs: [volume],
            template: null,
            fields: { volume: 1160 },
            session_title: 'Séance du soir',
          },
          preview: {
            title: 'Séance Hevy',
            type_name: null,
            fields: [volume],
            before: {},
            note: 'Tableau « Exercices » : Exercice, Charge max (kg).',
          },
          reason: 'Le texte vient de Hevy.',
          quote: '@hevyapp',
        },
      ],
    });
    const { user } = renderApp('/', repo, fakeLibrarian(repo, fromApp));

    await tellWithAi(user, 'Séance du soir\nDéveloppé couché\n@hevyapp');
    const label = 'Ranger tes séances Hevy dans le type « Séance Hevy »';
    await screen.findByRole('checkbox', { name: label });
    const proposal = line(label);
    expect(
      proposal.item.getByText(
        'Tableau « Exercices » : Exercice, Charge max (kg). · Volume : 1160 kg',
      ),
    ).toBeTruthy();
    await user.click(proposal.item.getByRole('button', { name: 'Détails' }));
    expect(proposal.item.getByText('Tu as écrit : « @hevyapp »')).toBeTruthy();
    const name = proposal.item.getByLabelText('Nom du type');
    await user.clear(name);
    await user.type(name, 'Muscu');

    await user.click(screen.getByRole('button', { name: 'Tout valider' }));
    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();
    const done = within(screen.getByRole('status'));
    expect(done.getByText('Séance rangée dans le type', { exact: false })).toBeTruthy();
    expect(done.getByRole('link', { name: 'Muscu' })).toBeTruthy();
    const muscu = (await repo.listTypes()).find((type) => type.app === 'Hevy');
    expect(muscu).toMatchObject({ name: 'Muscu', system_kind: 'session' });
    const [filed] = await repo.listSessions();
    expect(await repo.getEntry(filed?.id ?? '')).toMatchObject({
      type_id: muscu?.id,
      title: 'Séance du soir',
      fields: { volume: 1160 },
    });
  });
});

describe('filing with the AI, skills (step 3)', () => {
  it('proposes evidence and things to check, applied together, shown on the timeline', async () => {
    const account = await guitarAccount();
    const { repo } = account;
    const skill = await repo.createSkill({ spaceId: account.guitarId, title: 'Accords' });
    const em7 = await repo.addSkillItem(skill, 'Em7 → G');
    const cg = await repo.addSkillItem(skill, 'C → G');
    const am = await repo.addSkillItem(skill, 'Am → F');
    const preview = { title: 'Accords', type_name: null, fields: [], before: {} };
    const check = (id: string, item: string): ProposalInput => ({
      id: crypto.randomUUID(),
      op: 'check_item',
      target_entry_id: skill,
      payload: { item_id: id, skill_id: skill },
      preview: { ...preview, note: null, item },
      reason: 'acquis',
      quote: null,
    });
    const filing = (): LibrarianFiling => ({
      session: { ...session(account), difficulties: 'passage Em7 → G' },
      proposals: [
        {
          id: crypto.randomUUID(),
          op: 'add_evidence',
          target_entry_id: skill,
          payload: { skill_id: skill, note: 'Difficulté sur Em7 → G.' },
          preview: { ...preview, note: 'Difficulté sur Em7 → G.' },
          reason: 'travaillé',
          quote: 'Je bloque sur Em7 → G',
        },
        check(cg.id, 'C → G'),
        check(am.id, 'Am → F'),
      ],
    });
    const { user, router } = renderApp('/', repo, fakeLibrarian(repo, filing));

    await tellWithAi(user, 'Accords : C → G et Am → F, ok. Je bloque sur Em7 → G.');
    expect(await screen.findByRole('heading', { name: 'Vérifie avant de ranger' })).toBeTruthy();
    const evidence = line('Ajouter une preuve à « Accords »');
    expect(evidence.item.getByText('Difficulté sur Em7 → G.')).toBeTruthy();
    expect(line('Cocher dans « Accords » : « C → G » et « Am → F »').box.checked).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Tout valider' }));
    expect(await screen.findByRole('heading', { name: 'C’est rangé !' })).toBeTruthy();
    expect(await screen.findByText('« C → G » coché dans « Accords ».')).toBeTruthy();

    const items = await repo.listSkillItems(skill);
    const sessionId = (await repo.listSessions())[0]?.id;
    expect(items.map((item) => [item.label, item.done, item.evidence_entry_id])).toEqual([
      [em7.label, false, null],
      ['C → G', true, sessionId],
      ['Am → F', true, sessionId],
    ]);
    expect((await repo.getEntry(sessionId ?? ''))?.fields.difficulties).toBe('passage Em7 → G');

    // The panel of the skill shows the session on its timeline.
    await router.navigate(`/espaces/${account.guitarId}?competence=${skill}`);
    await user.click(await screen.findByRole('button', { name: 'Preuves' }));
    const timeline = await screen.findByRole('list', { name: 'Preuves' });
    expect(within(timeline).getByRole('link', { name: 'Séance' })).toBeTruthy();
    expect(within(timeline).getByText('Difficulté sur Em7 → G.')).toBeTruthy();
    await user.click(
      within(timeline).getByRole('button', { name: 'Retirer la preuve « Séance »' }),
    );
    expect(await screen.findByText('Aucune preuve pour l’instant.')).toBeTruthy();
  });
});
