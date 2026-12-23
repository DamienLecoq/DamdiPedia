import {
  docBlocks,
  normalizeWords,
  typeContentsAnswerSchema,
  type TypeContentsRequest,
  type TypeContentsResponse,
  setupProposalAnswerSchema,
  setupQuestionsAnswerSchema,
  type AiProvider,
  type GenerateStructuredResult,
  type SetupProposal,
  type SetupProposalRequest,
  type SetupQuestionsRequest,
  type SetupQuestionsResponse,
} from '@damdipedia/shared';
import type { LibrarianStore } from '../librarian/store';
import { profileSection } from '../profile';
import { logUsage } from '../usage';
import { checkBlocks, checkFields, checkProposal, checkQuestions } from './check';
import {
  buildContentsPrompt,
  buildProposalPrompt,
  buildQuestionsPrompt,
  type SetupPrompt,
} from './prompt';

/**
 * Guided creation of a space (spec 6.2), two calls to the AI: the questions, then the proposal.
 * Nothing is written but the usage log: the app creates what the user keeps.
 */

/** The type asked for is not one of the user's own (or no longer exists). */
export class TypeNotFoundError extends Error {
  constructor() {
    super('not_found');
    this.name = 'TypeNotFoundError';
  }
}

/** The AI answered something that does not hold, even after the checks. */
export class SetupError extends Error {
  readonly code = 'bad_answer';

  constructor() {
    super('bad_answer');
    this.name = 'SetupError';
  }
}

export interface SetupDeps {
  ai: AiProvider;
  store: Pick<LibrarianStore, 'listSpaces' | 'listTypes' | 'logUsage' | 'getProfile'>;
  /** The configured model, logged when the call fails before answering. */
  model: string;
}

/** One call, logged; `read` turns the answer into what the app gets, or throws. */
async function ask<T>(
  deps: SetupDeps,
  feature: string,
  prompt: SetupPrompt,
  read: (data: unknown) => T,
): Promise<T> {
  const profile = await deps.store.getProfile();
  let result: GenerateStructuredResult;
  try {
    result = await deps.ai.generateStructured({
      system: prompt.system,
      prompt: [...profileSection(profile), prompt.prompt].join('\n\n'),
      schema: prompt.schema,
    });
  } catch (error) {
    await logUsage(deps.store, {
      feature,
      model: deps.model,
      inputTokens: 0,
      outputTokens: 0,
      ok: false,
    });
    throw error;
  }

  let answer: { value: T } | null;
  try {
    answer = { value: read(result.data) };
  } catch {
    answer = null;
  }
  await logUsage(deps.store, {
    feature,
    model: result.model,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    ok: answer !== null,
  });
  if (answer === null) throw new SetupError();
  return answer.value;
}

export function askSetupQuestions(
  deps: SetupDeps,
  request: SetupQuestionsRequest,
): Promise<SetupQuestionsResponse> {
  return ask(deps, 'space_questions', buildQuestionsPrompt(request), (data) =>
    checkQuestions(setupQuestionsAnswerSchema.parse(data)),
  );
}

export async function proposeSetup(
  deps: SetupDeps,
  request: SetupProposalRequest,
): Promise<SetupProposal> {
  const [spaces, types] = await Promise.all([deps.store.listSpaces(), deps.store.listTypes()]);
  const prompt = buildProposalPrompt(request, { spaces, types });
  return ask(deps, 'space_proposal', prompt, (data) =>
    checkProposal({
      answer: setupProposalAnswerSchema.parse(data),
      types,
      refs: prompt.refs,
      spaceName: request.name,
    }),
  );
}

/**
 * "Proposer" in the type editor (spec 10.4): what a type made already lacks, fields and blocks of
 * its template together. A field or a block it has already is not proposed again.
 */
export async function proposeTypeContents(
  deps: SetupDeps,
  request: TypeContentsRequest,
): Promise<TypeContentsResponse> {
  const [spaces, types] = await Promise.all([deps.store.listSpaces(), deps.store.listTypes()]);
  const type = types.find((candidate) => candidate.id === request.type_id);
  if (!type) throw new TypeNotFoundError();
  const prompt = buildContentsPrompt(type, { spaces, types });
  const titles = new Set(
    docBlocks(type.template).map((block) => normalizeWords(block.config.title)),
  );
  return ask(deps, 'type_contents', prompt, (data) => {
    const answer = typeContentsAnswerSchema.parse(data);
    const target = (text: string | null) => {
      const id = prompt.refs.get((text ?? '').trim());
      return id && types.some((candidate) => candidate.id === id) ? id : undefined;
    };
    return {
      fields: checkFields(answer.fields, target, type.fields),
      blocks: checkBlocks(answer.blocks).filter(
        (block) => !titles.has(normalizeWords(block.config.title)),
      ),
    };
  });
}
