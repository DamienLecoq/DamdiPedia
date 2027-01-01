import {
  formatClock,
  LEVEL_NAMES,
  lineAbout,
  readSkillLevel,
  TRAINING_LIMITS,
  trainingAnswerSchema,
  type AiTrainingKind,
  type NewTrainingItem,
  type SaidLine,
  type TrainingAnswer,
  type TrainingCitation,
  type TrainingDifficulty,
  type TrainingGenerateRequest,
  type TrainingGenerateResponse,
  type TrainingKnowledge,
} from '@damdipedia/shared';
import { z } from 'zod';
import { describeFields } from '../base/describe';
import { momentsOf } from '../coach/moments';
import { askAi, EntryAiError, shorten, type EntryAiDeps } from '../entry/ask';
import { dayAndMonth, describeNow } from '../librarian/context';
import type {
  ContextSpace,
  PastExercise,
  StoredEntry,
  StoredItemResource,
  StoredLink,
  StoredSkillItem,
  TranscriptWithSegments,
} from '../librarian/store';
import { profileSection } from '../profile';
import { extractTraining } from './extract';

/**
 * A training written by the AI (spec 6.6 and 8.10, step 5 lots 2 and 3), in one call. Mode `base`
 * for multiple choice questions, flashcards and the open exercises (translations, open questions,
 * code, explanations, writing by hand, corrected by the AI at the end with their rubric): the
 * exercises use only what the base holds (the notes
 * of the skill or the entry, the lessons, transcripts and pages that teach its things to know, the
 * sessions linked to it), and cite it. Mode `base_general` for practical challenges, and when the
 * base teaches nothing, only names the things to know: what comes from general knowledge is
 * labelled. Nothing is stored: the app starts the training with what is kept.
 */

/** What is read of the base, at most: a passage, and all of them. */
const PASSAGE_CHARS = 1500;
const PASSAGES_CHARS = 24_000;
const MAX_PASSAGES = 40;
/** A lesson (its notes and its transcripts) takes at most this share of the passages. */
const LESSON_CHARS = 6000;
/** A moment of a recording, under a minute: the sentence that answers is looked for in there. */
const MOMENT_CHARS = 600;
const SEGMENTS_READ = 1500;
const PAGES_READ = 40;
const NOTES_CHARS = 2000;
const LINK_CHARS = 300;
const LINKS_READ = 8;
const PAST_READ = 20;

/** A passage of the base the AI may cite, by a short reference (« s1 »). */
export interface Passage {
  ref: string;
  citation: TrainingCitation;
  text: string;
  /** For a moment of a recording: what it is a moment of, and its lines. */
  said?: { name: string; lines: readonly SaidLine[] };
}

export interface TrainingContext {
  now: string;
  profile: string;
  request: TrainingGenerateRequest;
  space: ContextSpace | null;
  /** The skill aimed at, or the entry. */
  skill: StoredEntry | null;
  entry: StoredEntry | null;
  /** The things to know aimed at, in their order: those of the skill, or those the entry teaches. */
  items: StoredSkillItem[];
  passages: Passage[];
  /** Does a passage teach something (notes, a lesson, a page)? The sessions only say what was done. */
  taught: boolean;
  past: PastExercise[];
}

export interface TrainingPrompt {
  system: string;
  prompt: string;
  /** "i1" → a thing to know. */
  items: Map<string, StoredSkillItem>;
  /** "s1" → a passage. */
  passages: Map<string, Passage>;
  knowledge: TrainingKnowledge;
  /** Cards or questions on things to know the base only names: see NAMES_ONLY. */
  namesOnly: boolean;
  schema: Record<string, unknown>;
}

