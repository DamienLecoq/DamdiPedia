import {
  EXTRACT_PAGES_MAX,
  EXTRACTED_KINDS,
  TRAINING_LIMITS,
  trainingExtractAnswerSchema,
  type NewTrainingItem,
  type TrainingExtractAnswer,
  type TrainingGenerateRequest,
  type TrainingGenerateResponse,
} from '@damdipedia/shared';
import { z } from 'zod';
import { askAi, EntryAiError, shorten, type EntryAiDeps } from '../entry/ask';
import { describeNow } from '../librarian/context';
import type {
  ContextSpace,
  PastExercise,
  StoredEntry,
  StoredPage,
  StoredSkillItem,
} from '../librarian/store';
import { profileSection } from '../profile';
import { RESULT_WORDS, sameText, titleOf } from './generate';

/**
 * A training taken from a document of exercises (spec 6.6, step 5 lot 4): a PDF imported on an
 * entry, maybe from one page to another. The AI copies its exercises in the document's words, one
 * per question, with its number and its page, picks the form of each (multiple choice questions,
 * open questions, translations…) and takes the answer of the document's key when there is one;
 * when there is none, it writes the answer, and the training says so. The exercises not done yet
 * come first. Nothing is stored: the app starts the training with what is kept.
 */

/** What is read of a page, and of all of them. */
const PAGE_CHARS = 6000;
const PAGES_CHARS = 100_000;
/** Pages outside the range read only for the key, at most. */
const KEY_PAGES = 8;
const ALL_PAGES = 200;
const PAST_READ = 40;
const LABEL_CHARS = 60;

/** A page that may hold the key of the exercises: « Corrigé », « Solutions », « 解答 »… */
const KEY_WORDS = /corrig|solution|réponses|answers?\b|answer key|解答|答え|こたえ/i;

export interface ExtractContext {
  now: string;
  profile: string;
  request: TrainingGenerateRequest;
  space: ContextSpace | null;
  entry: StoredEntry;
  fileId: string;
  fileName: string;
  /** The pages whose exercises are taken. */
  pages: StoredPage[];
  /** Other pages of the document that look like its key. */
  keyPages: StoredPage[];
  items: StoredSkillItem[];
  past: PastExercise[];
}

export interface ExtractPrompt {
  system: string;
  prompt: string;
  /** "i1" → a thing to know. */
  items: Map<string, StoredSkillItem>;
  schema: Record<string, unknown>;
}

const SYSTEM = `Tu es le Prof de DamdiPedia, le journal de bord personnel d'une seule personne. Elle a importé un document d'exercices (une fiche, un manuel, un sujet) et veut s'entraîner avec ses exercices, dans l'app.

Ton travail : recopier les exercices du document, pas en inventer.
- Un exercice par question à laquelle elle doit répondre. Si un exercice a plusieurs questions (a, b, c… ou plusieurs phrases à traduire), fais-en un par question, et répète la consigne commune dans chacun.
- prompt : la consigne et la question, avec les mots du document, dans sa langue. Garde les retours à la ligne utiles. Ne recopie pas les choix d'un QCM dans prompt.
- label : son numéro dans le document, comme il l'écrit (« Exercice 2 b », « Q3 », « 1. »). S'il n'en a pas, donne un numéro court qui le situe.
- page : le numéro de la page où il se trouve (celui donné dans [p…]).
- kind : la forme de réponse qui lui va. mcq quand le document donne des choix (choices : les choix recopiés, sans leur lettre). translation pour traduire. handwriting pour écrire des caractères à la main (kana, kanji). code pour écrire du code. reverse_explanation pour expliquer une notion avec ses mots. open pour tout le reste (une question, une phrase à compléter, à transformer, à relier).
- Laisse de côté ce qui ne se fait pas dans l'app : un exercice qui demande une image, un schéma ou un son absent du texte, une écoute, un travail à deux.
- Garde l'ordre du document.

Les réponses
- Si le document a un corrigé (à la fin, à côté des questions, ou dans les pages du corrigé données à part) : answer est la réponse du corrigé, recopiée, et from_key : true.
- Sinon : écris toi-même la réponse juste, courte, et from_key : false. Ne fais jamais passer ta réponse pour celle du corrigé.
- QCM : answer est le texte exact du bon choix, recopié de choices.
- rubric : ce qui compte pour juger sa réponse, et les autres réponses acceptées.
- explanation : une phrase courte qui aide à retenir ; vide si tu n'as rien d'utile à dire.

L'entraînement
- Elle a déjà fait certains de ces exercices : mets d'abord ceux qu'elle n'a pas encore faits, puis ceux qu'elle a ratés, et ceux qu'elle a réussis à la fin.
- targets : les références (i1, i2…) des choses à savoir que l'exercice travaille, souvent une ; une liste vide si aucune ne convient.
- title : un titre court pour l'entraînement, d'après le document.
- S'il n'y a aucun exercice dans ces pages, rends une liste vide : n'en invente pas.`;

