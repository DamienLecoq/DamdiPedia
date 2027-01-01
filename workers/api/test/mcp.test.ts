import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { EmbedInput, ProposalInput } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { handleRequest, type Deps } from '../src/app';
import type { Env } from '../src/env';
import { StoreError, type SkillTree, type StoredEntry } from '../src/librarian/store';
import { answer, answerBody } from '../src/mcp/protocol';
import { createMcpServer, MCP_TOOLS } from '../src/mcp/tools';
import {
  DAMDIPEDIA_REPO,
  fakeRepos,
  CHORDS_ENTRY,
  CHORDS_ITEMS,
  CHORDS_SESSION,
  DECEMBER_DAYS,
  fakeStore,
  GOALS,
  IDS,
  KATAKANA_HIT,
  sequentialIds,
  WONDERWALL_ENTRY,
  type FakeStoreOptions,
} from './fixtures';

const API = 'https://api.example.workers.dev';
const APP = 'https://damdipedia-web.example.workers.dev';

function makeEnv(allowed = true): Env {
  return {
    SUPABASE_URL: 'https://abcd.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
    ALLOWED_ORIGINS: `${APP},http://localhost:5173`,
    GEMINI_MODEL: 'gemini-test',
    GEMINI_API_KEY: 'gemini-secret',
    AI_RATE_LIMITER: { limit: vi.fn(() => Promise.resolve({ success: true })) },
    MCP_RATE_LIMITER: { limit: vi.fn(() => Promise.resolve({ success: allowed })) },
  };
}

function makeDeps(store = fakeStore()): Deps {
  return {
    verifyToken: vi.fn(() => Promise.resolve(null)),
    verifyMcpToken: vi.fn((token: string) =>
      Promise.resolve(token === 'claude-token' ? { id: 'user-a' } : null),
    ),
    // The connector writes nothing with the AI; its search goes by words without prints.
    createAi: () => ({
      generateText: () => Promise.reject(new Error('the connector does not write with the AI')),
      generateStructured: () =>
        Promise.reject(new Error('the connector does not write with the AI')),
    }),
    createStore: vi.fn(() => store),
    newId: sequentialIds(),
    repos: fakeRepos(),
    github: vi.fn(() => Promise.resolve(new Response(null, { status: 404 }))),
    readPlaylist: vi.fn(() => Promise.resolve(null)),
    readVideos: vi.fn(() => Promise.resolve([])),
  };
}

