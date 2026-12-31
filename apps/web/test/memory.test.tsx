import type { MemoryEvent, MemoryMode } from '@damdipedia/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from '../src/lib/api';
import { speaksToAi } from '../src/search/describe';
import { newRepo, renderApp, setOnline } from './render';

const KATAKANA = '00000000-0000-4000-8000-0000000000f2';
const FILE = '00000000-0000-4000-8000-0000000000aa';
const TRANSCRIPT = '00000000-0000-4000-8000-0000000000bb';

function pressPaletteKey() {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'k', ctrlKey: true });
}

/** The Memory as the Worker plays it: the events of each mode, in order. */
function memory(answers: Partial<Record<MemoryMode, MemoryEvent[]>>) {
  return vi.fn((_question: string, mode: MemoryMode, onEvent: (event: MemoryEvent) => void) => {
    for (const event of answers[mode] ?? []) onEvent(event);
    return Promise.resolve();
  });
}

const FROM_BASE: MemoryEvent[] = [
  { type: 'step', text: 'Je cherche « katakana »…' },
  {
    type: 'source',
    source: {
      ref: 'e1',
      kind: 'entry',
      entry_id: KATAKANA,
      title: 'Katakana',
      file_id: null,
      page: null,
    },
  },
  {
    type: 'source',
    source: {
      ref: 'p1',
      kind: 'page',
      entry_id: KATAKANA,
      title: 'Manuel.pdf',
      file_id: FILE,
      page: 12,
    },
  },
  {
    type: 'source',
    source: {
      ref: 'm1',
      kind: 'moment',
      entry_id: KATAKANA,
      title: 'Cours 2.mp4',
      file_id: null,
      page: null,
      transcript_id: TRANSCRIPT,
      start_s: 754.4,
    },
  },
  { type: 'step', text: 'Je lis « Katakana »…' },
  {
    type: 'answer',
    text: 'Il te reste :\n- les **règles** de katakanisation [[e1]]\n- le tableau [[p1]], expliqué en vidéo [[m1]]',
    mode: 'base',
  },
];

async function openPalette() {
  renderApp('/journal', newRepo(), { askMemory: memory({}) });
  await screen.findByRole('heading', { name: 'Journal' });
}

