import type { AiProvider } from '@damdipedia/shared';
import { describe, expect, it, vi } from 'vitest';
import { AiQuotaError } from '../src/ai/errors';
import { CASES, type BenchCase, type Usage } from './bench/cases';
import { a1Answer, setupProposalAnswer, setupQuestionsAnswer } from './fixtures';

// The cases of the model benchmark (test/bench), on written answers: they run, show what the AI
// gave, and their checks pass on a good answer. A mistake here would waste real calls.

function answering(data: unknown): AiProvider {
  return {
    generateText: vi.fn(),
    generateStructured: vi.fn(() =>
      Promise.resolve({
        data,
        model: 'gemini-test-001',
        usage: { inputTokens: 10, outputTokens: 5 },
      }),
    ),
  };
}

function benchCase(id: string): BenchCase {
  const found = CASES.find((item) => item.id === id);
  if (!found) throw new Error(id);
  return found;
}

async function run(id: string, data: unknown) {
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  const outcome = await benchCase(id).run({ ai: answering(data), model: 'gemini-test' }, usage);
  return { ...outcome, usage };
}

describe('Model benchmark cases', () => {
  it('stays under the 20 calls a day of the smallest free quotas', () => {
    expect(CASES.length).toBeLessThanOrEqual(16);
    expect(new Set(CASES.map((item) => item.id)).size).toBe(CASES.length);
  });

  it('passes every check of the Librarian on the expected answer to A1', async () => {
    const { display, checks, usage } = await run('lib-a1', a1Answer());
    expect(display).toContain('Hotel California');
    expect(checks.filter((item) => !item.ok)).toEqual([]);
    expect(usage).toEqual({ inputTokens: 10, outputTokens: 5 });
  });

  it('shows the questions of the guided creation', async () => {
    const { display, checks } = await run('setup-q-games', setupQuestionsAnswer());
    expect(display).toMatch(/^1\. /);
    expect(checks.length).toBeGreaterThan(0);
  });

  it('shows a proposal of the guided creation, types and views', async () => {
    const { display, checks } = await run('setup-p-games', setupProposalAnswer());
    expect(display).toContain('Type');
    expect(checks.length).toBeGreaterThan(0);
  });

  it('passes every check of Étoffer on the expected answer', async () => {
    const { display, checks } = await run('enrich-wonderwall', {
      fields: [
        { key: 'capo', value: '2', quote: 'capo 2', reason: 'Écrit dans tes notes' },
        { key: 'bpm', value: '87', quote: 'à 87 bpm', reason: 'Dit dans ta séance' },
      ],
      links: [],
    });
    expect(display).toContain('capo = 2');
    expect(checks.filter((item) => !item.ok)).toEqual([]);
  });

  it('passes every check of the rewrite on a faithful answer', async () => {
    const { display, checks } = await run('rewrite-java', {
      already_clean: false,
      blocks: [
        { kind: 'title', text: 'Cours 3 : Java' },
        { kind: 'paragraph', text: 'Les types primitifs :' },
        { kind: 'bullet', text: 'int : 32 bits ; long : 64 bits.' },
        { kind: 'bullet', text: 'Attention à l’overflow au-delà de 2147483647.' },
        { kind: 'bullet', text: 'boolean : true ou false, pas 0 ou 1 comme en C.' },
        { kind: 'paragraph', text: 'À revoir : les cast implicites.' },
      ],
    });
    expect(display).toContain('2147483647');
    expect(checks.filter((item) => !item.ok)).toEqual([]);
  });

  it('lets the errors of the AI through, for the benchmark to sort them', async () => {
    const ai: AiProvider = {
      generateText: vi.fn(),
      generateStructured: vi.fn(() => Promise.reject(new AiQuotaError('minute'))),
    };
    await expect(
      benchCase('lib-a1').run({ ai, model: 'gemini-test' }, { inputTokens: 0, outputTokens: 0 }),
    ).rejects.toBeInstanceOf(AiQuotaError);
  });
});
