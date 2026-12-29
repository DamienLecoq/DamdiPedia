import {
  docBlocks,
  type AiProvider,
  type GenerateStructuredInput,
  type LibrarianAnswer,
  type ProposalInput,
} from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { checkAnswer, estimatedDuration } from '../src/librarian/check';
import { buildLibrarianPrompt, type LibrarianContext } from '../src/librarian/context';
import { fileCaptureWithAi } from '../src/librarian/file';
import {
  APP_TEXT,
  appAnswer,
  DEFAULT_SESSION_TYPE,
  fakeStore,
  HEVY_TYPE,
  IDS,
  NOW,
  sequentialIds,
  SPACES,
  TYPES,
} from './fixtures';

// A text from another app (plan, line 54): its session type proposed the first time, then used.

function appContext(overrides: Partial<LibrarianContext> = {}): LibrarianContext {
  return {
    rawText: APP_TEXT,
    now: NOW,
    spaces: SPACES,
    types: TYPES,
    entries: [],
    skills: [],
    spaceHint: null,
    profile: '',
    sessionTypes: [DEFAULT_SESSION_TYPE],
    ...overrides,
  };
}

function check(answer: LibrarianAnswer, context = appContext(), refusedApps: string[] = []) {
  const { refs } = buildLibrarianPrompt(context);
  return checkAnswer({ answer, context, refs, refusedApps, newId: sequentialIds() });
}

function only<Op extends ProposalInput['op']>(proposals: ProposalInput[], op: Op) {
  return proposals.filter(
    (proposal): proposal is Extract<ProposalInput, { op: Op }> => proposal.op === op,
  );
}

describe('a text from an app, the first time', () => {
  it('proposes the app’s session type first, with its fields, values and table', () => {
    const { proposals } = check(appAnswer());
    expect(proposals[0]?.op).toBe('create_type');
    const [type] = only(proposals, 'create_type');
    expect(type).toMatchObject({
      target_entry_id: null,
      reason: 'Le texte vient de Hevy.',
      quote: '@hevyapp',
      payload: {
        app: 'Hevy',
        title: 'Séance Hevy',
        session_title: 'Séance du soir 🏋️',
        // « 1 160 » is a number; the duration is the session's; a note is not a kind of an app.
        fields: { volume: 1160, records: 1, lien: 'https://hevy.com/workout/AbCdEf12345' },
      },
      preview: {
        title: 'Séance Hevy',
        type_name: null,
        note: 'Tableau « Exercices » : Exercice, Séries, Charge max (kg), Répétitions.',
      },
    });
    expect(type?.payload.field_defs).toEqual([
      { key: 'volume', label: 'Volume', kind: 'number', unit: 'kg' },
      { key: 'records', label: 'Records', kind: 'number' },
      { key: 'lien', label: 'Lien', kind: 'url' },
    ]);
    // The template holds the table, empty: the next sessions fill it.
    expect(docBlocks(type?.payload.template)).toEqual([
      {
        kind: 'table',
        config: {
          title: 'Exercices',
          columns: [
            { id: 'exercice', label: 'Exercice', kind: 'text', unit: null },
            { id: 'series', label: 'Séries', kind: 'number', unit: null },
            { id: 'charge-max', label: 'Charge max', kind: 'number', unit: 'kg' },
            { id: 'repetitions', label: 'Répétitions', kind: 'text', unit: null },
          ],
        },
        data: { rows: [] },
      },
    ]);
  });

  it('files the session with the default type, its table filled and its duration estimated', () => {
    const { session } = check(appAnswer());
    expect(session.type_id).toBeUndefined();
    expect(session.duration_min).toBe(52);
    const [table] = docBlocks(session.content);
    expect(table?.kind === 'table' && table.data.rows).toEqual([
      { exercice: 'Développé couché (Barre)', series: 2, 'charge-max': 70, repetitions: '10, 8' },
      { exercice: 'Gainage', series: 1, repetitions: '45 s' },
    ]);
    expect(session.content_text).toBe(
      [
        'Séance de poussée : développé couché et gainage.',
        'Exercices',
        'Développé couché (Barre) | 2 | 70 kg | 10, 8',
        'Gainage | 1 | 45 s',
        'Durée estimée : de 17:50 à 18:42 (heure du récit).',
      ].join('\n'),
    );
  });

  it('keeps the duration the text gives', () => {
    const answer = appAnswer();
    answer.session.duration_min = 61;
    const { session } = check(answer);
    expect(session.duration_min).toBe(61);
    expect(session.content_text).not.toContain('Durée estimée');
  });

  it('does not propose again a type the user refused, but keeps the table', () => {
    const { session, proposals } = check(appAnswer(), appContext(), ['hevy']);
    expect(only(proposals, 'create_type')).toEqual([]);
    expect(docBlocks(session.content)).toHaveLength(1);
  });

  it('leaves a text that comes from no app as before', () => {
    const answer = appAnswer({ name: '  ' });
    const { session, proposals } = check(answer);
    expect(proposals).toEqual([]);
    expect(session.duration_min).toBeNull();
    expect(session.content_text).toBe('Séance de poussée : développé couché et gainage.');
  });
});