const FORMAT_RULES: Record<AiTrainingKind, string> = {
  mcq: `Le format : des QCM.
- prompt : la question, claire, sur une seule notion.
- choices : 3 ou 4 choix courts et plausibles, un seul juste, sans « toutes les réponses ».
- answer : le texte exact du bon choix, recopié de choices.
- explanation : ce qu'un passage dit de la bonne réponse, en une phrase ; une chaîne vide si aucun n'en dit plus.`,
  flashcard: `Le format : des flashcards, recto verso. Elle lit le recto, cherche, retourne la carte et dit elle-même si elle savait.
- prompt : le recto, court (un mot, une notion, une question brève).
- choices : une liste vide.
- answer : le verso, court.
- explanation : ce qu'un passage ajoute à la réponse (un exemple, une précision), en une phrase ; une chaîne vide si aucun n'ajoute rien.`,
  practical: `Le format : des défis pratiques. Elle les fait hors de l'app (avec son instrument, son logiciel…), puis dit elle-même si c'est réussi : Réussi, Presque ou Pas encore.
- prompt : ce qu'il faut faire, concret et mesurable (un tempo, un nombre de répétitions, un résultat visible), faisable en 5 à 30 minutes.
- choices : une liste vide.
- answer : à quoi elle verra que c'est réussi, en une phrase.
- explanation : un conseil pour s'y prendre, en une phrase.`,
  open: `Le format : des questions ouvertes. Elle répond en quelques phrases ; l'IA corrigera à la fin.
- prompt : une question précise, qui appelle une réponse de une à cinq phrases.
- choices : une liste vide.
- answer : une réponse modèle, courte.
- rubric : les points qui doivent y être pour que ce soit juste, et ce qui la rend presque juste.
- explanation : ce qu'il faut retenir, en une phrase.`,
  translation: `Le format : des phrases à traduire. Elle peut répondre au clavier ou à la main sur papier ; l'IA corrigera à la fin.
- prompt : toujours « Traduis : » suivi de la phrase ou du mot à traduire, et rien d'autre.
- Le sens : la phrase à traduire est en français, la réponse dans la langue qu'elle apprend. Jamais l'inverse, sauf si sa demande libre le dit.
- Une phrase ou un mot qui a un sens, jamais une particule ou un caractère seul.
- Jamais une question (« Quel est… ? », « Comment s'appelle… ? ») : c'est une traduction, pas une question de cours.
- La phrase n'utilise que le vocabulaire et la grammaire de sa base. Si sa base ne contient que des caractères (un tableau de kana) ou peu de phrases, fais traduire des mots courts ou de petites phrases écrits avec ces caractères et les mots qui y figurent.
- choices : une liste vide.
- answer : la traduction attendue, dans l'écriture de sa base (en japonais : kana, et kanji seulement s'ils y sont).
- rubric : ce qui doit être juste (le mot, la particule, la forme du verbe…) et les autres traductions acceptées.
- explanation : la notion travaillée, en une phrase.`,
  code: `Le format : du code à écrire. Elle l'écrit au clavier ; l'IA corrigera à la fin.
- prompt : une tâche courte et précise, avec le langage ou l'outil de sa base (pour des Blueprints : décris les nœuds et leurs liens en texte).
- choices : une liste vide.
- answer : une solution modèle, courte.
- rubric : ce qui doit marcher, et les autres façons acceptées.
- explanation : la notion travaillée, en une phrase.`,
  reverse_explanation: `Le format : l'explication inverse. Elle explique une notion avec ses mots, comme à quelqu'un qui débute ; l'IA corrigera à la fin.
- prompt : « Explique avec tes mots : » suivi d'une notion de sa base.
- choices : une liste vide.
- answer : les points clés d'une bonne explication.
- rubric : ce qui doit y être pour que ce soit juste, ce qui la rend presque juste (un point manquant, une confusion).
- explanation : un exemple qui l'illustre, en une phrase.`,
  handwriting: `Le format : l'écriture à la main. Elle écrit sur papier, puis prend sa feuille en photo ; l'IA lira la photo et corrigera à la fin.
- prompt : ce qu'il faut écrire, court (un caractère, un mot, une phrase courte) : « Écris en hiragana : sakura ».
- Pour une langue : seulement des caractères et des mots de sa base.
- choices : une liste vide.
- answer : exactement ce qu'il faut écrire.
- rubric : les variantes acceptées, et les erreurs de forme à surveiller.
- explanation : un repère pour bien l'écrire, en une phrase.`,
};

