import {
  CORRECTION_LIMITS,
  correctionAnswerSchema,
  isAiCorrected,
  sameWrittenAnswer,
  TRAINING_PHOTO_TYPES,
  type AiImage,
  type CorrectionAnswer,
  type ItemCorrection,
  type TrainingCorrectRequest,
  type TrainingCorrectResponse,
} from '@damdipedia/shared';
import { z } from 'zod';
import { askAi, shorten, type EntryAiDeps } from '../entry/ask';
import type { StoredTrainingItem, TrainingPhoto, TrainingToCorrect } from '../librarian/store';

/**
 * The correction by the AI (spec 6.6 point 5, 8.10; step 5 lot 3): the answers to the open
 * exercises of a training, typed or written on paper, corrected all together at the end, in one
 * call. The photos of the paper go with it; the AI reads them, then corrects as for a typed answer.
 * A typed answer that is the one expected is right without asking. Nothing is stored: the app keeps
 * the corrections (correct_training).
 */

export type TrainingCorrectErrorCode = 'not_found' | 'training_done' | 'bad_photo';

export class TrainingCorrectError extends Error {
  readonly code: TrainingCorrectErrorCode;

  constructor(code: TrainingCorrectErrorCode) {
    super(code);
    this.name = 'TrainingCorrectError';
    this.code = code;
  }
}

const KIND_NAMES: Record<string, string> = {
  open: 'Question ouverte',
  translation: 'Traduction',
  code: 'Code',
  reverse_explanation: 'Explication avec ses mots',
  handwriting: 'Écriture à la main',
};

const SYSTEM = `Tu es le Correcteur de DamdiPedia, le journal de bord personnel d'une seule personne. Elle vient de faire un entraînement : tu corriges ses réponses, toutes en une fois.

Pour chaque exercice (e1, e2…), compare sa réponse à la consigne, à la réponse modèle et à ce qui compte :
- correct : juste, même dite autrement (une autre traduction juste, un synonyme, une autre forme correcte, un code qui marche autrement).
- partial : presque. L'idée est là, avec une petite erreur (une particule, un accord, un oubli mineur).
- wrong : faux, hors sujet ou vide.
- La réponse modèle est un repère : sauf quand elle vient du corrigé de son document, c'est l'IA qui l'a écrite, et elle peut se tromper. Si elle te semble fausse, juge d'après la consigne et dis-le dans feedback.
- Sois juste : la ponctuation, les majuscules et les espaces ne comptent pas ; ne demande rien de plus que la consigne.
- feedback : une ou deux phrases, en la tutoyant : ce qui va, l'erreur et la bonne forme. Si une notion de sa base est donnée, nomme-la pour qu'elle sache quoi revoir. Pas de félicitations creuses.

Les réponses sur papier
- Elles sont sur les photos jointes, dans l'ordre : photo 1, photo 2… Elle a noté le numéro de chaque exercice à côté de sa réponse.
- read : recopie exactement ce qu'elle a écrit, dans l'écriture qu'elle a utilisée (kana, kanji, lettres), fautes comprises. Ne corrige rien en recopiant.
- photo : le numéro de la photo où tu l'as lue.
- Si tu ne trouves pas sa réponse, ou ne peux pas la lire : result not_found, et dis-le dans feedback.
- Écriture à la main : juge aussi la forme. Un caractère mal formé au point d'en devenir un autre est une erreur.
- Pour une réponse tapée : read vide, photo 0.

Rends une correction par exercice donné, pas plus.`;