describe('the Memory in the « Chercher » palette (spec 6.3, 8.6)', () => {
  it('asks a question with Enter, shows the steps, then the answer and its sources', async () => {
    const askMemory = memory({ base: FROM_BASE });
    const { user, router } = renderApp('/journal', newRepo(), { askMemory });
    await screen.findByRole('heading', { name: 'Journal' });

    pressPaletteKey();
    const palette = within(await screen.findByRole('dialog', { name: 'Recherche rapide' }));
    await user.type(palette.getByRole('combobox'), 'Que me reste-t-il en katakana ?');
    // A question: asking it comes first.
    const options = await palette.findAllByRole('option');
    expect(options[0]?.textContent).toBe('Demander à l’IA : « Que me reste-t-il en katakana ? »');
    await user.keyboard('{Enter}');

    const dialog = within(await screen.findByRole('dialog', { name: 'Demander à l’IA' }));
    expect(askMemory).toHaveBeenCalledWith(
      'Que me reste-t-il en katakana ?',
      'base',
      expect.any(Function),
      expect.any(AbortSignal),
    );
    const steps = within(dialog.getByRole('list', { name: 'Ce que je fais' }));
    expect(steps.getAllByRole('listitem').map((step) => step.textContent)).toEqual([
      'Je cherche « katakana »…',
      'Je lis « Katakana »…',
    ]);
    const answer = within(dialog.getByRole('region', { name: 'Réponse' }));
    expect(answer.getByText('📚 Ta base')).toBeTruthy();
    expect(answer.getByText('règles').tagName).toBe('STRONG');
    expect(answer.getByRole('link', { name: 'Manuel.pdf, p. 12' }).getAttribute('href')).toBe(
      `/fiches/${KATAKANA}?fichier=${FILE}&page=12`,
    );
    expect(answer.getByRole('link', { name: 'Cours 2.mp4, 12:34' }).getAttribute('href')).toBe(
      `/fiches/${KATAKANA}?transcription=${TRANSCRIPT}&t=754`,
    );
    expect(answer.getByText('Cette réponse vient seulement de ce que tu as noté.')).toBeTruthy();

    await user.click(answer.getByRole('link', { name: 'Katakana' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/fiches/${KATAKANA}`));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('cites a day of the calendar, which opens on it (step 14)', async () => {
    const askMemory = memory({
      base: [
        { type: 'step', text: 'Je relis ta journée du 14 décembre…' },
        { type: 'source', source: { ref: 'd1', kind: 'day', day: '2025-12-14' } },
        { type: 'answer', text: 'Tu as joué *Wonderwall* [[d1]].', mode: 'base' },
      ],
    });
    const { user, router } = renderApp('/journal', newRepo(), { askMemory });
    await screen.findByRole('heading', { name: 'Journal' });
    pressPaletteKey();
    const palette = within(await screen.findByRole('dialog', { name: 'Recherche rapide' }));
    // A request, without a question mark: Enter asks the AI all the same.
    await user.type(palette.getByRole('combobox'), 'Raconte-moi le 14 décembre 2025{Enter}');

    const dialog = within(await screen.findByRole('dialog', { name: 'Demander à l’IA' }));
    const chip = await dialog.findByRole('link', { name: 'Dimanche 14 décembre 2025' });
    expect(chip.getAttribute('href')).toBe('/calendrier?jour=2025-12-14');
    expect(dialog.getByText('Wonderwall').tagName).toBe('EM');
    await user.click(chip);
    await screen.findByRole('heading', { name: 'Dimanche 14 décembre 2025' });
    expect(router.state.location.pathname).toBe('/calendrier');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('tells a question or a request from a search', () => {
    for (const typed of [
      'katakana ?',
      'Raconte-moi mon mois de décembre',
      'raconte mon année',
      'Résume ma semaine',
      'Donne-moi les morceaux appris',
    ])
      expect(speaksToAi(typed)).toBe(true);
    for (const typed of ['', 'katakana', 'raconter', 'Résumé du cours', 'Comment tenir un barré'])
      expect(speaksToAi(typed)).toBe(false);
  });

  it('widens to general knowledge, labelled, and goes back to the search', async () => {
    const askMemory = memory({
      base: [{ type: 'answer', text: 'Je ne trouve rien là-dessus dans ta base.', mode: 'base' }],
      base_general: [
        {
          type: 'answer',
          text: '🧠 Les katakana notent les mots venus d’ailleurs.',
          mode: 'base_general',
        },
      ],
    });
    const { user } = renderApp('/journal', newRepo(), { askMemory });
    await screen.findByRole('heading', { name: 'Journal' });
    pressPaletteKey();
    const palette = within(await screen.findByRole('dialog', { name: 'Recherche rapide' }));
    await user.type(palette.getByRole('combobox'), 'katakana');
    // Not a question: asking it comes last.
    const ask = await palette.findByRole('option', { name: 'Demander à l’IA : « katakana »' });
    expect(palette.getAllByRole('option').at(-1)).toBe(ask);
    await user.click(ask);

    const dialog = within(await screen.findByRole('dialog', { name: 'Demander à l’IA' }));
    await dialog.findByText('Je ne trouve rien là-dessus dans ta base.');
    await user.click(dialog.getByRole('button', { name: 'Élargir à la connaissance générale' }));
    expect(askMemory).toHaveBeenLastCalledWith(
      'katakana',
      'base_general',
      expect.any(Function),
      expect.any(AbortSignal),
    );
    await dialog.findByText('🧠 Ta base et la connaissance générale');
    expect(dialog.queryByRole('button', { name: 'Élargir à la connaissance générale' })).toBeNull();

    await user.click(dialog.getByRole('button', { name: 'Revenir à la recherche' }));
    const back = within(await screen.findByRole('dialog', { name: 'Recherche rapide' }));
    expect(back.getByRole<HTMLInputElement>('combobox').value).toBe('katakana');
  });

  it('says what went wrong, and asks again', async () => {
    const askMemory = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError('ai_quota', 'Quota IA du jour atteint (retour vers 9 h).'),
      )
      .mockImplementationOnce(
        (_question: string, _mode: MemoryMode, onEvent: (event: MemoryEvent) => void) => {
          onEvent({ type: 'answer', text: 'Voilà.', mode: 'base' });
          return Promise.resolve();
        },
      );
    const { user } = renderApp('/journal', newRepo(), { askMemory });
    await screen.findByRole('heading', { name: 'Journal' });
    pressPaletteKey();
    const palette = within(await screen.findByRole('dialog', { name: 'Recherche rapide' }));
    await user.type(palette.getByRole('combobox'), 'Où en suis-je ?{Enter}');

    const dialog = within(await screen.findByRole('dialog', { name: 'Demander à l’IA' }));
    expect((await dialog.findByRole('alert')).textContent).toContain(
      'Quota IA du jour atteint (retour vers 9 h).',
    );
    await user.click(dialog.getByRole('button', { name: 'Réessayer' }));
    await dialog.findByText('Voilà.');
    expect(askMemory).toHaveBeenCalledTimes(2);
  });

  it('offers nothing to ask before something is typed', async () => {
    await openPalette();
    pressPaletteKey();
    const palette = within(await screen.findByRole('dialog', { name: 'Recherche rapide' }));
    await palette.findByText('Pas encore de fiche.');
    expect(palette.queryByRole('option', { name: /Demander à l’IA/ })).toBeNull();
  });
});

describe('the Memory on the search screen, without Ctrl+K (a phone)', () => {
  const box = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Ce que tu cherches' });

  it('asks what is typed, leaves the answer with « back », and shows it again', async () => {
    const askMemory = memory({ base: FROM_BASE });
    const { user, router } = renderApp('/chercher', newRepo(), { askMemory });
    await screen.findByText(/ou pose une question à l’IA/);
    expect(screen.queryByRole('button', { name: 'Demander à l’IA' })).toBeNull();

    await user.type(box(), 'katakana');
    await user.click(screen.getByRole('button', { name: 'Demander à l’IA' }));
    await screen.findByRole('heading', { name: 'Demander à l’IA' });
    expect(askMemory).toHaveBeenCalledWith(
      'katakana',
      'base',
      expect.any(Function),
      expect.any(AbortSignal),
    );
    const answer = within(await screen.findByRole('region', { name: 'Réponse' }));
    expect(screen.queryByRole('searchbox')).toBeNull();

    // A source opens; back from it, the answer is there again, without asking twice.
    await user.click(answer.getByRole('link', { name: 'Katakana' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/fiches/${KATAKANA}`));
    await act(() => router.navigate(-1));
    await screen.findByRole('region', { name: 'Réponse' });
    expect(askMemory).toHaveBeenCalledTimes(1);

    // The « back » of the phone leaves it for the results, what was typed still there.
    await act(() => router.navigate(-1));
    await screen.findByRole('heading', { name: 'Chercher' });
    expect(box().value).toBe('katakana');
    expect(screen.queryByRole('region', { name: 'Réponse' })).toBeNull();
  });

  it('asks a question with Enter, but not a word; widens, then goes back by its arrow', async () => {
    const askMemory = memory({
      base: [{ type: 'answer', text: 'Je ne trouve rien.', mode: 'base' }],
      base_general: [{ type: 'answer', text: '🧠 Des syllabes.', mode: 'base_general' }],
    });
    const { user } = renderApp('/chercher', newRepo(), { askMemory });
    await screen.findByText(/ou pose une question à l’IA/);
    await user.type(box(), 'katakana{Enter}');
    expect(askMemory).not.toHaveBeenCalled();
    await user.type(box(), ' ?{Enter}');
    await screen.findByText('Je ne trouve rien.');
    expect(askMemory).toHaveBeenLastCalledWith(
      'katakana ?',
      'base',
      expect.any(Function),
      expect.any(AbortSignal),
    );

    await user.click(screen.getByRole('button', { name: 'Élargir à la connaissance générale' }));
    await screen.findByText('🧠 Des syllabes.');
    expect(screen.queryByText('Je ne trouve rien.')).toBeNull();
    // Wider, it is the same place: one step back is the search.
    await user.click(screen.getByRole('button', { name: 'Revenir à la recherche' }));
    await screen.findByRole('heading', { name: 'Chercher' });
    expect(box().value).toBe('katakana ?');
  });

  it('says what went wrong, and asks again', async () => {
    const askMemory = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('ai_busy', 'L’IA est surchargée.'))
      .mockImplementationOnce(
        (_question: string, _mode: MemoryMode, onEvent: (event: MemoryEvent) => void) => {
          onEvent({ type: 'answer', text: 'Voilà.', mode: 'base' });
          return Promise.resolve();
        },
      );
    const { user } = renderApp('/chercher', newRepo(), { askMemory });
    await user.type(await screen.findByRole('searchbox'), 'Où en suis-je ?{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('L’IA est surchargée.');
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    await screen.findByText('Voilà.');
  });

  it('shows the answer of the question of the page, not of the last one asked', async () => {
    const askMemory = vi.fn(
      (question: string, mode: MemoryMode, onEvent: (event: MemoryEvent) => void) => {
        onEvent({ type: 'answer', text: `Réponse à « ${question} »`, mode });
        return Promise.resolve();
      },
    );
    const { user, router } = renderApp('/chercher', newRepo(), { askMemory });
    await user.type(await screen.findByRole('searchbox'), 'Un ?{Enter}');
    await screen.findByText('Réponse à « Un ? »');
    // « Chercher » again, from the bar: a new search, empty.
    await act(() => router.navigate('/chercher'));
    await waitFor(() => expect(box().value).toBe(''));
    await user.type(box(), 'Deux ?{Enter}');
    await screen.findByText('Réponse à « Deux ? »');
    await act(() => router.navigate(-2));
    await screen.findByText('Réponse à « Un ? »');
    expect(askMemory).toHaveBeenCalledTimes(2);
  });

  it('offers nothing to ask without a network, and says that the search waits for it', async () => {
    const { user } = renderApp('/chercher', newRepo(), { askMemory: memory({}) });
    await user.type(await screen.findByRole('searchbox'), 'katakana');
    await screen.findByText('Rien trouvé pour « katakana ».');
    setOnline(false);
    await user.type(screen.getByRole('searchbox'), ' ?');
    // What was found for something else is no answer.
    await screen.findByText('La recherche attend le retour du réseau.');
    expect(screen.queryByText(/Rien trouvé/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Demander à l’IA' })).toBeNull();

    setOnline(true);
    await screen.findByText('Rien trouvé pour « katakana ? ».');
    expect(screen.getByRole('button', { name: 'Demander à l’IA' })).toBeTruthy();
    vi.restoreAllMocks();
  });
});

describe('askMemory, the client of the Worker’s stream', () => {
  const env = { VITE_API_URL: 'https://api.example' } as Parameters<typeof createApiClient>[0];
  const supabase = {
    auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'token' } } }) },
  } as unknown as Parameters<typeof createApiClient>[1];

  function streamed(chunks: string[], status = 200): Response {
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
          controller.close();
        },
      }),
      { status, headers: { 'Content-Type': 'application/x-ndjson' } },
    );
  }

  it('reads the events, even cut in the middle of a line', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        streamed([
          '{"type":"step","text":"Je cherche…"}\n{"type":"ans',
          'wer","text":"Voilà.","mode":"base"}\n',
        ]),
      );
    const events: MemoryEvent[] = [];
    await createApiClient(env, supabase).askMemory('Où ?', 'base', (event) => events.push(event));
    expect(events).toEqual([
      { type: 'step', text: 'Je cherche…' },
      { type: 'answer', text: 'Voilà.', mode: 'base' },
    ]);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.example/memory/ask');
    expect(JSON.parse(init?.body as string)).toMatchObject({ question: 'Où ?', mode: 'base' });
    fetchMock.mockRestore();
  });

  it('says it shows days, and reads on past an event it does not know (step 14)', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        streamed([
          '{"type":"source","source":{"ref":"z1","kind":"planet","name":"Mars"}}\n',
          '{"type":"thought","text":"Hum."}\n',
          '{"type":"source","source":{"ref":"d1","kind":"day","day":"2026-12-14"}}\n',
          '{"type":"answer","text":"Voilà [[d1]].","mode":"base"}\n',
        ]),
      );
    const events: MemoryEvent[] = [];
    await createApiClient(env, supabase).askMemory('Où ?', 'base', (event) => events.push(event));
    expect(events).toEqual([
      { type: 'source', source: { ref: 'd1', kind: 'day', day: '2026-12-14' } },
      { type: 'answer', text: 'Voilà [[d1]].', mode: 'base' },
    ]);
    const init = fetchMock.mock.calls[0]?.[1];
    expect(JSON.parse(init?.body as string)).toMatchObject({ day_sources: true });
    fetchMock.mockRestore();
  });

  it('throws the error the Worker sends, before or during the stream', async () => {
    const client = createApiClient(env, supabase);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        streamed(['{"type":"error","code":"ai_busy","message":"L’IA est surchargée."}\n']),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { code: 'bad_request', message: 'Requête invalide.' } }),
          {
            status: 400,
          },
        ),
      )
      .mockResolvedValueOnce(streamed(['{"type":"step","text":"Je cherche…"}\n']));
    await expect(client.askMemory('Où ?', 'base', () => undefined)).rejects.toMatchObject({
      code: 'ai_busy',
      message: 'L’IA est surchargée.',
    });
    await expect(client.askMemory('Où ?', 'base', () => undefined)).rejects.toMatchObject({
      code: 'bad_request',
    });
    // Cut before the answer.
    await expect(client.askMemory('Où ?', 'base', () => undefined)).rejects.toMatchObject({
      code: 'network',
    });
    fetchMock.mockRestore();
  });
});