const DIFFICULTY_RULES: Record<TrainingDifficulty, string> = {
  easy: 'facile : une notion à la fois, des questions directes, pour prendre confiance.',
  medium: 'moyenne : des notions à appliquer, parfois deux ensemble.',
  hard: 'difficile : combiner plusieurs notions, des pièges plausibles, des cas moins fréquents.',
};

/**
 * When the base only names the things to know, the AI has little to ask about: with free rein, it
 * asked what comes before し in the list, what け looks like, where the fingers of a chord go, and
 * got it wrong (measured on 2026-12-31). What stays right is a thing and what it means, one way or
 * the other: the difficulty chooses which. The examples are followed better than the bans.
 */
const NAMES_ONLY = `

Des noms seulement
Sa base donne le nom de ses choses à savoir, sans rien en dire. Chaque exercice associe donc une chose et ce qu'elle veut dire, en dix mots au plus, sans rien ajouter. Par exemple :
- un signe et sa lecture : « Ω » et « la lettre oméga » ;
- un mot ou un sigle et ce qu'il désigne : « HTTP » et « le protocole des pages web » ;
- un geste ou une technique et ce à quoi il sert : « gainage » et « renforcer les abdominaux ».
Jamais comment la chose se fait (une position, un doigté, des étapes), à quoi elle ressemble, ce qui la distingue d'une autre, un piège ni une astuce : sa base ne le dit pas, et tu te tromperais.
explanation : toujours une chaîne vide.`;
/** The other choices are taken from the list too: written freely, they came with invented questions. */
const NAMES_ONLY_CHOICES = `
prompt : la chose, ou ce qu'elle veut dire, comme dans ces exemples ; jamais une description plus savante.
choices : la bonne réponse, et ce que veulent dire d'autres choses de sa base (ou leurs noms, si c'est la chose qu'on cherche) : pour « Ω », « la lettre oméga », « la lettre sigma » et « la lettre delta ».`;
const NAMES_ONLY_DIFFICULTY: Record<TrainingDifficulty, string> = {
  easy: 'facile : donne la chose, demande ce qu’elle veut dire.',
  medium:
    'moyenne : une fois sur deux, donne la chose et demande ce qu’elle veut dire ; l’autre fois, l’inverse.',
  hard: 'difficile : donne ce que la chose veut dire, demande la chose.',
};

function systemPrompt(
  format: AiTrainingKind,
  knowledge: TrainingKnowledge,
  namesOnly: boolean,
): string {
  const base =
    knowledge === 'base'
      ? `Ce que tu peux utiliser : sa base seulement (mode base)
- Chaque exercice porte sur ce que disent les passages de sa base (s1, s2…) ou sur ses choses à savoir. N'utilise rien d'autre : un exercice sur une notion absente de sa base est une erreur.
- sources : les passages sur lesquels il s'appuie, au moins un. general : false.`
      : `Ce que tu peux utiliser : sa base, et ta connaissance générale (mode base_general)
- Pars de sa base (ses choses à savoir, les passages s1, s2… s'il y en a) et complète avec ce que tu sais du thème.
- sources : les passages de sa base sur lesquels il s'appuie, s'il y en a. general : true dès que l'exercice vient de ta connaissance générale.`;
  return `Tu es le Prof de DamdiPedia, le journal de bord personnel d'une seule personne. Elle te demande un entraînement : une série d'exercices sur ce qu'elle apprend, pour progresser.

${FORMAT_RULES[format]}

${base}${namesOnly ? NAMES_ONLY : ''}${namesOnly && format === 'mcq' ? NAMES_ONLY_CHOICES : ''}

L'entraînement
- Chaque réponse est exacte : elle l'apprendra telle quelle. N'invente ni mot, ni règle, ni ressemblance ; au moindre doute, écris un autre exercice.
- Vise d'abord ses choses à savoir pas encore cochées, puis révise les autres. targets : les références (i1, i2…) des choses à savoir que l'exercice travaille, souvent une ; une liste vide si aucune ne convient.
- Jamais de question ni d'explication sur la place d'une chose dans une liste, sur ce qui vient avant ou après elle, ni sur leur nombre, sauf si un passage le dit.
- Ne recopie pas ses derniers exercices ; reviens sur les notions de ceux qu'elle a ratés, autrement.
- Chaque question se comprend seule et ne contient pas sa réponse. Elle ne parle ni des références (i1, s2…), ni de la liste, ni de ce qui est coché, raté ou à revoir.
- Chaque exercice est du format demandé, même si un autre irait mieux au sujet.
- Des exercices tous différents, dans un ordre qui monte doucement.
- Si elle a fait une demande libre, suis-la, dans le format demandé.
- title : un titre court pour l'entraînement.
- En français, en la tutoyant (sauf ce qui s'écrit dans la langue apprise).`;
}