function rpc(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${API}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer claude-token',
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

/** A session told on 2026-12-12 in the guitar space. */
const SESSION_ENTRY: StoredEntry = {
  id: IDS.session,
  type_id: '00000000-0000-4000-8000-0000000000e9',
  title: '',
  fields: { date: '2026-12-12' },
  content: null,
  content_text: 'Wonderwall en entier.',
  deleted_at: null,
  type_name: 'Séance',
  system_kind: 'session',
  type_fields: [],
  space_ids: [IDS.guitare],
};

function server(options: FakeStoreOptions = {}, repos = fakeRepos()) {
  const store = fakeStore({
    stored: [WONDERWALL_ENTRY, CHORDS_ENTRY, SESSION_ENTRY],
    items: CHORDS_ITEMS.map((item) => ({ ...item, skill_id: IDS.accords })),
    ...options,
  });
  const mcp = createMcpServer({
    store,
    appUrl: APP,
    now: () => new Date('2026-12-13T23:30:00Z'),
    newId: sequentialIds(),
    repos,
  });
  return { store, mcp };
}

function data(result: { structuredContent?: Record<string, unknown> }): Record<string, unknown> {
  expect(result.structuredContent).toBeDefined();
  return result.structuredContent ?? {};
}

function storedProposals(store: ReturnType<typeof fakeStore>): ProposalInput[] {
  return store.storeMcpProposals.mock.calls[0]?.[0] ?? [];
}

describe('the MCP protocol', () => {
  const { mcp } = server();

  it('answers initialize in the version the client asks, if known', async () => {
    const reply = await answer(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      mcp,
    );
    expect(reply).toMatchObject({
      id: 1,
      result: {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'damdipedia' },
      },
    });
    const latest = await answer(
      { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2099-01-01' } },
      mcp,
    );
    expect(latest).toMatchObject({ result: { protocolVersion: '2025-11-25' } });
  });

  it('lists the tools, with no tool to delete', async () => {
    const reply = await answer({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, mcp);
    const names = MCP_TOOLS.map((tool) => tool.name);
    expect(reply).toMatchObject({ result: { tools: expect.any(Array) as unknown } });
    expect(names).toEqual([
      'search',
      'get_entry',
      'list_spaces',
      'get_space_overview',
      'list_sessions',
      'list_days',
      'list_trainings',
      'get_skill_tree',
      'get_skill',
      'get_profile',
      'search_sources',
      'get_transcript',
      'read_repo',
      'read_repo_file',
      'log_session',
      'propose_changes',
      'apply_proposals',
    ]);
    expect(names.some((name) => /delete|remove/.test(name))).toBe(false);
    for (const tool of MCP_TOOLS) expect(tool.inputSchema.type).toBe('object');
    const apply = MCP_TOOLS.find((tool) => tool.name === 'apply_proposals');
    expect(apply?.annotations.destructiveHint).toBe(true);
  });

  it('gives no answer to notifications, and errors for the rest', async () => {
    expect(await answer({ jsonrpc: '2.0', method: 'notifications/initialized' }, mcp)).toBeNull();
    expect(await answer({ jsonrpc: '2.0', id: 3, method: 'resources/list' }, mcp)).toMatchObject({
      error: { code: -32601 },
    });
    expect(await answer({ id: 4, method: 'ping' }, mcp)).toMatchObject({
      id: 4,
      error: { code: -32600 },
    });
    expect(
      await answer(
        { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'drop_all' } },
        mcp,
      ),
    ).toMatchObject({ error: { code: -32602 } });
    expect(
      await answerBody(
        [
          { jsonrpc: '2.0', id: 6, method: 'ping' },
          { jsonrpc: '2.0', method: 'notifications/initialized' },
        ],
        mcp,
      ),
    ).toEqual([{ jsonrpc: '2.0', id: 6, result: {} }]);
  });
});

describe('the /mcp route', () => {
  it('tells where to sign in', async () => {
    for (const path of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/mcp',
    ]) {
      const response = await handleRequest(new Request(`${API}${path}`), makeEnv(), makeDeps());
      expect(response.status).toBe(200);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(await response.json()).toEqual({
        resource: `${API}/mcp`,
        resource_name: 'DamdiPedia',
        authorization_servers: ['https://abcd.supabase.co/auth/v1'],
        bearer_methods_supported: ['header'],
        scopes_supported: ['openid', 'email', 'profile'],
      });
    }
  });

  it('asks for a token Claude got from the OAuth server', async () => {
    const deps = makeDeps();
    for (const headers of [{ Authorization: '' }, { Authorization: 'Bearer app-token' }]) {
      const response = await handleRequest(
        rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, headers),
        makeEnv(),
        deps,
      );
      expect(response.status).toBe(401);
      expect(response.headers.get('WWW-Authenticate')).toContain(
        `resource_metadata="${API}/.well-known/oauth-protected-resource/mcp"`,
      );
    }
    expect(deps.verifyToken).not.toHaveBeenCalled();
  });

  it('answers a request in JSON, a notification with 202, whatever the origin', async () => {
    const deps = makeDeps();
    const env = makeEnv();
    const response = await handleRequest(
      rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, { Origin: 'https://claude.ai' }),
      env,
      deps,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
    expect(env.MCP_RATE_LIMITER.limit).toHaveBeenCalledWith({ key: 'user-a' });
    expect(deps.createStore).toHaveBeenCalledWith(expect.anything(), 'claude-token');

    const notified = await handleRequest(
      rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      env,
      deps,
    );
    expect(notified.status).toBe(202);
  });

  it('refuses streams, unknown versions, broken JSON and too many requests', async () => {
    const deps = makeDeps();
    const get = await handleRequest(
      new Request(`${API}/mcp`, { headers: { Authorization: 'Bearer claude-token' } }),
      makeEnv(),
      deps,
    );
    expect(get.status).toBe(405);
    const version = await handleRequest(
      rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, { 'MCP-Protocol-Version': '1999-01-01' }),
      makeEnv(),
      deps,
    );
    expect(version.status).toBe(400);
    const broken = await handleRequest(
      new Request(`${API}/mcp`, {
        method: 'POST',
        headers: { Authorization: 'Bearer claude-token' },
        body: '{nope',
      }),
      makeEnv(),
      deps,
    );
    expect(broken.status).toBe(400);
    expect(await broken.json()).toMatchObject({ error: { code: -32700 } });
    const limited = await handleRequest(
      rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      makeEnv(false),
      deps,
    );
    expect(limited.status).toBe(429);
  });

  it('speaks with the official MCP client', async () => {
    const store = fakeStore({ hits: [KATAKANA_HIT] });
    const deps = makeDeps(store);
    const env = makeEnv();
    const transport = new StreamableHTTPClientTransport(new URL(`${API}/mcp`), {
      requestInit: { headers: { Authorization: 'Bearer claude-token' } },
      fetch: (input, init) => handleRequest(new Request(input, init), env, deps),
    });
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(transport);
    expect(client.getServerVersion()).toMatchObject({ name: 'damdipedia' });
    expect(client.getInstructions()).toContain('apply_proposals');
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(17);
    const result = await client.callTool({ name: 'search', arguments: { query: 'katakana' } });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      results: [{ id: IDS.katakana, url: `${APP}/fiches/${IDS.katakana}`, title: 'Katakana' }],
    });
    await client.close();
  });
});