describe('a text from an app that has its type', () => {
  const context = appContext({ sessionTypes: [DEFAULT_SESSION_TYPE, HEVY_TYPE] });

  it('files the session with it, its title, its values and its table', () => {
    const { session, proposals } = check(
      appAnswer({
        name: 'hevy',
        fields: [
          { key: 'volume', value: '1 160 kg' },
          { key: 'date', value: '2020-01-01' },
          { key: 'inconnu', value: 'x' },
        ],
        new_type: { fields: [], table_title: '', columns: [] },
        rows: [['Développé couché (Barre)', '70 kg', 'en trop']],
      }),
      context,
    );
    expect(proposals).toEqual([]);
    expect(session).toMatchObject({
      type_id: HEVY_TYPE.id,
      title: 'Séance du soir 🏋️',
      fields: { volume: 1160 },
      date: '2026-12-13',
    });
    const [table] = docBlocks(session.content);
    expect(table?.kind === 'table' && table.data.rows).toEqual([
      { exercice: 'Développé couché (Barre)', charge: 70 },
    ]);
  });
});

describe('estimatedDuration', () => {
  it('counts from the start to the time the session is told, the same day only', () => {
    expect(estimatedDuration('17h50', '2026-12-13', NOW)).toEqual({
      minutes: 52,
      from: '17:50',
      to: '18:42',
    });
    expect(estimatedDuration('9:05', '2026-12-13', '2026-12-13T10:00:00+01:00')).toMatchObject({
      minutes: 55,
      from: '09:05',
    });
    expect(estimatedDuration('17:50', '2026-12-12', NOW)).toBeNull();
    expect(estimatedDuration('12:00', '2026-12-13', NOW)).toBeNull();
    expect(estimatedDuration('18:40', '2026-12-13', NOW)).toBeNull();
    expect(estimatedDuration('25:00', '2026-12-13', NOW)).toBeNull();
    expect(estimatedDuration(null, '2026-12-13', NOW)).toBeNull();
  });
});

describe('the prompt, for the texts of apps', () => {
  it('describes the types of the apps and the pages of the links, only when there are some', () => {
    const { prompt, system, schema } = buildLibrarianPrompt(
      appContext({
        sessionTypes: [DEFAULT_SESSION_TYPE, HEVY_TYPE],
        pages: [
          {
            url: 'https://hevy.com/workout/AbCdEf12345',
            title: 'Séance du soir',
            description: 'dimanche 13 déc. 2026 • 1 record personnel • 1 160 kg • 3 séries',
          },
        ],
      }),
    );
    expect(system).toContain('Un texte venu d’une app (app)'.replace('’', "'"));
    expect(prompt).toContain(
      'Types de séance des apps déjà reconnues :\n- Hevy : type « Séance Hevy » ; champs : ' +
        'volume (« Volume ») : nombre en kg, lien (« Lien ») : lien (adresse web) ; ' +
        'tableau : « Exercices », colonnes Exercice | Charge max (nombre en kg)',
    );
    expect(prompt).toContain(
      "Pages des liens du texte (ce qu'elles disent d'elles-mêmes) :\n" +
        '- https://hevy.com/workout/AbCdEf12345 : « Séance du soir » ; ' +
        'dimanche 13 déc. 2026 • 1 record personnel • 1 160 kg • 3 séries',
    );
    expect(schema.required).toContain('app');
    expect(schema).toMatchObject({
      properties: {
        app: {
          properties: {
            new_type: {
              properties: {
                fields: {
                  items: { properties: { kind: { enum: ['text', 'number', 'duration', 'url'] } } },
                },
              },
            },
          },
        },
      },
    });

    const plain = buildLibrarianPrompt(appContext()).prompt;
    expect(plain).not.toContain('Types de séance des apps');
    expect(plain).not.toContain('Pages des liens');
  });
});