// Reading the base ------------------------------------------------------------------------------

/** Gathers passages until the budget is spent: each one shortened, each place once. */
class Passages {
  readonly list: Passage[] = [];
  private chars = 0;
  private readonly seen = new Set<string>();

  add(
    citation: TrainingCitation,
    text: string,
    limit = PASSAGE_CHARS,
    said?: Passage['said'],
  ): boolean {
    const flat = shorten(text, limit);
    if (flat === '' || this.list.length >= MAX_PASSAGES || this.chars >= PASSAGES_CHARS) {
      return false;
    }
    const key = [
      citation.entry_id,
      citation.file_id,
      citation.page,
      citation.transcript_id,
      citation.start_s,
    ].join(':');
    if (this.seen.has(key)) return true;
    this.seen.add(key);
    this.list.push({
      ref: `s${this.list.length + 1}`,
      citation,
      text: flat,
      ...(said ? { said } : {}),
    });
    this.chars += flat.length;
    return true;
  }
}

export function titleOf(text: string): string {
  return shorten(text, 120) || 'Sans titre';
}

function momentLabel(name: string, startS: number): string {
  return `${name}, ${formatClock(startS)}`;
}

/**
 * The citation of a passage for an exercise. That of a recording leads to the sentence that gives
 * the answer: its passage may begin up to a minute before.
 */
function citationFor(
  { citation, said }: Passage,
  exercise: { question: string; answer: string; explanation: string },
): TrainingCitation {
  const line = said
    ? lineAbout(said.lines, [
        { text: exercise.answer, weight: 3 },
        { text: exercise.explanation, weight: 1 },
        { text: exercise.question, weight: 1 },
      ])
    : null;
  if (!said || !line) return citation;
  return { ...citation, label: momentLabel(said.name, line.start_s), start_s: line.start_s };
}

/** The notes of a lesson, then its transcripts in moments, within `limit` characters. */
function addLesson(
  passages: Passages,
  entryId: string,
  title: string,
  notes: string,
  transcripts: readonly TranscriptWithSegments[],
  limit = LESSON_CHARS,
) {
  let left = limit;
  const name = titleOf(title);
  if (notes.trim() !== '') {
    passages.add({ entry_id: entryId, label: name }, notes, Math.min(PASSAGE_CHARS, left));
    left -= Math.min(notes.length, PASSAGE_CHARS);
  }
  for (const { transcript, segments } of transcripts) {
    for (const moment of momentsOf(segments, MOMENT_CHARS)) {
      if (left <= 0) return;
      const added = passages.add(
        {
          entry_id: entryId,
          label: momentLabel(name, moment.start_s),
          transcript_id: transcript.id,
          start_s: moment.start_s,
        },
        moment.text,
        Math.min(MOMENT_CHARS, left),
        { name, lines: moment.lines },
      );
      if (!added) return;
      left -= moment.text.length;
    }
  }
}

/** A linked entry, as a citation names it: a session has no title, but a day. */
function linkLabel(link: StoredLink): string {
  if (link.title.trim() !== '') return titleOf(link.title);
  const date = link.fields.date;
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? `Séance du ${dayAndMonth(date)}`
    : titleOf('');
}

