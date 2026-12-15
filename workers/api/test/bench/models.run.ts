import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AiProviderError, AiQuotaError, isTransientAiError } from '../../src/ai/errors';
import { createGeminiProvider } from '../../src/ai/gemini';
import { CASES, type Check, type Usage } from './cases';

// The model benchmark: every case on every model, one call after the other, so that each meets
// Gemini in the same moment. The calls of one model are spaced out to stay under its quota of the
// minute; a model whose quota of the day is used up is skipped for the rest of the run, and a later
// run with only that model (BENCH_MODELS) fills in what is missing. The results are written to
// BENCH_OUT after each call; `npm run bench:report` turns one or more of these files into a page.

const env = import.meta.env;
const apiKey = env.GEMINI_API_KEY ?? '';
const models = (env.BENCH_MODELS ?? '')
  .split(',')
  .map((model) => model.trim())
  .filter((model) => model !== '');
const only = (env.BENCH_CASES ?? '')
  .split(',')
  .map((id) => id.trim())
  .filter((id) => id !== '');
const repeats = Math.max(1, Number(env.BENCH_REPEATS ?? '1') || 1);
/** 13 s between two calls of one model: under 5 a minute, the smallest free quota. */
const spacing = Number(env.BENCH_SPACING_MS ?? '13000') || 13000;
const out = env.BENCH_OUT ?? 'bench-results.json';

export type Status = 'ok' | 'invalid' | 'busy' | 'quota_day' | 'quota_minute' | 'error';

export interface BenchResult {
  model: string;
  case: string;
  repeat: number;
  status: Status;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  checks: Check[];
  display: string;
  error: string | null;
  at: string;
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorStatus(error: unknown): Status {
  if (error instanceof AiQuotaError) return error.period === 'day' ? 'quota_day' : 'quota_minute';
  if (isTransientAiError(error)) return 'busy';
  if (error instanceof AiProviderError) return 'error';
  // Anything else: the answer came, but the app could not use it.
  return 'invalid';
}

describe.skipIf(apiKey === '' || models.length === 0)('Model benchmark, real Gemini', () => {
  it('runs every case on every model', async () => {
    const cases = only.length > 0 ? CASES.filter((item) => only.includes(item.id)) : CASES;
    expect(cases.length).toBeGreaterThan(0);
    const results: BenchResult[] = [];
    const lastCall = new Map<string, number>();
    const daySpent = new Set<string>();
    const save = () =>
      writeFileSync(
        out,
        JSON.stringify({ models, cases: cases.map((item) => item.id), repeats, results }, null, 2),
      );

    async function attempt(model: string, item: (typeof cases)[number], repeat: number) {
      const since = Date.now() - (lastCall.get(model) ?? 0);
      if (since < spacing) await wait(spacing - since);
      lastCall.set(model, Date.now());
      const usage: Usage = { inputTokens: 0, outputTokens: 0 };
      // No new attempt after an overload: each one counts in the quota of the day, and the 20 calls
      // of the smallest free quotas went on three attempts per case.
      const ai = createGeminiProvider({ apiKey, model, retryDelays: [] });
      const start = Date.now();
      const base = { model, case: item.id, repeat, at: new Date().toISOString() };
      try {
        const outcome = await item.run({ ai, model }, usage);
        return {
          ...base,
          status: 'ok' as const,
          ms: Date.now() - start,
          ...usage,
          checks: outcome.checks,
          display: outcome.display,
          error: null,
        };
      } catch (error) {
        return {
          ...base,
          status: errorStatus(error),
          ms: Date.now() - start,
          ...usage,
          checks: [],
          display: '',
          error:
            error instanceof Error
              ? `${error.name}: ${error.message}`.slice(0, 300)
              : String(error),
        };
      }
    }

    for (let repeat = 1; repeat <= repeats; repeat += 1) {
      for (const item of cases) {
        for (const model of models) {
          if (daySpent.has(model)) continue;
          let result: BenchResult = await attempt(model, item, repeat);
          if (result.status === 'quota_minute') {
            // Once more, a minute later: the quota of the minute says nothing of the model.
            await wait(65_000);
            result = await attempt(model, item, repeat);
          }
          if (result.status === 'quota_day') {
            daySpent.add(model);
            console.warn(
              `::notice::Quota du jour atteint pour ${model} : ses cas suivants attendront.`,
            );
          }
          const passed = result.checks.filter((entry) => entry.ok).length;
          console.log(
            `${model} · ${item.id} #${repeat} : ${result.status}, ${(result.ms / 1000).toFixed(1)} s` +
              (result.status === 'ok'
                ? `, ${passed}/${result.checks.length}`
                : ` (${result.error})`),
          );
          results.push(result);
          save();
        }
      }
    }
    save();
  });
});