/** The answer as stored: typed text, or written on paper. */
function answerOf(item: StoredTrainingItem): { paper: boolean; text: string } {
  const answer = item.answer ?? {};
  return {
    paper: answer.paper === true,
    text: typeof answer.text === 'string' ? answer.text.trim() : '',
  };
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** The answers waiting for the AI: answered, not corrected, of a format it corrects. */
export function waitingItems(training: TrainingToCorrect): StoredTrainingItem[] {
  return training.items.filter(
    (item) => item.result === null && item.answer !== null && isAiCorrected(item.kind),
  );
}

export interface CorrectionPrompt {
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  images: AiImage[];
  /** "e3" → the exercise at position 3. */
  exercises: Map<string, StoredTrainingItem>;
}

export function buildCorrectionPrompt(
  training: TrainingToCorrect,
  items: StoredTrainingItem[],
  photos: TrainingPhoto[],
): CorrectionPrompt {
  const exercises = new Map(items.map((item) => [`e${item.position}`, item]));
  const blocks = [...exercises].map(([ref, item]) => {
    const { paper, text } = answerOf(item);
    const lines = [
      `[${ref}] ${KIND_NAMES[item.kind] ?? item.kind}`,
      `Consigne : ${shorten(textOf(item.prompt.text), 1000)}`,
    ];
    const model = textOf(item.expected.answer);
    if (model) {
      const from =
        item.expected.answer_source === 'document'
          ? ' (du corrigé du document)'
          : item.expected.answer_source === 'ai'
            ? " (proposée par l'IA, le document n'a pas de corrigé)"
            : '';
      lines.push(`Réponse modèle${from} : ${shorten(model, 1000)}`);
    }
    if (item.rubric?.trim()) lines.push(`Ce qui compte : ${shorten(item.rubric, 1000)}`);
    const explanation = textOf(item.expected.explanation);
    if (explanation) lines.push(`Explication : ${shorten(explanation, 500)}`);
    if (item.citations.length > 0) {
      lines.push(
        `Notion de sa base : ${item.citations.map((citation) => `« ${citation.label} »`).join(', ')}`,
      );
    }
    lines.push(
      paper
        ? `Sa réponse : sur papier, numéro ${item.position}, à lire sur les photos.`
        : `Sa réponse : « ${shorten(text, 4000)} »`,
    );
    return lines.join('\n');
  });
  const parts = [`L'entraînement : « ${shorten(training.title, 200)} ».`, blocks.join('\n\n')];
  if (photos.length > 0) {
    parts.push(
      photos.length === 1
        ? 'Une photo de ses réponses sur papier est jointe.'
        : `${photos.length} photos de ses réponses sur papier sont jointes, dans l'ordre.`,
    );
  }
  return {
    system: SYSTEM,
    prompt: parts.join('\n\n'),
    schema: z.toJSONSchema(correctionAnswerSchema),
    images: photos.map((photo) => ({ mimeType: photo.mime, data: photo.data })),
    exercises,
  };
}

function correction(
  item: StoredTrainingItem,
  result: ItemCorrection['result'],
  feedback: string | null = null,
  read: string | null = null,
  fileId: string | null = null,
): ItemCorrection {
  return { item_id: item.id, result, feedback, read, file_id: fileId };
}

/**
 * What is kept of the AI's correction: one per exercise asked, the first given. A typed answer it
 * forgot makes a bad answer; an answer on paper it could not find counts as skipped.
 */
export function checkCorrection(
  answer: CorrectionAnswer,
  prompt: CorrectionPrompt,
  photos: TrainingPhoto[],
): ItemCorrection[] {
  const kept = new Map<string, ItemCorrection>();
  for (const given of answer.corrections) {
    const item = prompt.exercises.get(given.exercise.trim().toLowerCase());
    if (!item || kept.has(item.id)) continue;
    const { paper } = answerOf(item);
    const feedback = shorten(given.feedback, CORRECTION_LIMITS.feedback) || null;
    if (!paper) {
      const result = given.result === 'not_found' ? 'wrong' : given.result;
      kept.set(item.id, correction(item, result, feedback));
      continue;
    }
    const read = shorten(given.read, CORRECTION_LIMITS.read) || null;
    const photo = photos[given.photo - 1] ?? (photos.length === 1 ? photos[0] : undefined);
    kept.set(
      item.id,
      given.result === 'not_found'
        ? correction(item, 'skipped', feedback, read, null)
        : correction(item, given.result, feedback, read, photo?.id ?? null),
    );
  }
  const corrections: ItemCorrection[] = [];
  for (const item of prompt.exercises.values()) {
    const found = kept.get(item.id);
    if (found) corrections.push(found);
    else if (answerOf(item).paper) corrections.push(correction(item, 'skipped'));
    else throw new Error('A typed answer left without its correction');
  }
  return corrections;
}

async function readPhotos(
  deps: EntryAiDeps,
  trainingId: string,
  ids: string[],
): Promise<TrainingPhoto[]> {
  const photos = await Promise.all(
    [...new Set(ids)].map((id) => deps.store.trainingPhoto(trainingId, id)),
  );
  return photos.map((photo) => {
    if (!photo || !(TRAINING_PHOTO_TYPES as readonly string[]).includes(photo.mime)) {
      throw new TrainingCorrectError('bad_photo');
    }
    return photo;
  });
}

export async function correctTraining(
  deps: EntryAiDeps,
  request: TrainingCorrectRequest,
): Promise<TrainingCorrectResponse> {
  const training = await deps.store.trainingToCorrect(request.training_id);
  if (!training) throw new TrainingCorrectError('not_found');
  if (training.done) throw new TrainingCorrectError('training_done');

  const local: ItemCorrection[] = [];
  const asked: StoredTrainingItem[] = [];
  for (const item of waitingItems(training)) {
    const { paper, text } = answerOf(item);
    if (paper) {
      // Without a photo, an answer on paper cannot be read.
      if (request.photo_ids.length === 0) local.push(correction(item, 'skipped'));
      else asked.push(item);
    } else if (text === '') {
      local.push(correction(item, 'skipped'));
    } else if (sameWrittenAnswer(text, textOf(item.expected.answer))) {
      local.push(correction(item, 'correct'));
    } else {
      asked.push(item);
    }
  }

  let corrected: ItemCorrection[] = [];
  if (asked.length > 0) {
    const photos = asked.some((item) => answerOf(item).paper)
      ? await readPhotos(deps, training.id, request.photo_ids)
      : [];
    const prompt = buildCorrectionPrompt(training, asked, photos);
    corrected = await askAi(deps, 'training_correct', prompt, (data) =>
      checkCorrection(correctionAnswerSchema.parse(data), prompt, photos),
    );
  }
  const position = new Map(training.items.map((item) => [item.id, item.position]));
  return {
    corrections: [...local, ...corrected].sort(
      (a, b) => (position.get(a.item_id) ?? 0) - (position.get(b.item_id) ?? 0),
    ),
  };
}
