import type {
  AiProvider,
  ChatInput,
  EmbedInput,
  ChatResult,
  MemoryAskRequest,
  MemoryEvent,
} from '@damdipedia/shared';
import { MEMORY_MAX_STEPS } from '@damdipedia/shared';
import type { StoredEntry } from '../src/librarian/store';
import { describe, expect, it, vi } from 'vitest';
import { askMemory, cleanAnswer, MemoryError } from '../src/memory/ask';
import {
  DAMDIPEDIA_REPO,
  DECEMBER_DAYS,
  fakeRepos,
  fakeStore,
  GOALS,
  IDS,
  KATAKANA_ENTRY,
  KATAKANA_HIT,
  KATAKANA_ITEMS,
  NOW,
} from './fixtures';

interface Turn {
  calls?: Array<{ name: string; args: Record<string, unknown> }>;
  text?: string;
}

/** A Gemini that plays its turns in order: tool calls, then a text. */
function scripted(turns: Turn[]) {
  let next = 0;
  const chat = vi.fn((input: ChatInput): Promise<ChatResult> => {
    const turn = input.toolMode === 'none' ? { text: turns.at(-1)?.text ?? '' } : turns[next];
    next += 1;
    const calls = turn?.calls ?? [];
    const text = turn?.text ?? '';
    return Promise.resolve({
      parts: [
        ...calls.map((call) => ({ functionCall: call, thoughtSignature: 'sig' })),
        ...(text ? [{ text }] : []),
      ],
      text,
      calls,
      model: 'gemini-test-001',
      usage: { inputTokens: 100, outputTokens: 20 },
    });
  });
  const ai = {
    generateText: vi.fn(),
    generateStructured: vi.fn(),
    chat,
  } satisfies AiProvider;
  return ai;
}

function katakanaStore() {
  return fakeStore({
    entry: KATAKANA_ENTRY,
    hits: [KATAKANA_HIT],
    skillItems: { [IDS.katakana]: KATAKANA_ITEMS },
    links: [
      {
        entry_id: '00000000-0000-4000-8000-0000000000c9',
        kind: 'prerequisite_of',
        outgoing: false,
        title: 'Hiragana',
        type_id: '00000000-0000-4000-8000-0000000000e8',
        fields: {},
        excerpt: '',
      },
    ],
    profile: 'Étudiant, j’apprends le japonais pour voyager.',
  });
}

const GAME = '00000000-0000-4000-8000-0000000000d1';

const REQUEST: MemoryAskRequest = {
  question: 'Qu’est-ce que je n’ai pas encore vu en katakana ?',
  mode: 'base',
  now: NOW,
};

async function run(ai: AiProvider, store = katakanaStore(), request = REQUEST) {
  const events: MemoryEvent[] = [];
  await askMemory({ ai, store, model: 'gemini-test', repos: fakeRepos() }, request, (event) => {
    events.push(event);
    return Promise.resolve();
  });
  return events;
}

/** What the tools answered, in the turn sent back to the AI. */
function responses(input: ChatInput | undefined): Array<Record<string, unknown>> {
  const last = input?.contents.at(-1);
  return (last?.parts ?? []).flatMap((part) =>
    part.functionResponse ? [part.functionResponse.response] : [],
  );
}