/** The sessions and entries linked to the target, in short: what was done, what is hard. */
function addLinks(passages: Passages, links: StoredLink[]) {
  const kept = links
    .filter((link) => link.excerpt.trim() !== '' && link.kind !== 'part_of')
    .slice(0, LINKS_READ);
  for (const link of kept) {
    passages.add({ entry_id: link.entry_id, label: linkLabel(link) }, link.excerpt, LINK_CHARS);
  }
}

function pageLabel(fileName: string | null, page: number): string {
  return `${fileName ?? 'Fichier'}, p. ${page}`;
}

/**
 * What to read first: what teaches the thing to know asked for, then those not checked, then the
 * rest. The AI is given the list in its own order: it takes the order it sees for the real one.
 */
function toReadFirst(items: StoredSkillItem[], focus: string | null): StoredSkillItem[] {
  const first = items.filter((item) => item.id === focus);
  const open = items.filter((item) => item.id !== focus && !item.done);
  const done = items.filter((item) => item.id !== focus && item.done);
  return [...first, ...open, ...done];
}

async function readResources(
  deps: EntryAiDeps,
  passages: Passages,
  items: StoredSkillItem[],
  resources: StoredItemResource[],
) {
  const order = new Map(items.map((item, index) => [item.id, index]));
  const sorted = [...resources].sort(
    (a, b) => (order.get(a.item_id) ?? 0) - (order.get(b.item_id) ?? 0),
  );
  const lessonIds = [...new Set(sorted.filter((r) => r.file_id === null).map((r) => r.entry_id))];
  const pageRefs = sorted.flatMap((r) =>
    r.file_id !== null && r.page !== null ? [{ file_id: r.file_id, page: r.page }] : [],
  );
  const [transcripts, pages] = await Promise.all([
    deps.store.entriesTranscripts(lessonIds, SEGMENTS_READ),
    deps.store.filePages(pageRefs),
  ]);
  const done = new Set<string>();
  for (const resource of sorted) {
    if (resource.file_id === null) {
      if (done.has(resource.entry_id)) continue;
      done.add(resource.entry_id);
      addLesson(
        passages,
        resource.entry_id,
        resource.entry_title,
        resource.entry_text,
        transcripts.filter((one) => one.transcript.entry_id === resource.entry_id),
      );
    } else if (resource.page !== null) {
      const page = pages.find((p) => p.file_id === resource.file_id && p.page === resource.page);
      if (!page) continue;
      passages.add(
        {
          entry_id: resource.entry_id,
          label: pageLabel(resource.file_name, resource.page),
          file_id: resource.file_id,
          page: resource.page,
        },
        page.text,
      );
    }
  }
}