describe('the reading tools', () => {
  it('search: the entries saying it with other words come after those holding the words', async () => {
    const store = fakeStore({
      hits: [KATAKANA_HIT],
      meaning: [
        {
          entry_id: IDS.wonderwall,
          type_id: '00000000-0000-4000-8000-0000000000e8',
          title: 'Écrire les mots étrangers',
          fields: {},
          space_ids: [],
          excerpt: 'Café se lit kafe.',
          similarity: 0.74,
        },
      ],
    });
    const embed = vi.fn((input: EmbedInput) =>
      Promise.resolve({ vectors: input.texts.map(() => [1, 0]), model: 'gemini-embedding-2' }),
    );
    const mcp = createMcpServer({
      store,
      appUrl: APP,
      now: () => new Date('2026-12-13T23:30:00Z'),
      newId: sequentialIds(),
      repos: fakeRepos(),
      ai: () => ({
        generateText: () => Promise.reject(new Error('no text')),
        generateStructured: () => Promise.reject(new Error('no answer')),
        embed,
      }),
    });
    const found = data(await mcp.call('search', { query: 'katakana' }));
    expect(found.results).toMatchObject([
      { id: IDS.katakana, title: 'Katakana' },
      {
        id: IDS.wonderwall,
        title: 'Écrire les mots étrangers',
        url: `${APP}/fiches/${IDS.wonderwall}`,
      },
    ]);
    expect(embed).toHaveBeenCalledTimes(1);
  });

  it('search: entries with their link, without the marks of the words found', async () => {
    const { mcp } = server({ hits: [KATAKANA_HIT] });
    const result = data(await mcp.call('search', { query: 'katakana', space: 'japonais' }));
    expect(result).toEqual({
      results: [
        {
          id: IDS.katakana,
          url: `${APP}/fiches/${IDS.katakana}`,
          title: 'Katakana',
          type: 'Compétence',
          spaces: ['Japonais'],
          fields: {},
          excerpt: 'Les katakana servent aux mots étrangers.',
        },
      ],
    });
  });

  it('refuses an unknown space, naming the real ones', async () => {
    const { mcp } = server();
    const result = await mcp.call('search', { query: 'x', space: 'Piano' });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('« Guitare », « Japonais »');
  });

  it('get_entry: fields by their label, notes and links', async () => {
    const { mcp } = server({ links: [CHORDS_SESSION] });
    const result = data(await mcp.call('get_entry', { id: IDS.wonderwall }));
    expect(result.entry).toMatchObject({
      id: IDS.wonderwall,
      url: `${APP}/fiches/${IDS.wonderwall}`,
      type: 'Morceau',
      spaces: ['Guitare'],
      fields: { Statut: 'En cours' },
      notes: 'jouer avec capo 2 sinon ca sonne faux',
      links: [
        {
          relation: 'prouvée par',
          id: IDS.session,
          title: 'Séance du 12 décembre',
          date: '2026-12-12',
          difficulties: ['le passage Em7 → G'],
        },
      ],
    });
    const missing = await mcp.call('get_entry', { id: 'e1' });
    expect(missing.isError).toBe(true);
  });

  it('list_spaces: the types of each space and the fields Claude may fill', async () => {
    const { mcp } = server();
    const result = data(await mcp.call('list_spaces', {}));
    expect(result.spaces).toEqual([
      expect.objectContaining({
        id: IDS.guitare,
        name: 'Guitare',
        url: `${APP}/espaces/${IDS.guitare}`,
        types: [
          {
            id: IDS.morceau,
            name: 'Morceau',
            fields: expect.arrayContaining([
              {
                key: 'statut',
                label: 'Statut',
                kind: 'status',
                options: ['À apprendre', 'En cours', 'Appris'],
              },
              { key: 'bpm', label: 'BPM', kind: 'number', unit: 'bpm' },
            ]) as unknown,
          },
        ],
      }),
      expect.objectContaining({
        id: IDS.japonais,
        description: 'Apprendre à lire et parler',
        gemini_notebook_url: 'https://notebooklm.google.com/notebook/japonais',
      }),
    ]);
    expect(result.spaces).not.toContainEqual(
      expect.objectContaining({
        id: IDS.guitare,
        gemini_notebook_url: expect.anything() as unknown,
      }),
    );
  });

  // The skill Katakana, which the goal « Lire un menu au restaurant » needs.
  const [, exam, , menu, licence] = GOALS;
  const TREE: SkillTree = {
    skills: [
      {
        id: IDS.katakana,
        title: 'Katakana',
        level: 2,
        space_ids: [IDS.japonais],
        items: [
          { id: IDS.presentation, label: 'présentation', done: true },
          { id: IDS.katakanisation, label: 'règles de katakanisation', done: false },
        ],
      },
    ],
    links: [{ from_id: menu?.id ?? '', to_id: IDS.katakana, kind: 'related_to' }],
  };

  it('get_space_overview: the skills and the goals of the space, with their state', async () => {
    const { mcp } = server({ tree: TREE, goals: GOALS });
    const result = data(await mcp.call('get_space_overview', { space: 'Japonais' }));
    expect(result.skills).toEqual([
      {
        id: IDS.katakana,
        url: `${APP}/fiches/${IDS.katakana}`,
        title: 'Katakana',
        level: 'En cours',
        known: 1,
        total: 2,
      },
    ]);
    expect(result.goals).toEqual([
      {
        id: exam?.id,
        url: `${APP}/fiches/${exam?.id}`,
        title: 'Passer le JLPT N5',
        state: 'ouvert',
        year: 2026,
        target_date: '2026-12-06',
      },
      {
        id: menu?.id,
        url: `${APP}/fiches/${menu?.id}`,
        title: 'Lire un menu au restaurant',
        state: 'ouvert',
        year: 2027,
      },
    ]);
  });

  it('get_skill_tree: every goal, those in no space too, with the skills that serve it', async () => {
    const { mcp, store } = server({ tree: TREE, goals: GOALS });
    const all = data(await mcp.call('get_skill_tree', {}));
    expect(all.skills).toMatchObject([
      { title: 'Katakana', known: ['présentation'], to_see: ['règles de katakanisation'] },
    ]);
    expect(all.goals).toHaveLength(GOALS.length);
    expect(all.goals).toContainEqual({
      id: menu?.id,
      url: `${APP}/fiches/${menu?.id}`,
      title: 'Lire un menu au restaurant',
      state: 'ouvert',
      year: 2027,
      spaces: ['Japonais'],
      skills: [{ id: IDS.katakana, title: 'Katakana' }],
    });
    expect(all.goals).toContainEqual({
      id: licence?.id,
      url: `${APP}/fiches/${licence?.id}`,
      title: 'Passer le permis',
      state: 'ouvert',
      year: 2027,
      spaces: [],
    });
    // A link to a goal is told with the goal, not among those between skills.
    expect(all.links).toEqual([]);

    const japanese = data(await mcp.call('get_skill_tree', { space: 'Japonais' }));
    expect(store.listGoals).toHaveBeenLastCalledWith(IDS.japonais);
    expect(japanese.goals).toMatchObject([
      { title: 'Passer le JLPT N5' },
      { title: 'Lire un menu au restaurant' },
    ]);
  });

  it('get_skill: the things to know with their ids; another entry is refused', async () => {
    const { mcp } = server({ skillItems: { [IDS.accords]: CHORDS_ITEMS } });
    const result = data(await mcp.call('get_skill', { id: IDS.accords }));
    expect(result.skill).toMatchObject({
      level: expect.any(String) as unknown,
      things_to_know: [
        { id: IDS.cg, label: 'C → G', done: true },
        { id: IDS.em7, label: 'Em7 → G', done: false },
      ],
    });
    expect((await mcp.call('get_skill', { id: IDS.wonderwall })).isError).toBe(true);
  });
});

