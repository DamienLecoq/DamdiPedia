import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import type { TestContext } from 'vitest';
import { AiQuotaError, isTransientAiError } from '../../src/ai/errors';

// What the evaluations share: the real Gemini's settings, and one way to make a call that skips
// instead of failing when the answer says nothing of the prompts (quota used up, Gemini busy).

export const apiKey = import.meta.env.GEMINI_API_KEY ?? '';
export const model = import.meta.env.GEMINI_MODEL ?? '';
/** Without the key or the model, the evaluations are skipped. */
export const noGemini = apiKey === '' || model === '';

/**
 * File that names the models whose quota of the day is used up, for the whole CI job
 * (GEMINI_QUOTA_FLAG): the later evaluations that ask them skip without calling, so as not to spend
 * what the app gets back next. In memory as well, for the calls of the same file. Each model has its
 * own quota: the few calls of the precise ones say nothing of the app's.
 */
const flag = import.meta.env.GEMINI_QUOTA_FLAG ?? '';
const spent = new Set<string>();

function quotaOfTheDaySpent(asked: string): boolean {
  if (flag !== '' && existsSync(flag)) {
    for (const name of readFileSync(flag, 'utf8').split('\n')) spent.add(name);
  }
  return spent.has(asked);
}

/** A minute, and a little more: the calls of the minute are back. */
const A_MINUTE_MS = 65_000;

/** Too many calls in the minute: this one is made again once the minute is over. */
async function patiently<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!(error instanceof AiQuotaError) || error.period !== 'minute') throw error;
    await new Promise((resolve) => setTimeout(resolve, A_MINUTE_MS));
    return call();
  }
}

/**
 * Runs one real call for the evaluation `what` ("du Bibliothécaire", "des liens"…). `asked`: who is
 * asked, when it is not the app's model.
 */
export async function real<T>(
  call: () => Promise<T>,
  skip: TestContext['skip'],
  what: string,
  asked = model,
): Promise<T> {
  if (quotaOfTheDaySpent(asked)) {
    console.warn(`::notice::Quota Gemini du jour déjà atteint : évaluation ${what} sautée.`);
    skip();
  }
  try {
    return await patiently(call);
  } catch (error) {
    if (error instanceof AiQuotaError && error.period === 'day') {
      spent.add(asked);
      if (flag !== '') appendFileSync(flag, `${asked}\n`);
      console.warn(
        `::notice::Quota Gemini du jour atteint (${asked}) : évaluation ${what} sautée, et les suivantes du même modèle aussi.`,
      );
      skip();
    }
    if (error instanceof AiQuotaError) {
      console.warn(`::notice::Quota Gemini de la minute atteint : évaluation ${what} sautée.`);
      skip();
    }
    // Busy even after the provider's new attempts: this says nothing of the prompt.
    if (isTransientAiError(error)) {
      console.warn(`::notice::Gemini surchargé : évaluation ${what} sautée.`);
      skip();
    }
    throw error;
  }
}