export async function loadTrainingContext(
  deps: EntryAiDeps,
  request: TrainingGenerateRequest,
): Promise<TrainingContext> {
  const { store } = deps;
  const target = await store.getEntry(request.skill_id ?? request.entry_id ?? '');
  if (!target || target.deleted_at !== null || target.system_kind === 'training') {
    throw new EntryAiError('not_found');
  }
  const passages = new Passages();
  const [spaces, profile] = await Promise.all([store.listSpaces(), store.getProfile()]);
  const space = spaces.find((one) => one.id === request.space_id) ?? null;

  if (target.system_kind === 'skill') {
    const items = await store.skillItems(target.id);
    const [resources, links, past] = await Promise.all([
      store.itemResources(items.map((item) => item.id)),
      store.entryLinks(target.id),
      store.pastExercises([target.id], PAST_READ),
    ]);
    if (target.content_text.trim() !== '') {
      passages.add(
        { entry_id: target.id, label: titleOf(target.title) },
        target.content_text,
        NOTES_CHARS,
      );
    }
    await readResources(deps, passages, toReadFirst(items, request.item_id), resources);
    const taught = passages.list.length > 0;
    addLinks(passages, links);
    return {
      now: request.now,
      profile,
      request,
      space,
      skill: target,
      entry: null,
      items,
      passages: passages.list,
      taught,
      past,
    };
  }

  const [items, pages, transcripts, links, past] = await Promise.all([
    store.entryItems(target.id),
    store.entryPages(target.id, PAGES_READ),
    store.entriesTranscripts([target.id], SEGMENTS_READ),
    store.entryLinks(target.id),
    store.pastExercises([target.id], PAST_READ),
  ]);
  const fields = Object.entries(describeFields(target.fields, target.type_fields))
    .map(([label, value]) => `${label} : ${value}`)
    .join('\n');
  const notes = [fields, target.content_text.trim()].filter((part) => part !== '').join('\n');
  // The training is on this lesson: it is read whole, but for the share of its files.
  const share = pages.length > 0 ? LESSON_CHARS : PASSAGES_CHARS;
  addLesson(passages, target.id, target.title, notes, transcripts, share);
  for (const page of pages) {
    passages.add(
      {
        entry_id: target.id,
        label: pageLabel(page.file_name, page.page),
        file_id: page.file_id,
        page: page.page,
      },
      page.text,
    );
  }
  const taught = passages.list.length > 0;
  addLinks(passages, links);
  return {
    now: request.now,
    profile,
    request,
    space,
    skill: null,
    entry: target,
    items,
    passages: passages.list,
    taught,
    past,
  };
}

// The prompt ------------------------------------------------------------------------------------

/** Practical challenges ask for general knowledge; so does a base that teaches nothing. */
export function knowledgeOf(context: TrainingContext): TrainingKnowledge {
  return context.request.format === 'practical' || !context.taught ? 'base_general' : 'base';
}

export const RESULT_WORDS: Record<string, string> = {
  correct: 'réussi',
  partial: 'presque',
  wrong: 'raté',
  skipped: 'passé',
};

export function buildTrainingPrompt(context: TrainingContext): TrainingPrompt {
  const { request, skill, entry } = context;
  const knowledge = knowledgeOf(context);
  const items = new Map<string, StoredSkillItem>();
  context.items.forEach((item, index) => items.set(`i${index + 1}`, item));
  const passages = new Map(context.passages.map((passage) => [passage.ref, passage]));

  const lines = [`Nous sommes le ${describeNow(context.now)}.`, ...profileSection(context.profile)];
  const where = context.space ? ` (espace : « ${context.space.name} »)` : '';
  if (skill) {
    const level = readSkillLevel(skill.fields);
    lines.push(
      `L'entraînement porte sur sa compétence « ${titleOf(skill.title)} »${where}. Son niveau : ${LEVEL_NAMES[level]}.`,
    );
  } else if (entry) {
    lines.push(
      `L'entraînement porte sur sa fiche « ${titleOf(entry.title)} » (${entry.type_name})${where}.`,
    );
  }

  if (items.size > 0) {
    const focus = context.items.find((item) => item.id === request.item_id);
    lines.push(
      `Ses choses à savoir :\n${[...items]
        .map(([ref, item]) => `- ${ref} : « ${item.label} »${item.done ? ' (cochée)' : ''}`)
        .join('\n')}${focus ? `\nVise d'abord « ${focus.label} ».` : ''}`,
    );
  } else {
    lines.push('Ses choses à savoir : (aucune notée)');
  }

  lines.push(
    context.passages.length > 0
      ? `Les passages de sa base :\n${context.passages
          .map((passage) => `[${passage.ref}] ${passage.citation.label}\n<<<\n${passage.text}\n>>>`)
          .join('\n')}`
      : 'Les passages de sa base : (aucun)',
  );

  if (context.past.length > 0) {
    lines.push(
      `Ses derniers exercices sur ce sujet, le plus récent d'abord :\n${context.past
        .map(
          (past) =>
            `- « ${shorten(past.prompt, 200)} » : ${RESULT_WORDS[past.result] ?? past.result}`,
        )
        .join('\n')}`,
    );
  }

  const namesOnly =
    !context.taught &&
    items.size > 0 &&
    (request.format === 'flashcard' || request.format === 'mcq');
  const difficulty = (namesOnly ? NAMES_ONLY_DIFFICULTY : DIFFICULTY_RULES)[request.difficulty];
  // A thing one way, then the other: past that, there would be only questions to invent.
  const count = namesOnly ? Math.min(request.count, items.size * 2) : request.count;
  lines.push(
    `Sa demande : ${count} exercice${count > 1 ? 's' : ''}, difficulté ${difficulty}${
      request.request ? `\nSa demande libre : « ${request.request} »` : ''
    }`,
  );

  return {
    system: systemPrompt(request.format, knowledge, namesOnly),
    prompt: lines.join('\n\n'),
    items,
    passages,
    knowledge,
    namesOnly,
    schema: z.toJSONSchema(trainingAnswerSchema),
  };
}