describe('list_days', () => {
  it('tells the days of a month, each with its link, and what moved with its entry', async () => {
    const { mcp, store } = server({ days: DECEMBER_DAYS });
    const result = data(await mcp.call('list_days', { from: '2026-12-01', to: '2026-12-31' }));
    expect(store.readDays).toHaveBeenCalledWith('2026-12-01', '2026-12-31', { texts: true });
    expect(result.total).toMatchObject({ sessions: 2, average_mark: '3,5/5' });
    expect(result.days).toMatchObject([
      {
        url: `${APP}/calendrier?jour=2026-12-12`,
        date: '2026-12-12',
        mark: '5/5',
        words: 'Enfin en entier !',
        sessions: [
          {
            id: IDS.session,
            url: `${APP}/fiches/${IDS.session}`,
            title: 'Séance du 12 décembre',
            spaces: ['Guitare'],
          },
        ],
        moved_forward: [
          {
            id: IDS.wonderwall,
            url: `${APP}/fiches/${IDS.wonderwall}`,
            title: 'Wonderwall',
            what: ['Statut : Appris', 'BPM : 80 bpm → 87 bpm'],
          },
        ],
      },
      { date: '2026-12-14', entries_added: [{ id: IDS.kana, title: 'Leçon 3' }] },
      { date: '2026-12-20', mark: '2/5' },
    ]);
  });

  it('sums a year up, and refuses a period it cannot read', async () => {
    const { mcp, store } = server({ days: DECEMBER_DAYS });
    const year = data(await mcp.call('list_days', { from: '2026-01-01', to: '2026-12-31' }));
    expect(year).toMatchObject({
      by_space: [{ space: 'Guitare', time: '45 min' }, { space: 'Japonais' }],
      skills: [{ id: IDS.katakana, level: 'Découverte → En cours' }],
      days_spoken_of: [
        { url: `${APP}/calendrier?jour=2026-12-12`, words: 'Enfin en entier !' },
        { date: '2026-12-20', mark: '2/5' },
      ],
    });
    expect(year).not.toHaveProperty('days');
    expect(store.readDays).toHaveBeenCalledTimes(1);

    const refused = await mcp.call('list_days', { from: '2026-12-31', to: '2026-12-01' });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain('La date de fin vient avant la date de début.');
    expect((await mcp.call('list_days', { from: '2024-01-01', to: '2026-12-31' })).isError).toBe(
      true,
    );
    expect((await mcp.call('list_days', { from: 'hier' })).isError).toBe(true);
    expect(store.readDays).toHaveBeenCalledTimes(1);
  });
});