function fakeAi(data: unknown) {
  return {
    generateText: vi.fn(() => Promise.reject(new Error('not used'))),
    generateStructured: vi.fn((_input: GenerateStructuredInput) =>
      Promise.resolve({
        data,
        model: 'gemini-test-001',
        usage: { inputTokens: 1, outputTokens: 1 },
      }),
    ),
  } satisfies AiProvider;
}

const PAGE = `<!doctype html><html><head><title>Hevy</title>
<meta property="og:title" content="Séance du soir">
<meta name="description" content="dimanche 13 déc. 2026 &#8226; 1 record personnel &#8226; 1&#160;160 kg">
</head><body>…</body></html>`;

describe('fileCaptureWithAi, a text from an app', () => {
  const request = { capture_id: IDS.capture, now: NOW, space_hint: IDS.guitare };
  const capture = { id: IDS.capture, raw_text: APP_TEXT, status: 'new' };

  it('reads the page of the link and gives it to the AI, then files the type proposed', async () => {
    const store = fakeStore({ capture, refusedApps: [] });
    const ai = fakeAi(appAnswer());
    const fetchPage = vi.fn((_url: string, _init: RequestInit) =>
      Promise.resolve(new Response(PAGE, { headers: { 'content-type': 'text/html' } })),
    );

    const filed = await fileCaptureWithAi(
      { ai, store, model: 'gemini-test', newId: sequentialIds(), fetchPage },
      request,
    );

    expect(fetchPage).toHaveBeenCalledWith(
      'https://hevy.com/workout/AbCdEf12345',
      expect.objectContaining({ redirect: 'follow' }),
    );
    expect(ai.generateStructured.mock.calls[0]?.[0].prompt).toContain(
      '- https://hevy.com/workout/AbCdEf12345 : « Séance du soir » ; ' +
        'dimanche 13 déc. 2026 • 1 record personnel • 1 160 kg',
    );
    expect(store.refusedApps).toHaveBeenCalled();
    expect(filed.proposals).toBe(1);
    expect(store.fileWithAi.mock.calls[0]?.[0].proposals[0]?.op).toBe('create_type');
  });

  it('files with the app’s type at once, without asking what was refused', async () => {
    const store = fakeStore({ capture, sessionTypes: [DEFAULT_SESSION_TYPE, HEVY_TYPE] });
    await fileCaptureWithAi(
      { ai: fakeAi(appAnswer()), store, model: 'gemini-test', newId: sequentialIds() },
      request,
    );
    expect(store.refusedApps).not.toHaveBeenCalled();
    expect(store.fileWithAi.mock.calls[0]?.[0].session.type_id).toBe(HEVY_TYPE.id);
  });

  it('files without the page when it does not answer', async () => {
    const store = fakeStore({ capture });
    const ai = fakeAi(appAnswer());
    await fileCaptureWithAi(
      {
        ai,
        store,
        model: 'gemini-test',
        newId: sequentialIds(),
        fetchPage: () => Promise.reject(new Error('timeout')),
      },
      request,
    );
    expect(ai.generateStructured.mock.calls[0]?.[0].prompt).not.toContain('Pages des liens');
    expect(store.fileWithAi).toHaveBeenCalled();
  });
});