// The answer ------------------------------------------------------------------------------------

export function sameText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other] as T, copy[index] as T];
  }
  return copy;
}

/**
 * The references are between the AI and the app: « (i5) » is taken out of what is read, and a card
 * that says only « i5 » says the thing to know itself.
 */
function withoutRefs(text: string, prompt: TrainingPrompt): string {
  const named = prompt.items.get(text.trim());
  if (named) return named.label;
  return text.replace(/\s*\(([is]\d+(?:[\s,;]+[is]\d+)*)\)/g, (whole, inside: string) =>
    inside.split(/[\s,;]+/).every((ref) => prompt.items.has(ref) || prompt.passages.has(ref))
      ? ''
      : whole,
  );
}

/** « Traduis : … », « Traduire en japonais : … », « Translate: … ». */
const TRANSLATE = /^\s*(tradui|translate)/i;
/** « Traduis : » and what follows. */
const TRANSLATE_PREFIX = /^\s*(tradui|translate)[^:]*:\s*/i;
/** A letter of another script than the Latin one: kana, kanji, hangul, cyrillic… */
const OTHER_SCRIPT = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;

/**
 * A sentence to translate goes from French to the language learnt. When the AI wrote it the other
 * way (a sentence in kana to translate into French), it is turned round: the French answer becomes
 * the sentence to translate. Two languages of the Latin script are left as they are.
 */
export function towardsTheLanguage(text: string, answer: string): { text: string; answer: string } {
  const sentence = text.replace(TRANSLATE_PREFIX, '');
  if (!OTHER_SCRIPT.test(sentence) || OTHER_SCRIPT.test(answer)) return { text, answer };
  return { text: `Traduis : ${answer}`, answer: sentence.trim() };
}

const FORMAT_TITLES: Record<AiTrainingKind, string> = {
  mcq: 'QCM',
  flashcard: 'Flashcards',
  practical: 'Défi',
  open: 'Questions',
  translation: 'Traduction',
  code: 'Code',
  reverse_explanation: 'Explications',
  handwriting: 'Écriture',
};

/**
 * What is kept of the AI's training: exercises of the format asked, each once, `count` at most.
 * A question without its right choice among 2 to 5, a card or a challenge without its answer is
 * dropped; in mode base, so is an exercise from general knowledge or resting on nothing of the
 * base. What a card or a question says beside its answer is learnt too: it is kept only when a
 * passage backs it. The choices are shuffled: the AI tends to put the right one first. Nothing left
 * is a bad answer.
 */