describe('list_trainings', () => {
  const TRAINING = '00000000-0000-4000-8000-000000000201';
  const { mcp, store } = server({
    trainings: [
      {
        id: TRAINING,
        title: 'Défi : Em7 → G',
        fields: {
          format: 'practical',
          generator: 'ai',
          knowledge: 'base_general',
          status: 'done',
          score: 50,
          session_id: IDS.session,
        },
        created_at: '2026-12-21T18:00:00Z',
        space_ids: [IDS.guitare],
        targets: [{ id: IDS.accords, title: 'Changements d’accords' }],
      },
    ],
  });

  it('lists the trainings with their format, score, targets and session', async () => {
    expect(data(await mcp.call('list_trainings', { space: 'guitare' }))).toEqual({
      trainings: [
        {
          id: TRAINING,
          url: `${APP}/fiches/${TRAINING}`,
          date: '2026-12-21',
          title: 'Défi : Em7 → G',
          format: 'défi pratique',
          status: 'terminé',
          score_percent: 50,
          knowledge: 'sa base et des connaissances générales',
          targets: [
            {
              id: IDS.accords,
              url: `${APP}/fiches/${IDS.accords}`,
              title: 'Changements d’accords',
            },
          ],
          spaces: ['Guitare'],
          session_url: `${APP}/fiches/${IDS.session}`,
        },
      ],
    });
    expect(store.listTrainings).toHaveBeenCalledWith({
      spaceId: IDS.guitare,
      targetId: null,
      limit: 20,
    });
  });

  it('filters on a skill aimed at', async () => {
    await mcp.call('list_trainings', { target: IDS.accords, limit: 5 });
    expect(store.listTrainings).toHaveBeenLastCalledWith({
      spaceId: null,
      targetId: IDS.accords,
      limit: 5,
    });
    expect((await mcp.call('list_trainings', { target: 'inconnu' })).isError).toBe(true);
  });
});