describe('the Memory: a question on the base, with its sources (spec 6.3, 8.6)', () => {
  it('searches, reads the skill, then answers citing it; each step and source is sent', async () => {
    const ai = scripted([
      { calls: [{ name: 'search_entries', args: { query: 'katakana' } }] },
      { calls: [{ name: 'get_entry', args: { ref: 'e1' } }] },
      { text: 'Il te reste les règles de katakanisation [[e1]] [[e7]].' },
    ]);
    const store = katakanaStore();
    const events = await run(ai, store);

    expect(events).toEqual([
      { type: 'step', text: 'Je cherche « katakana »…' },
      {
        type: 'source',
        source: {
          ref: 'e1',
          kind: 'entry',
          entry_id: IDS.katakana,
          title: 'Katakana',
          file_id: null,
          page: null,
        },
      },
      { type: 'step', text: 'Je lis « Katakana »…' },
      {
        type: 'source',
        source: expect.objectContaining({ ref: 'e2', title: 'Hiragana' }) as unknown,
      },
      // A citation of a source it was not given is removed.
      { type: 'answer', text: 'Il te reste les règles de katakanisation [[e1]].', mode: 'base' },
    ]);

    const [, second, third] = ai.chat.mock.calls.map(([input]) => input);
    expect(responses(second)).toEqual([
      {
        results: [
          {
            ref: 'e1',
            title: 'Katakana',
            type: 'Compétence',
            spaces: ['Japonais'],
            fields: {},
            excerpt: 'Les katakana servent aux mots étrangers.',
          },
        ],
      },
    ]);
    expect(responses(third)[0]).toMatchObject({
      ref: 'e1',
      type: 'Compétence',
      level: 'En cours',
      known: ['présentation'],
      to_see: ['règles de katakanisation'],
      links: [{ relation: 'demande d’abord', ref: 'e2', title: 'Hiragana' }],
    });
    // The model's turn goes back as it came, with its thought signature.
    expect(third?.contents[1]).toEqual({
      role: 'model',
      parts: [
        {
          functionCall: { name: 'search_entries', args: { query: 'katakana' } },
          thoughtSignature: 'sig',
        },
      ],
    });
    expect(store.logUsage).toHaveBeenCalledTimes(3);
    expect(store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'memory', ok: true }),
    );
  });

  it('gives the date, the profile, the spaces and the types, and the rules of the mode', async () => {
    const base = scripted([{ text: 'Je ne trouve rien là-dessus dans ta base.' }]);
    await run(base);
    const input = base.chat.mock.calls[0]?.[0];
    const first = input?.contents[0]?.parts[0]?.text ?? '';
    expect(first).toContain('Nous sommes le dimanche 13 décembre 2026, 18 h 42.');
    expect(first).toContain('j’apprends le japonais pour voyager');
    expect(first).toContain('- s1 : « Guitare »');
    expect(first).toContain('- s2 : « Japonais » (Apprendre à lire et parler)');
    expect(first).toContain('- t1 : « Morceau »');
    expect(first).toContain('- t3 : « Compétence »');
    expect(first).toContain(
      'Sa question :\n<<<\nQu’est-ce que je n’ai pas encore vu en katakana ?',
    );
    expect(input?.system).toContain('Réponds seulement à partir de sa base');
    expect(input?.system).not.toContain('🧠');
    expect(input?.tools.map((tool) => tool.name)).toEqual([
      'search_entries',
      'get_entry',
      'list_sessions',
      'list_days',
      'get_skill_tree',
      'search_sources',
      'read_repo',
      'read_repo_file',
    ]);

    const general = scripted([{ text: 'Les katakana notent les mots étrangers.' }]);
    const events = await run(general, katakanaStore(), { ...REQUEST, mode: 'base_general' });
    expect(general.chat.mock.calls[0]?.[0].system).toContain('🧠');
    expect(events.at(-1)).toEqual({
      type: 'answer',
      text: 'Les katakana notent les mots étrangers.',
      mode: 'base_general',
    });
  });

  it('runs an action on its entry: read first as e1, then the instruction (step 7)', async () => {
    const ai = scripted([
      { text: 'En bref :\n- les **katakana** notent les mots étrangers [[e1]]' },
    ]);
    const store = katakanaStore();
    const events = await run(ai, store, {
      question: 'Résume cette fiche en quelques points.',
      mode: 'base',
      now: NOW,
      entry_id: IDS.katakana,
    });

    expect(events[0]).toEqual({ type: 'step', text: 'Je lis la fiche…' });
    expect(events[1]).toEqual({
      type: 'source',
      source: expect.objectContaining({ ref: 'e1', entry_id: IDS.katakana }) as unknown,
    });
    expect(events.at(-1)).toEqual({
      type: 'answer',
      text: 'En bref :\n- les **katakana** notent les mots étrangers [[e1]]',
      mode: 'base',
    });
    const input = ai.chat.mock.calls[0]?.[0];
    const first = input?.contents[0]?.parts[0]?.text ?? '';
    expect(first).toContain('La fiche (déjà lue) :');
    expect(first).toContain('"to_see":["règles de katakanisation"]');
    expect(first).toContain(
      'La consigne de son action, sur cette fiche :\n<<<\nRésume cette fiche en quelques points.',
    );
    expect(input?.system).toContain('tu suis sa consigne, sur cette fiche');
    expect(input?.maxOutputTokens).toBe(4096);
    expect(store.logUsage).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'action', ok: true }),
    );
  });

  it('turns the answer of an action into changes to validate, any field, and links read (lot 2)', async () => {
    const game: StoredEntry = {
      id: GAME,
      type_id: '00000000-0000-4000-8000-0000000000e9',
      title: 'Hades',
      fields: { note: 14, genre: 'action' },
      content: null,
      content_text: 'Un rogue-lite nerveux.',
      deleted_at: null,
      type_name: 'Jeu',
      system_kind: null,
      type_fields: [
        { key: 'note', label: 'Note', kind: 'number' },
        {
          key: 'genre',
          label: 'Genre',
          kind: 'select',
          options: [
            { value: 'action', label: 'Action' },
            { value: 'rogue', label: 'Rogue-lite' },
          ],
        },
      ],
      space_ids: [IDS.japonais],
    };
    const ai = scripted([
      { calls: [{ name: 'search_entries', args: { query: 'katakana' } }] },
      { text: '- Genre : Rogue-lite [[e1]]\n- La note reste 14.\n- À relier à Katakana [[e2]].' },
    ]);
    ai.generateStructured.mockResolvedValue({
      data: {
        fields: [
          { key: 'genre', value: 'Rogue-lite', reason: 'Ses notes le disent.' },
          { key: 'note', value: '14', reason: 'Inchangée.' },
        ],
        links: [{ entry: 'e2', reason: 'Même soirée.' }],
      },
      model: 'gemini-test-001',
      usage: { inputTokens: 50, outputTokens: 10 },
    });
    const store = fakeStore({ entry: game, hits: [KATAKANA_HIT], stored: [KATAKANA_ENTRY] });
    const events = await run(ai, store, {
      question: 'Classe ce jeu selon mes critères.',
      mode: 'base',
      now: NOW,
      entry_id: GAME,
      output: 'proposals',
      action_name: 'Classer',
    });

    expect(ai.chat.mock.calls[0]?.[0].system).toContain('Dis ce que tu changerais sur la fiche');
    const prompt = (ai.generateStructured.mock.calls[0]?.[0] as { prompt: string }).prompt;
    expect(prompt).toContain('- note (« Note », nombre) : 14');
    expect(prompt).toContain('- e2 : « Katakana »');
    expect(store.storeEntryProposals).toHaveBeenCalledWith(GAME, 'action', [
      expect.objectContaining({
        op: 'update_entry',
        target_entry_id: GAME,
        // Any field, not only an empty one; an unchanged value is not proposed.
        payload: { fields: { genre: 'rogue' } },
        preview: expect.objectContaining({
          before: { genre: 'action' },
          note: 'Classer',
        }) as unknown,
      }),
      expect.objectContaining({
        op: 'link',
        payload: {
          from: { entry_id: GAME },
          to: { entry_id: IDS.katakana },
          kind: 'related_to',
        },
      }),
    ]);
    expect(events.slice(-3)).toEqual([
      expect.objectContaining({ type: 'answer' }),
      { type: 'step', text: 'Je prépare les changements…' },
      { type: 'proposals', pending: 2, applied: 0 },
    ]);
    expect(store.logUsage).toHaveBeenLastCalledWith(
      expect.objectContaining({ feature: 'action', ok: true }),
    );
  });

  it('writes the text of a new entry for an action that creates one', async () => {
    const ai = scripted([{ text: 'À retenir :\n- les katakana [[e1]]' }]);
    await run(ai, katakanaStore(), {
      question: 'Fais une fiche de révision.',
      mode: 'base',
      now: NOW,
      entry_id: IDS.katakana,
      output: 'new_entry',
    });
    expect(ai.chat.mock.calls[0]?.[0].system).toContain("le texte d'une nouvelle fiche");
    expect(ai.generateStructured).not.toHaveBeenCalled();
  });

  it('runs an action on a space: its sessions of the period and its skills read first (lot 3)', async () => {
    const ai = scripted([{ text: 'Ce mois-ci : 2 séances [[e1]] [[e2]].' }]);
    const store = fakeStore({
      sessions: [
        {
          id: '00000000-0000-4000-8000-0000000000f1',
          title: '',
          fields: { date: '2026-12-10', duration_min: 30 },
          content_text: 'Révision des katakana.',
          space_ids: [IDS.japonais],
          created_at: '2026-12-10T10:00:00Z',
        },
        {
          id: '00000000-0000-4000-8000-0000000000f2',
          title: '',
          fields: { date: '2026-12-01', duration_min: 45 },
          content_text: 'Hiragana.',
          space_ids: [IDS.japonais],
          created_at: '2026-12-01T10:00:00Z',
        },
      ] as never,
    });
    const events = await run(ai, store, {
      question: 'Fais le bilan de ces 30 derniers jours.',
      mode: 'base',
      now: NOW,
      space_id: IDS.japonais,
      period_days: 30,
      output: 'answer',
      action_name: 'Bilan du mois',
    });
    expect(events[0]).toEqual({ type: 'step', text: 'Je lis l’espace « Japonais »…' });
    expect(store.listSessions).toHaveBeenCalledWith({
      spaceId: IDS.japonais,
      from: '2026-11-14',
      to: '2026-12-13',
      limit: 40,
    });
    const input = ai.chat.mock.calls[0]?.[0];
    const first = input?.contents[0]?.parts[0]?.text ?? '';
    expect(first).toContain("L'espace (déjà lu) :");
    expect(first).toContain('"period":{"from":"2026-11-14","to":"2026-12-13"}');
    expect(first).toContain('"sessions_count":2,"minutes_noted":75');
    expect(first).toContain('La consigne de son action, sur cet espace :');
    expect(input?.system).toContain('sur un de ses espaces, sur une période');
    expect(events.at(-1)).toEqual({
      type: 'answer',
      text: 'Ce mois-ci : 2 séances [[e1]] [[e2]].',
      mode: 'base',
    });
    expect(store.logUsage).toHaveBeenCalledWith(expect.objectContaining({ feature: 'action' }));
  });

  it('fails when the space of an action is gone', async () => {
    const ai = scripted([{ text: 'Rien.' }]);
    await expect(
      run(ai, katakanaStore(), { ...REQUEST, space_id: '00000000-0000-4000-8000-00000000dead' }),
    ).rejects.toEqual(new MemoryError('not_found'));
  });

  it('fails when the entry of an action is gone', async () => {
    const ai = scripted([{ text: 'Rien.' }]);
    await expect(
      run(ai, katakanaStore(), { ...REQUEST, entry_id: '00000000-0000-4000-8000-00000000dead' }),
    ).rejects.toEqual(new MemoryError('not_found'));
    expect(ai.chat).not.toHaveBeenCalled();
  });

  it(`stops after ${MEMORY_MAX_STEPS} tool calls and makes the AI answer`, async () => {
    const searching = { calls: [{ name: 'search_entries', args: { query: 'kana' } }] };
    const ai = scripted([...Array<Turn>(10).fill(searching), { text: 'Voilà ce que j’ai.' }]);
    const events = await run(ai);
    expect(events.filter((event) => event.type === 'step')).toHaveLength(MEMORY_MAX_STEPS);
    expect(ai.chat).toHaveBeenCalledTimes(MEMORY_MAX_STEPS + 1);
    expect(ai.chat.mock.calls.at(-1)?.[0].toolMode).toBe('none');
    expect(events.at(-1)).toMatchObject({ type: 'answer', text: 'Voilà ce que j’ai.' });
  });

  it('lists the sessions and the tree of a space, by its reference', async () => {
    const store = fakeStore({
      sessions: [
        {
          id: IDS.session,
          title: '',
          fields: { date: '2026-12-12', difficulties: 'ツ et シ\nソ et ン' },
          content_text: 'Lu la ligne カ.',
          space_ids: [IDS.japonais],
          created_at: '2026-12-12T20:00:00Z',
        },
      ],
      tree: {
        skills: [
          {
            id: IDS.kana,
            title: 'Hiragana',
            level: 3,
            space_ids: [IDS.japonais],
            items: [{ id: 'item-a', label: 'あ行', done: true }],
          },
          {
            id: IDS.katakana,
            title: 'Katakana',
            level: 1,
            space_ids: [IDS.japonais],
            items: [{ id: 'item-ka', label: 'ア行', done: false }],
          },
        ],
        links: [{ from_id: IDS.kana, to_id: IDS.katakana, kind: 'prerequisite_of' }],
      },
    });
    const ai = scripted([
      {
        calls: [
          { name: 'list_sessions', args: { space: 's2', from: '2026-12-01', to: 'hier' } },
          { name: 'get_skill_tree', args: { space: 'Japonais' } },
        ],
      },
      { text: 'Tu bloques sur ツ et シ [[e1]].' },
    ]);
    const events = await run(ai, store);
    expect(events.filter((event) => event.type === 'step')).toEqual([
      { type: 'step', text: 'Je regarde tes séances dans « Japonais » depuis le 1er décembre…' },
      { type: 'step', text: 'Je regarde tes compétences et tes objectifs dans « Japonais »…' },
    ]);
    expect(store.listSessions).toHaveBeenCalledWith({
      spaceId: IDS.japonais,
      from: '2026-12-01',
      to: null,
      limit: 20,
    });
    expect(store.skillTree).toHaveBeenCalledWith(IDS.japonais);
    const [sessions, tree] = responses(ai.chat.mock.calls[1]?.[0]);
    expect(sessions).toEqual({
      sessions: [
        {
          ref: 'e1',
          date: '2026-12-12',
          title: 'Séance du 12 décembre',
          spaces: ['Japonais'],
          excerpt: 'Lu la ligne カ.',
          difficulties: ['ツ et シ', 'ソ et ン'],
        },
      ],
    });
    expect(tree).toEqual({
      skills: [
        {
          ref: 'e2',
          title: 'Hiragana',
          level: 'À l’aise',
          spaces: ['Japonais'],
          known: ['あ行'],
          to_see: [],
        },
        {
          ref: 'e3',
          title: 'Katakana',
          level: 'Découverte',
          spaces: ['Japonais'],
          known: [],
          to_see: ['ア行'],
        },
      ],
      goals: [],
      links: ['e2 est un prérequis de e3'],
    });
  });

  it('reads the goals, each a source, with the skills that serve them (step 15)', async () => {
    const [, , , menu] = GOALS;
    const store = fakeStore({
      goals: GOALS.slice(2),
      tree: {
        skills: [
          {
            id: IDS.katakana,
            title: 'Katakana',
            level: 2,
            space_ids: [IDS.japonais],
            items: [{ id: 'item-ka', label: 'ア行', done: true }],
          },
        ],
        links: [{ from_id: menu?.id ?? '', to_id: IDS.katakana, kind: 'related_to' }],
      },
    });
    const ai = scripted([
      { calls: [{ name: 'get_skill_tree', args: {} }] },
      { text: 'Cette année, tu voudrais lire un menu [[e3]] et passer le permis [[e4]].' },
    ]);
    const events = await run(ai, store);

    expect(store.listGoals).toHaveBeenCalledWith(null);
    expect(events[0]).toEqual({
      type: 'step',
      text: 'Je regarde tes compétences et tes objectifs…',
    });
    expect(responses(ai.chat.mock.calls[1]?.[0])[0]).toMatchObject({
      skills: [{ ref: 'e1', title: 'Katakana', known: ['ア行'] }],
      goals: [
        { ref: 'e2', title: 'Lire six livres', state: 'abandonné', year: 2026, spaces: [] },
        {
          ref: 'e3',
          title: 'Lire un menu au restaurant',
          state: 'ouvert',
          year: 2027,
          spaces: ['Japonais'],
          skills: ['e1'],
        },
        { ref: 'e4', title: 'Passer le permis', state: 'ouvert', year: 2027, spaces: [] },
      ],
      links: [],
    });
    const sources = events.flatMap((event) => (event.type === 'source' ? [event.source] : []));
    expect(sources).toContainEqual(
      expect.objectContaining({ ref: 'e4', kind: 'entry', title: 'Passer le permis' }),
    );
    // A goal still open is never told as something late.
    expect(ai.chat.mock.calls[0]?.[0].system).toContain('est une envie, pas un retard');
  });

  it('reads the days of a month, each a source of its own (step 14)', async () => {
    const store = fakeStore({ days: DECEMBER_DAYS });
    const ai = scripted([
      { calls: [{ name: 'list_days', args: { from: '2026-12-01', to: '2026-12-31' } }] },
      { text: 'Le 12, tu as joué Wonderwall en entier [[d1]] [[e2]]. Le 25, rien [[d9]].' },
    ]);
    const events = await run(ai, store, { ...REQUEST, day_sources: true });

    expect(store.readDays).toHaveBeenCalledWith('2026-12-01', '2026-12-31', { texts: true });
    expect(events[0]).toEqual({
      type: 'step',
      text: 'Je relis tes journées du 1er décembre au 31 décembre…',
    });
    const sources = events.flatMap((event) => (event.type === 'source' ? [event.source] : []));
    expect(sources).toContainEqual({ ref: 'd1', kind: 'day', day: '2026-12-12' });
    expect(sources).toContainEqual(expect.objectContaining({ ref: 'e2', title: 'Wonderwall' }));
    expect(sources.filter((source) => source.kind === 'day')).toHaveLength(3);
    // The day it was not given is taken out.
    expect(events.at(-1)).toEqual({
      type: 'answer',
      text: 'Le 12, tu as joué Wonderwall en entier [[d1]] [[e2]]. Le 25, rien.',
      mode: 'base',
    });
    expect(responses(ai.chat.mock.calls[1]?.[0])[0]).toMatchObject({
      total: { sessions: 2 },
      days: [
        {
          ref: 'd1',
          date: '2026-12-12',
          mark: '5/5',
          sessions: [{ ref: 'e1', title: 'Séance du 12 décembre' }],
          moved_forward: [{ ref: 'e2', what: ['Statut : Appris', 'BPM : 80 bpm → 87 bpm'] }],
        },
        { ref: 'd2', date: '2026-12-14' },
        { ref: 'd3', date: '2026-12-20', mark: '2/5' },
      ],
    });
    const system = ai.chat.mock.calls[0]?.[0].system ?? '';
    expect(system).toContain('[[d1]] pour une journée');
  });

  it('gives no day as a source to an app that does not know them yet', async () => {
    const ai = scripted([
      { calls: [{ name: 'list_days', args: { from: '2026-12-12' } }] },
      { text: 'Tu as joué Wonderwall en entier [[d1]] [[e2]].' },
    ]);
    const events = await run(ai, fakeStore({ days: DECEMBER_DAYS }));
    expect(events[0]).toEqual({ type: 'step', text: 'Je relis ta journée du 12 décembre…' });
    expect(events.some((event) => event.type === 'source' && event.source.kind === 'day')).toBe(
      false,
    );
    expect(events.at(-1)).toMatchObject({ text: 'Tu as joué Wonderwall en entier [[e2]].' });
    const [told] = responses(ai.chat.mock.calls[1]?.[0]);
    expect(told).toMatchObject({ days: [{ date: '2026-12-12' }, {}, {}] });
    expect((told?.days as unknown[])[0]).not.toHaveProperty('ref');
  });

  it('says why it cannot read some days, and reads no entry by the reference of a day', async () => {
    const store = fakeStore({ days: DECEMBER_DAYS });
    const ai = scripted([
      {
        calls: [
          { name: 'list_days', args: { from: 'hier' } },
          { name: 'list_days', args: { from: '2026-12-31', to: '2026-12-01' } },
          { name: 'list_days', args: { from: '2026-12-01', to: '2026-12-31' } },
          { name: 'get_entry', args: { ref: 'd1' } },
        ],
      },
      { text: 'Je ne trouve rien là-dessus dans ta base.' },
    ]);
    const events = await run(ai, store, { ...REQUEST, day_sources: true });
    expect(events.filter((event) => event.type === 'step').map((step) => step.text)).toEqual([
      'Je relis tes journées…',
      'Je relis tes journées du 31 décembre au 1er décembre…',
      'Je relis tes journées du 1er décembre au 31 décembre…',
      'Je lis une fiche…',
    ]);
    const answers = responses(ai.chat.mock.calls[1]?.[0]);
    expect(answers[0]).toEqual({ error: 'from et to sont des dates AAAA-MM-JJ.' });
    expect(answers[1]).toEqual({ error: 'La date de fin vient avant la date de début.' });
    expect(answers[2]).toHaveProperty('days');
    expect(answers[3]).toHaveProperty('error');
    expect(store.readDays).toHaveBeenCalledTimes(1);
  });

  it('searches the pages of files, each with its own reference', async () => {
    const store = fakeStore({
      hits: [
        KATAKANA_HIT,
        {
          ...KATAKANA_HIT,
          file_id: '00000000-0000-4000-8000-0000000000aa',
          file_name: 'Manuel.pdf',
          page: 12,
          excerpt: 'Tableau des \uE000katakana\uE001',
        },
      ],
    });
    const ai = scripted([
      { calls: [{ name: 'search_sources', args: { query: 'katakana' } }] },
      { text: 'Le tableau est page 12 [[p1]].' },
    ]);
    const events = await run(ai, store);
    expect(events).toContainEqual({
      type: 'source',
      source: {
        ref: 'p1',
        kind: 'page',
        entry_id: IDS.katakana,
        title: 'Manuel.pdf',
        file_id: '00000000-0000-4000-8000-0000000000aa',
        page: 12,
      },
    });
    expect(responses(ai.chat.mock.calls[1]?.[0])).toEqual([
      {
        pages: [
          {
            ref: 'p1',
            file: 'Manuel.pdf',
            page: 12,
            in_entry: 'Katakana',
            excerpt: 'Tableau des katakana',
          },
        ],
      },
    ]);
  });

  it('finds the moments of the transcripts of recorded courses, with their time', async () => {
    const TRANSCRIPT = '00000000-0000-4000-8000-0000000000ab';
    const store = fakeStore({
      hits: [
        KATAKANA_HIT,
        {
          ...KATAKANA_HIT,
          file_name: 'cours-2.mp4',
          file_kind: 'transcript',
          transcript_id: TRANSCRIPT,
          start_s: 754.5,
          excerpt: 'Les \uE000katakana\uE001 servent aux mots étrangers.',
        },
      ],
    });
    const ai = scripted([
      { calls: [{ name: 'search_sources', args: { query: 'katakana' } }] },
      { text: 'Ton cours en parle à 12:34 [[m1]].' },
    ]);
    const events = await run(ai, store);
    expect(events).toContainEqual({
      type: 'source',
      source: {
        ref: 'm1',
        kind: 'moment',
        entry_id: IDS.katakana,
        title: 'cours-2.mp4',
        file_id: null,
        page: null,
        transcript_id: TRANSCRIPT,
        start_s: 754.5,
      },
    });
    expect(responses(ai.chat.mock.calls[1]?.[0])).toEqual([
      {
        pages: [],
        moments: [
          {
            ref: 'm1',
            recording: 'cours-2.mp4',
            at: '12:34',
            in_entry: 'Katakana',
            excerpt: 'Les katakana servent aux mots étrangers.',
          },
        ],
      },
    ]);
    expect(events.at(-1)).toMatchObject({
      type: 'answer',
      text: 'Ton cours en parle à 12:34 [[m1]].',
    });
  });

  it('reads a repo of the base and one of its files, and nothing else', async () => {
    const store = fakeStore({ repos: [DAMDIPEDIA_REPO] });
    const repos = fakeRepos();
    const ai = scripted([
      {
        calls: [
          { name: 'read_repo', args: { repo: 'damienlecoq/damdipedia' } },
          { name: 'read_repo_file', args: { repo: 'DamienLecoq/DamdiPedia', path: 'src/main.ts' } },
          {
            name: 'read_repo_file',
            args: { repo: 'DamienLecoq/DamdiPedia', path: 'src/secret.ts' },
          },
          { name: 'read_repo', args: { repo: 'torvalds/linux' } },
        ],
      },
      { text: 'Le point d’entrée est src/main.ts.' },
    ]);
    const events: MemoryEvent[] = [];
    await askMemory({ ai, store, model: 'gemini-test', repos }, REQUEST, (event) => {
      events.push(event);
      return Promise.resolve();
    });
    const [repo, file, missing, unknown] = responses(ai.chat.mock.calls[1]?.[0]);
    expect(repo).toMatchObject({
      repo: 'DamienLecoq/DamdiPedia',
      readme: '# DamdiPedia\nUn journal de bord.',
      files: ['README.md', 'src/main.ts'],
    });
    expect(file).toEqual({
      repo: 'DamienLecoq/DamdiPedia',
      path: 'src/main.ts',
      text: '// DamienLecoq/DamdiPedia/src/main.ts',
    });
    expect(missing).toMatchObject({ error: expect.stringContaining('pas dans') as unknown });
    expect(unknown).toMatchObject({ error: expect.stringContaining('Repo inconnu') as unknown });
    expect(repos.fetchFile).toHaveBeenCalledTimes(1);
    expect(events).toContainEqual({
      type: 'step',
      text: 'Je lis src/main.ts dans DamienLecoq/DamdiPedia…',
    });
  });

  it('finds the entries that say it with other words, after those holding the words', async () => {
    const store = fakeStore({
      hits: [KATAKANA_HIT],
      meaning: [
        {
          entry_id: IDS.wonderwall,
          type_id: '00000000-0000-4000-8000-0000000000e8',
          title: 'Écrire les mots étrangers',
          fields: {},
          space_ids: [IDS.japonais],
          excerpt: 'Café se lit kafe.',
          similarity: 0.74,
        },
        {
          entry_id: IDS.katakana,
          type_id: '00000000-0000-4000-8000-0000000000e8',
          title: 'Katakana',
          fields: {},
          space_ids: [IDS.japonais],
          excerpt: 'Les katakana servent aux mots étrangers.',
          similarity: 0.7,
        },
      ],
    });
    const embed = vi.fn((input: EmbedInput) =>
      Promise.resolve({ vectors: input.texts.map(() => [1, 0]), model: 'gemini-embedding-2' }),
    );
    const ai = {
      ...scripted([
        { calls: [{ name: 'search_entries', args: { query: 'katakana' } }] },
        { text: 'Tu as deux fiches [[e1]] [[e2]].' },
      ]),
      embed,
    };
    await run(ai, store);

    const [found] = responses(ai.chat.mock.calls[1]?.[0]);
    expect(found).toMatchObject({
      results: [
        { ref: 'e1', title: 'Katakana' },
        { ref: 'e2', title: 'Écrire les mots étrangers', excerpt: 'Café se lit kafe.' },
      ],
    });
    expect(embed).toHaveBeenCalledWith({
      texts: ['task: search result | query: katakana'],
      dimensions: 768,
    });
  });

  it('names the repos of the base, finds one by its name alone, and cites its entry', async () => {
    const tank = {
      ...DAMDIPEDIA_REPO,
      ref: 'damienlecoq/tank-game',
      full_name: 'DamienLecoq/tank-game',
      private: true,
      entries: [{ id: IDS.wonderwall, title: 'Jeu de tanks' }],
    };
    // A preview kept for a repo no entry holds any more is not named.
    const store = fakeStore({ repos: [tank, DAMDIPEDIA_REPO] });
    const ai = scripted([
      {
        calls: [
          { name: 'read_repo', args: { repo: 'tank-game' } },
          { name: 'read_repo', args: { repo: 'space-game' } },
        ],
      },
      { text: 'Le jeu de tanks [[e1]] démarre dans src/main.ts.' },
    ]);
    const events: MemoryEvent[] = [];
    await askMemory({ ai, store, model: 'gemini-test', repos: fakeRepos() }, REQUEST, (event) => {
      events.push(event);
      return Promise.resolve();
    });

    const first = ai.chat.mock.calls[0]?.[0]?.contents[0]?.parts[0]?.text ?? '';
    expect(first).toContain(
      'Ses repos GitHub (à lire avec read_repo) :\n- DamienLecoq/tank-game (fiche « Jeu de tanks »)',
    );
    expect(first).not.toContain('DamienLecoq/DamdiPedia');
    const [found, unknown] = responses(ai.chat.mock.calls[1]?.[0]);
    expect(found).toMatchObject({
      repo: 'DamienLecoq/tank-game',
      private: true,
      entries: [{ ref: 'e1', title: 'Jeu de tanks' }],
    });
    expect(unknown).toEqual({
      error:
        'Repo inconnu : space-game. Les repos de la base : DamienLecoq/tank-game, DamienLecoq/DamdiPedia.',
    });
    expect(events).toContainEqual({
      type: 'source',
      source: {
        ref: 'e1',
        kind: 'entry',
        entry_id: IDS.wonderwall,
        title: 'Jeu de tanks',
        file_id: null,
        page: null,
      },
    });
    expect(events.at(-1)).toMatchObject({
      text: 'Le jeu de tanks [[e1]] démarre dans src/main.ts.',
    });
  });

  it('tells a slide of a PowerPoint from a page', async () => {
    const store = fakeStore({
      hits: [
        {
          ...KATAKANA_HIT,
          excerpt: 'Les katakana en une diapo',
          file_id: '00000000-0000-4000-8000-0000000000ab',
          file_name: 'Cours.pptx',
          file_kind: 'pptx',
          page: 3,
        },
      ],
    });
    const ai = scripted([
      { calls: [{ name: 'search_sources', args: { query: 'katakana' } }] },
      { text: 'Vu en cours [[p1]].' },
    ]);
    const events = await run(ai, store);
    expect(events).toContainEqual({
      type: 'source',
      source: expect.objectContaining({ title: 'Cours.pptx', page: 3, slide: true }) as unknown,
    });
  });

  it('tells the AI what it got wrong, and fails on an empty answer', async () => {
    const ai = scripted([
      {
        calls: [
          { name: 'get_entry', args: { ref: 'e42' } },
          { name: 'delete_everything', args: {} },
        ],
      },
      { text: '' },
    ]);
    await expect(run(ai)).rejects.toThrow(MemoryError);
    expect(responses(ai.chat.mock.calls[1]?.[0])).toEqual([
      { error: 'Référence inconnue : donne une référence e1, e2… reçue.' },
      { error: 'Outil inconnu : delete_everything.' },
    ]);
  });

  it('fails without a chat, and logs a failed call', async () => {
    await expect(run({ generateText: vi.fn(), generateStructured: vi.fn() })).rejects.toMatchObject(
      { code: 'no_chat' },
    );

    const store = katakanaStore();
    const failing = {
      generateText: vi.fn(),
      generateStructured: vi.fn(),
      chat: vi.fn(() => Promise.reject(new Error('boom'))),
    } satisfies AiProvider;
    await expect(run(failing, store)).rejects.toThrow('boom');
    expect(store.logUsage).toHaveBeenCalledWith({
      feature: 'memory',
      model: 'gemini-test',
      inputTokens: 0,
      outputTokens: 0,
      ok: false,
    });
  });
});

describe('cleanAnswer', () => {
  it('keeps the citations of sources given, and tidies the spaces left', () => {
    const sources = new Map([
      [
        'e1',
        {
          ref: 'e1',
          kind: 'entry' as const,
          entry_id: IDS.katakana,
          title: 'Katakana',
          file_id: null,
          page: null,
        },
      ],
    ]);
    expect(cleanAnswer('Ceci [[e1]], cela [[ e9 ]] et [[x]] .', sources)).toBe(
      'Ceci [[e1]], cela et.',
    );
    expect(cleanAnswer('Vu [[ e1 ]].', sources)).toBe('Vu [[e1]].');
    // The parentheses the AI puts around citations go; those around words stay.
    expect(cleanAnswer('Vu ([[e1]], [[e9]] et [[e1]]), puis (rien) ([[x]]).', sources)).toBe(
      'Vu [[e1]] [[e1]], puis (rien).',
    );
    expect(cleanAnswer('Vu (dans [[e1]]).', sources)).toBe('Vu (dans [[e1]]).');
    // French spaces these.
    expect(cleanAnswer('Il te reste : les règles ! Tu vois ?', sources)).toBe(
      'Il te reste : les règles ! Tu vois ?',
    );
  });
});