export function checkTraining(
  answer: TrainingAnswer,
  prompt: TrainingPrompt,
  context: TrainingContext,
  random: () => number = Math.random,
): TrainingGenerateResponse {
  const { request } = context;
  const seen = new Set<string>();
  const items: NewTrainingItem[] = [];

  for (const exercise of answer.exercises) {
    if (items.length >= request.count) break;
    let text = shorten(withoutRefs(exercise.prompt, prompt), TRAINING_LIMITS.prompt);
    let answerText = shorten(withoutRefs(exercise.answer, prompt), TRAINING_LIMITS.answer);
    // A translation asks to translate: a question of the course in its place is dropped.
    if (request.format === 'translation') {
      if (!TRANSLATE.test(text)) continue;
      // Unless asked otherwise, towards the language learnt.
      if (!request.request) ({ text, answer: answerText } = towardsTheLanguage(text, answerText));
    }
    if (text === '' || answerText === '' || seen.has(sameText(text))) continue;

    const targets = [
      ...new Set(
        exercise.targets.flatMap((ref) => {
          const item = prompt.items.get(ref.trim());
          return item ? [item.id] : [];
        }),
      ),
    ];
    const citations = [
      ...new Map(
        exercise.sources.flatMap((ref) => {
          const passage = prompt.passages.get(ref.trim());
          return passage ? [[passage.ref, passage] as const] : [];
        }),
      ).values(),
    ].map((passage) =>
      citationFor(passage, {
        question: text,
        answer: answerText,
        explanation: exercise.explanation,
      }),
    );
    if (
      prompt.knowledge === 'base' &&
      (exercise.general || (citations.length === 0 && targets.length === 0))
    ) {
      continue;
    }
    // A thing to know asked for, and nothing else named: the exercise works it.
    if (
      targets.length === 0 &&
      request.item_id &&
      context.items.some((i) => i.id === request.item_id)
    ) {
      targets.push(request.item_id);
    }

    const learntAsIs = request.format === 'flashcard' || request.format === 'mcq';
    const explanation =
      learntAsIs && (prompt.namesOnly || citations.length === 0)
        ? ''
        : shorten(withoutRefs(exercise.explanation, prompt), TRAINING_LIMITS.explanation);
    const general = prompt.namesOnly || (prompt.knowledge === 'base_general' && exercise.general);
    let item: NewTrainingItem;
    if (request.format === 'mcq') {
      const choices = [
        ...new Map(
          exercise.choices
            .map((choice) => shorten(withoutRefs(choice, prompt), TRAINING_LIMITS.choice))
            .filter((choice) => choice !== '')
            .map((choice) => [sameText(choice), choice] as const),
        ).values(),
      ];
      if (choices.length < 2 || choices.length > TRAINING_LIMITS.choices) continue;
      const order = shuffled(choices, random);
      const right = order.findIndex((choice) => sameText(choice) === sameText(answerText));
      if (right === -1) continue;
      item = {
        kind: 'mcq',
        prompt: { text, choices: order, ...(general ? { general } : {}) },
        expected: { choice: right, ...(explanation ? { explanation } : {}) },
        targets,
        citations,
      };
    } else {
      const rubric = shorten(exercise.rubric, TRAINING_LIMITS.rubric);
      item = {
        kind: request.format,
        prompt: { text, ...(general ? { general } : {}) },
        expected: { answer: answerText, ...(explanation ? { explanation } : {}) },
        rubric:
          request.format === 'practical'
            ? answerText
            : request.format === 'flashcard'
              ? null
              : rubric || null,
        targets,
        citations,
      };
    }
    seen.add(sameText(text));
    items.push(item);
  }
  if (items.length === 0) throw new Error('A training without any exercise');

  const aimed = titleOf(context.skill?.title ?? context.entry?.title ?? '');
  const title =
    shorten(answer.title, TRAINING_LIMITS.title) || `${FORMAT_TITLES[request.format]} : ${aimed}`;
  return { title, knowledge: prompt.knowledge, items };
}

export async function generateTraining(
  deps: EntryAiDeps,
  request: TrainingGenerateRequest,
  random: () => number = Math.random,
): Promise<TrainingGenerateResponse> {
  // The exercises of a document are taken, not written.
  if (request.file_id) return extractTraining(deps, request);
  const context = await loadTrainingContext(deps, request);
  const prompt = buildTrainingPrompt(context);
  // A little thinking first: fewer wrong answers, for hardly more time (measured on 2026-12-31).
  return askAi(deps, 'training', { ...prompt, thinking: 'low' }, (data) =>
    checkTraining(trainingAnswerSchema.parse(data), prompt, context, random),
  );
}