describe('the transcripts', () => {
  const TRANSCRIPT = '00000000-0000-4000-8000-0000000000ab';
  const transcripts = {
    [IDS.wonderwall]: [
      {
        id: TRANSCRIPT,
        entry_id: IDS.wonderwall,
        name: 'cours-2.mp4',
        duration_s: 1500,
        status: 'pending',
        done_s: 1200,
        language: 'fr',
        segments: Array.from({ length: 450 }, (_, i) => ({
          start_s: i * 2.5,
          end_s: i * 2.5 + 2,
          text: `Phrase ${i + 1}.`,
        })),
      },
    ],
  };

  it('finds moments of recorded courses, with their time and a link to them', async () => {
    const { mcp } = server({
      transcripts,
      hits: [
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
    expect(data(await mcp.call('search_sources', { query: 'katakana' }))).toEqual({
      pages: [],
      moments: [
        {
          entry_id: IDS.katakana,
          entry_title: 'Katakana',
          transcript_id: TRANSCRIPT,
          recording: 'cours-2.mp4',
          at: '12:34',
          url: `${APP}/fiches/${IDS.katakana}?transcription=${TRANSCRIPT}&t=754`,
          excerpt: 'Les katakana servent aux mots étrangers.',
        },
      ],
    });
  });

  it('get_entry lists the transcripts; get_transcript reads one, in parts', async () => {
    const { mcp } = server({ transcripts });
    const entry = data(await mcp.call('get_entry', { id: IDS.wonderwall }));
    expect(entry.entry).toMatchObject({
      transcripts: [
        {
          id: TRANSCRIPT,
          recording: 'cours-2.mp4',
          duration: '25:00',
          unfinished: "transcrite jusqu'à 20:00",
        },
      ],
    });

    const first = data(await mcp.call('get_transcript', { id: TRANSCRIPT }));
    expect(first.transcript).toMatchObject({ recording: 'cours-2.mp4', language: 'fr' });
    expect(first.segments).toHaveLength(400);
    expect((first.segments as unknown[])[1]).toEqual({ at: '0:02', start_s: 2, text: 'Phrase 2.' });
    expect(first.more).toBe('La suite : get_transcript avec from = 1000.');

    const rest = data(await mcp.call('get_transcript', { id: TRANSCRIPT, from: 1000 }));
    expect(rest.segments).toHaveLength(50);
    expect(rest.more).toBeUndefined();

    expect((await mcp.call('get_transcript', { id: 'pas-un-id' })).isError).toBe(true);
  });
});

describe('the repos', () => {
  it('reads a repo of the base and its files, with a link', async () => {
    const repos = fakeRepos();
    const { mcp } = server({ repos: [DAMDIPEDIA_REPO] }, repos);
    expect(
      data(await mcp.call('read_repo', { repo: 'https://github.com/DamienLecoq/DamdiPedia' })),
    ).toMatchObject({ repo: 'DamienLecoq/DamdiPedia', files: ['README.md', 'src/main.ts'] });
    expect(
      data(
        await mcp.call('read_repo_file', { repo: 'DamienLecoq/DamdiPedia', path: '/src/main.ts' }),
      ),
    ).toEqual({
      repo: 'DamienLecoq/DamdiPedia',
      path: 'src/main.ts',
      url: 'https://github.com/DamienLecoq/DamdiPedia/blob/HEAD/src/main.ts',
      text: '// DamienLecoq/DamdiPedia/src/main.ts',
    });
    const outside = await mcp.call('read_repo_file', {
      repo: 'DamienLecoq/DamdiPedia',
      path: '../x',
    });
    expect(outside.isError).toBe(true);
    expect((await mcp.call('read_repo', { repo: 'torvalds/linux' })).isError).toBe(true);
    expect(repos.fetchFile).toHaveBeenCalledTimes(1);
  });

  it('finds a repo by its name alone, with its entries, and names the repos when it is unknown', async () => {
    const tank = {
      ...DAMDIPEDIA_REPO,
      ref: 'damienlecoq/tank-game',
      full_name: 'DamienLecoq/tank-game',
      entries: [{ id: IDS.wonderwall, title: 'Jeu de tanks' }],
    };
    const fork = { ...tank, ref: 'someone/tank-game', full_name: 'someone/tank-game', entries: [] };
    const { mcp } = server({ repos: [tank, DAMDIPEDIA_REPO] }, fakeRepos());
    expect(data(await mcp.call('read_repo', { repo: 'Tank-Game' }))).toMatchObject({
      repo: 'DamienLecoq/tank-game',
      entries: [
        { id: IDS.wonderwall, title: 'Jeu de tanks', url: `${APP}/fiches/${IDS.wonderwall}` },
      ],
    });
    const unknown = await mcp.call('read_repo', { repo: 'space-game' });
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0]?.text).toContain(
      'Les repos de la base : DamienLecoq/tank-game, DamienLecoq/DamdiPedia.',
    );

    const { mcp: two } = server({ repos: [tank, fork] }, fakeRepos());
    const both = await two.call('read_repo', { repo: 'tank-game' });
    expect(both.isError).toBe(true);
    expect(both.content[0]?.text).toContain(
      'Plusieurs repos s’appellent tank-game : DamienLecoq/tank-game, someone/tank-game.',
    );
  });
});

describe('log_session', () => {
  it('files the session at once, today in Paris by default', async () => {
    const { store, mcp } = server();
    const result = data(
      await mcp.call('log_session', {
        space: 'guitare',
        text: 'J’ai joué Wonderwall pendant 30 minutes.',
        duration_min: 30,
        difficulties: ['le passage Em7 → G'],
      }),
    );
    expect(store.logSession).toHaveBeenCalledWith({
      rawText: 'J’ai joué Wonderwall pendant 30 minutes.',
      session: expect.objectContaining({
        space_id: IDS.guitare,
        date: '2026-12-14',
        duration_min: 30,
        content_text: 'J’ai joué Wonderwall pendant 30 minutes.',
        difficulties: 'le passage Em7 → G',
      }) as unknown,
    });
    expect(result).toMatchObject({ session_id: IDS.session, url: `${APP}/fiches/${IDS.session}` });
  });

  it('refuses a date that is not a day', async () => {
    const { store, mcp } = server();
    const result = await mcp.call('log_session', { space: 'Guitare', text: 'x', date: 'hier' });
    expect(result.isError).toBe(true);
    expect(store.logSession).not.toHaveBeenCalled();
  });
});

describe('propose_changes', () => {
  it('checks the operations and stores them as proposals, nothing applied', async () => {
    const { store, mcp } = server();
    const result = data(
      await mcp.call('propose_changes', {
        session_id: IDS.session,
        operations: [
          {
            op: 'create_entry',
            type_id: IDS.morceau,
            title: 'Hotel California',
            fields: { statut: 'à apprendre', Capo: '7' },
            note: 'Le solo à la fin.',
          },
          { op: 'update_entry', entry_id: IDS.wonderwall, fields: { statut: 'appris' } },
          { op: 'link', from_id: 'new:1', to_id: IDS.wonderwall, kind: 'related_to' },
          { op: 'add_evidence', skill_id: IDS.accords, note: 'Em7 → G plus fluide' },
          { op: 'check_item', item_id: IDS.em7 },
        ],
      }),
    );
    expect(store.storeMcpProposals).toHaveBeenCalledWith(expect.any(Array), IDS.session);
    const [create, update, link, evidence, check] = storedProposals(store);
    expect(create).toMatchObject({
      op: 'create_entry',
      payload: {
        type_id: IDS.morceau,
        space_ids: [IDS.guitare],
        title: 'Hotel California',
        fields: { statut: 'a_apprendre', capo: 7 },
        content_text: 'Le solo à la fin.',
      },
      preview: { title: 'Hotel California', type_name: 'Morceau', note: 'Le solo à la fin.' },
    });
    expect(update).toMatchObject({
      op: 'update_entry',
      target_entry_id: IDS.wonderwall,
      payload: { fields: { statut: 'appris' } },
      preview: { title: 'Wonderwall', before: { statut: 'en_cours' } },
    });
    expect(link).toMatchObject({
      op: 'link',
      payload: {
        from: { proposal_id: create?.id },
        to: { entry_id: IDS.wonderwall },
        kind: 'related_to',
      },
      preview: { title: 'Hotel California → Wonderwall' },
    });
    expect(evidence).toMatchObject({
      op: 'add_evidence',
      payload: { skill_id: IDS.accords, note: 'Em7 → G plus fluide' },
    });
    expect(check).toMatchObject({
      op: 'check_item',
      target_entry_id: IDS.accords,
      payload: { item_id: IDS.em7, skill_id: IDS.accords },
      preview: { item: 'Em7 → G' },
    });
    expect(result.summary).toContain(
      '1. Créer la fiche « Hotel California » (Morceau) dans « Guitare »',
    );
    expect(result.summary).toContain('5. Cocher « Em7 → G » dans « Changements d’accords »');
    expect(store.applyMcpProposals).not.toHaveBeenCalled();
  });

  it('stores nothing when one operation is wrong, and says what to fix', async () => {
    const { store, mcp } = server({
      hits: [
        {
          entry_id: IDS.wonderwall,
          type_id: IDS.morceau,
          title: 'Wonderwall',
          fields: {},
          space_ids: [IDS.guitare],
          excerpt: '',
          file_id: null,
          file_name: null,
          page: null,
        },
      ],
    });
    const result = await mcp.call('propose_changes', {
      operations: [
        {
          op: 'create_entry',
          type_id: IDS.morceau,
          title: 'Hotel California',
          fields: { capo: '40' },
        },
        { op: 'create_entry', type_id: IDS.morceau, title: 'Wonderwall' },
        { op: 'update_entry', entry_id: IDS.wonderwall, fields: { couleur: 'bleu' } },
        { op: 'add_evidence', skill_id: IDS.accords },
        { op: 'check_item', item_id: IDS.cg },
        { op: 'link', from_id: 'new:9', to_id: IDS.wonderwall, kind: 'mentions' },
        { op: 'create_entry', type_id: '00000000-0000-4000-8000-0000000000e9', title: 'Séance' },
      ],
    });
    expect(result.isError).toBe(true);
    const text = result.content[0]?.text ?? '';
    expect(text).toContain(
      'Opération 1 (create_entry) : valeur refusée pour « Capo » (number, de 0 à 12) : « 40 »',
    );
    expect(text).toContain('Opération 2 (create_entry) : une fiche « Wonderwall » existe déjà');
    expect(text).toContain('champ inconnu « couleur »');
    expect(text).toContain("une preuve part d'une séance");
    expect(text).toContain('« C → G » est déjà cochée');
    expect(text).toContain('« new:9 » ne désigne pas');
    expect(text).toContain('Opération 7 (create_entry) : type inconnu');
    expect(store.storeMcpProposals).not.toHaveBeenCalled();
  });

  it('links an entry field to an entry of the right type only', async () => {
    const { store, mcp } = server({
      types: [
        {
          id: IDS.lecon,
          name: 'Leçon',
          fields: [
            { key: 'morceau', label: 'Morceau', kind: 'entry_ref', ref_type_id: IDS.morceau },
          ],
          space_ids: [IDS.japonais],
        },
      ],
    });
    const wrong = await mcp.call('propose_changes', {
      operations: [
        {
          op: 'create_entry',
          type_id: IDS.lecon,
          title: 'Leçon 1',
          fields: { morceau: IDS.accords },
        },
      ],
    });
    expect(wrong.isError).toBe(true);
    await mcp.call('propose_changes', {
      operations: [
        {
          op: 'create_entry',
          type_id: IDS.lecon,
          title: 'Leçon 1',
          fields: { morceau: IDS.wonderwall },
        },
      ],
    });
    expect(storedProposals(store)[0]).toMatchObject({
      payload: { fields: { morceau: IDS.wonderwall }, space_ids: [IDS.japonais] },
      preview: { titles: { [IDS.wonderwall]: 'Wonderwall' } },
    });
  });
});

describe('values found on the web', () => {
  const PAGE = 'https://www.ultimate-guitar.com/wonderwall-chords';
  const GAME = {
    id: IDS.lecon,
    name: 'Jeu',
    fields: [
      { key: 'prix', label: 'Prix', kind: 'number' as const, unit: '€', web_fillable: true },
      { key: 'avis', label: 'Avis', kind: 'long_text' as const, web_fillable: true },
      { key: 'statut', label: 'Statut', kind: 'text' as const },
    ],
    space_ids: [IDS.guitare],
  };

  it('tells Claude which fields it may look up on the web', async () => {
    const { mcp } = server({ types: [GAME] });
    const result = data(await mcp.call('list_spaces', {}));
    const game = (result.spaces as Array<{ types: Array<{ name: string; fields: unknown[] }> }>)
      .flatMap((space) => space.types)
      .find((type) => type.name === 'Jeu');
    // A long text is no public value: the setting does not hold for it.
    expect(game?.fields).toEqual([
      { key: 'prix', label: 'Prix', kind: 'number', unit: '€', web: true },
      { key: 'avis', label: 'Avis', kind: 'long_text' },
      { key: 'statut', label: 'Statut', kind: 'text' },
    ]);
  });

  it('proposes a value with the page it comes from, read that day', async () => {
    const { store, mcp } = server();
    const result = data(
      await mcp.call('propose_changes', {
        operations: [
          {
            op: 'update_entry',
            entry_id: IDS.wonderwall,
            fields: { capo: '3' },
            sources: { capo: PAGE },
          },
        ],
      }),
    );
    expect(storedProposals(store)[0]).toMatchObject({
      op: 'update_entry',
      payload: { fields: { capo: 3, _sources: { capo: { url: PAGE, date: '2026-12-14' } } } },
    });
    expect(result.summary).toContain('Capo = 3 (source : www.ultimate-guitar.com)');
  });

  it('refuses a source that is not a web page, or for a value not given', async () => {
    const { store, mcp } = server();
    const result = await mcp.call('propose_changes', {
      operations: [
        {
          op: 'update_entry',
          entry_id: IDS.wonderwall,
          fields: { capo: '3' },
          sources: { capo: 'le site de la Fnac', statut: PAGE },
        },
      ],
    });
    expect(result.isError).toBe(true);
    const text = result.content[0]?.text ?? '';
    expect(text).toContain('la source de « capo » doit être une adresse web');
    expect(text).toContain('source pour « statut », qui ne reçoit pas de valeur ici');
    expect(store.storeMcpProposals).not.toHaveBeenCalled();
  });
});

describe('apply_proposals', () => {
  it('applies the proposals accepted, with a link to what was created', async () => {
    const { store, mcp } = server();
    store.applyMcpProposals.mockResolvedValueOnce([
      {
        id: IDS.capture,
        op: 'create_entry',
        status: 'applied',
        result: { entry_id: IDS.wonderwall },
      },
    ]);
    const result = data(
      await mcp.call('apply_proposals', { proposal_ids: [IDS.capture, IDS.capture] }),
    );
    expect(store.applyMcpProposals).toHaveBeenCalledWith([IDS.capture]);
    expect(result.results).toEqual([
      {
        id: IDS.capture,
        op: 'create_entry',
        status: 'appliquée',
        entry_id: IDS.wonderwall,
        url: `${APP}/fiches/${IDS.wonderwall}`,
      },
    ]);
  });

  it('says so when proposals are decided already', async () => {
    const { store, mcp } = server();
    store.applyMcpProposals.mockRejectedValueOnce(new StoreError('proposal_decided'));
    const result = await mcp.call('apply_proposals', { proposal_ids: [IDS.capture] });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('déjà décidées');
  });
});