// Reading the document --------------------------------------------------------------------------

/** The text of a page or an exercise, its lines kept: an exercise often stands on several. */
export function keepLines(text: string, length: number): string {
  const flat = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
}

export async function loadExtractContext(
  deps: EntryAiDeps,
  request: TrainingGenerateRequest,
): Promise<ExtractContext> {
  const { store } = deps;
  const fileId = request.file_id ?? '';
  const entry = await store.getEntry(request.entry_id ?? '');
  if (
    !entry ||
    entry.deleted_at !== null ||
    entry.system_kind === 'training' ||
    entry.system_kind === 'skill'
  ) {
    throw new EntryAiError('not_found');
  }
  const from = request.page_from ?? null;
  const to = request.page_to ?? null;
  const ranged = from !== null || to !== null;
  const [file, whole, items, past, spaces, profile] = await Promise.all([
    store.entryFilePages(entry.id, fileId, { from, to, limit: EXTRACT_PAGES_MAX }),
    // The key is often at the end of the document, outside the pages chosen.
    ranged
      ? store.entryFilePages(entry.id, fileId, { from: null, to: null, limit: ALL_PAGES })
      : Promise.resolve(null),
    store.entryItems(entry.id),
    store.pastExercises([entry.id], PAST_READ),
    store.listSpaces(),
    store.getProfile(),
  ]);
  if (!file) throw new EntryAiError('not_found');
  if (file.pages.length === 0) throw new EntryAiError('no_exercises');
  const read = new Set(file.pages.map((page) => page.page));
  const keyPages = (whole?.pages ?? [])
    .filter((page) => !read.has(page.page) && KEY_WORDS.test(page.text))
    .slice(-KEY_PAGES);
  return {
    now: request.now,
    profile,
    request,
    space: spaces.find((one) => one.id === request.space_id) ?? null,
    entry,
    fileId,
    fileName: file.name,
    pages: file.pages,
    keyPages,
    items,
    past,
  };
}

// The prompt ------------------------------------------------------------------------------------

function pageBlocks(pages: StoredPage[], budget: { chars: number }): string[] {
  const blocks: string[] = [];
  for (const page of pages) {
    if (budget.chars <= 0) break;
    const text = keepLines(page.text, Math.min(PAGE_CHARS, budget.chars));
    budget.chars -= text.length;
    blocks.push(`[p${page.page}]\n<<<\n${text}\n>>>`);
  }
  return blocks;
}

export function buildExtractPrompt(context: ExtractContext): ExtractPrompt {
  const { request, entry } = context;
  const items = new Map<string, StoredSkillItem>();
  context.items.forEach((item, index) => items.set(`i${index + 1}`, item));

  const where = context.space ? ` (espace : « ${context.space.name} »)` : '';
  const lines = [
    `Nous sommes le ${describeNow(context.now)}.`,
    ...profileSection(context.profile),
    `Le document : « ${context.fileName} », importé sur sa fiche « ${titleOf(entry.title)} » (${entry.type_name})${where}.`,
  ];
  lines.push(
    items.size > 0
      ? `Ses choses à savoir :\n${[...items]
          .map(([ref, item]) => `- ${ref} : « ${item.label} »${item.done ? ' (cochée)' : ''}`)
          .join('\n')}`
      : 'Ses choses à savoir : (aucune notée)',
  );

  const budget = { chars: PAGES_CHARS };
  lines.push(
    `Les pages dont tu prends les exercices :\n${pageBlocks(context.pages, budget).join('\n')}`,
  );
  if (context.keyPages.length > 0) {
    lines.push(
      `D'autres pages du document, qui semblent contenir le corrigé (n'en prends pas les exercices) :\n${pageBlocks(context.keyPages, budget).join('\n')}`,
    );
  }

  if (context.past.length > 0) {
    lines.push(
      `Les exercices de ce document qu'elle a déjà faits, le plus récent d'abord :\n${context.past
        .map(
          (past) =>
            `- « ${shorten(past.prompt, 200)} » : ${RESULT_WORDS[past.result] ?? past.result}`,
        )
        .join('\n')}`,
    );
  }

  lines.push(
    `Sa demande : ${request.count} exercice${request.count > 1 ? 's' : ''} au plus${
      request.request ? `\nSa demande libre : « ${request.request} »` : ''
    }`,
  );

  return {
    system: SYSTEM,
    prompt: lines.join('\n\n'),
    items,
    schema: z.toJSONSchema(trainingExtractAnswerSchema),
  };
}

// The answer ------------------------------------------------------------------------------------

/** « b », « b) », « (b) », « B. »: the letter of a choice, when the AI gives it for the answer. */
function letterChoice(answer: string, count: number): number {
  const match = /^\(?([a-e])[).]?$/i.exec(answer.trim());
  if (!match?.[1]) return -1;
  const index = match[1].toLowerCase().charCodeAt(0) - 'a'.charCodeAt(0);
  return index < count ? index : -1;
}

/** Done before: 0 not yet, 1 missed, 2 done right. The exercises not done yet come first. */
function doneRank(text: string, past: Map<string, string>): number {
  const result = past.get(sameText(text));
  if (result === undefined) return 0;
  return result === 'correct' ? 2 : 1;
}

/**
 * What is kept of the exercises the AI took: forms allowed, each once, the not done first, `count`
 * at most. A question without its right choice among 2 to 5 is dropped, so is an exercise without
 * its answer. The choices keep the document's order: its key may name them by their letter. An
 * exercise cites its page of the document. Nothing left is null: the pages hold no exercise.
 */
export function checkExtract(
  answer: TrainingExtractAnswer,
  prompt: ExtractPrompt,
  context: ExtractContext,
): TrainingGenerateResponse | null {
  const { request } = context;
  const exercisePages = new Set(context.pages.map((page) => page.page));
  const past = new Map<string, string>();
  // The latest result first: an exercise done again counts as the last time.
  for (const one of [...context.past].reverse()) past.set(sameText(one.prompt), one.result);
  const seen = new Set<string>();
  const kept: NewTrainingItem[] = [];

  for (const exercise of answer.exercises) {
    if (!(EXTRACTED_KINDS as readonly string[]).includes(exercise.kind)) continue;
    const text = keepLines(exercise.prompt, TRAINING_LIMITS.prompt);
    const answerText = shorten(exercise.answer, TRAINING_LIMITS.answer);
    const key = `${exercise.label}:${sameText(text)}`;
    if (text === '' || answerText === '' || seen.has(key)) continue;

    const targets = [
      ...new Set(
        exercise.targets.flatMap((ref) => {
          const item = prompt.items.get(ref.trim());
          return item ? [item.id] : [];
        }),
      ),
    ];
    // A page the AI made up, or one of the key: the exercise cites the document alone.
    const page = exercisePages.has(exercise.page) ? exercise.page : null;
    const citations = [
      page !== null
        ? {
            entry_id: context.entry.id,
            label: `${context.fileName}, p. ${page}`,
            file_id: context.fileId,
            page,
          }
        : { entry_id: context.entry.id, label: context.fileName, file_id: context.fileId },
    ];
    const label = shorten(exercise.label, LABEL_CHARS);
    const explanation = shorten(exercise.explanation, TRAINING_LIMITS.explanation);
    const answerSource = exercise.from_key ? ('document' as const) : ('ai' as const);
    const shown = { text, ...(label ? { label } : {}) };

    let item: NewTrainingItem;
    if (exercise.kind === 'mcq') {
      const choices = [
        ...new Map(
          exercise.choices
            .map((choice) => shorten(choice, TRAINING_LIMITS.choice))
            .filter((choice) => choice !== '')
            .map((choice) => [sameText(choice), choice] as const),
        ).values(),
      ];
      if (choices.length < 2 || choices.length > TRAINING_LIMITS.choices) continue;
      let right = choices.findIndex((choice) => sameText(choice) === sameText(answerText));
      if (right === -1) right = letterChoice(answerText, choices.length);
      if (right === -1) continue;
      item = {
        kind: 'mcq',
        prompt: { ...shown, choices },
        expected: {
          choice: right,
          answer_source: answerSource,
          ...(explanation ? { explanation } : {}),
        },
        targets,
        citations,
      };
    } else {
      const rubric = shorten(exercise.rubric, TRAINING_LIMITS.rubric);
      item = {
        kind: exercise.kind,
        prompt: shown,
        expected: {
          answer: answerText,
          answer_source: answerSource,
          ...(explanation ? { explanation } : {}),
        },
        rubric: rubric || null,
        targets,
        citations,
      };
    }
    seen.add(key);
    kept.push(item);
  }
  if (kept.length === 0) return null;

  // The exercises not done yet first, then those missed, then those done right; the document's
  // order within each.
  const items = kept
    .map((item, index) => ({ item, index, rank: doneRank(item.prompt.text, past) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, request.count)
    .map(({ item }) => item);
  const title =
    shorten(answer.title, TRAINING_LIMITS.title) ||
    shorten(`Exercices : ${context.fileName}`, TRAINING_LIMITS.title);
  return { title, knowledge: 'base', items };
}

export async function extractTraining(
  deps: EntryAiDeps,
  request: TrainingGenerateRequest,
): Promise<TrainingGenerateResponse> {
  const context = await loadExtractContext(deps, request);
  const prompt = buildExtractPrompt(context);
  const training = await askAi(deps, 'training', prompt, (data) =>
    checkExtract(trainingExtractAnswerSchema.parse(data), prompt, context),
  );
  if (!training) throw new EntryAiError('no_exercises');
  return training;
}
