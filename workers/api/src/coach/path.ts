import {
  coachPathAnswerSchema,
  LEVEL_NAMES,
  MAX_PATH_NEW,
  MAX_PATH_STEPS,
  PATH_ADVICE_MAX,
  PATH_INTRO_MAX,
  PATH_LABEL_MAX,
  readSkillLevel,
  type CoachPathAnswer,
  type CoachPathRequest,
  type CoachPathResponse,
  type CoachPathStep,
} from '@damdipedia/shared';
import { z } from 'zod';
import { askAi, EntryAiError, shorten, type EntryAiDeps } from '../entry/ask';
import { describeNow } from '../librarian/context';
import type { ContextSpace, StoredEntry, StoredLink, StoredSkillItem } from '../librarian/store';
import { profileSection } from '../profile';

/**
 * The Coach proposes a path for one skill (spec 6.4 and 8.2, step 3 lot 5), on demand. Mode
 * base_general (spec 8.3): it starts from the user's base (the things to know, the level, the
 * sessions that prove the skill and their difficulties) and may add what it knows, each step from
 * general knowledge saying so. Nothing is stored: the app shows the path, and adds the new things
 * to know the user keeps.
 */

/** The sessions that prove the skill: the latest ones read. */
const SESSIONS_LIMIT = 6;
const NOTES_LIMIT = 1500;
const EXCERPT_LIMIT = 300;

export interface PathContext {
  now: string;
  profile: string;
  skill: StoredEntry;
  spaces: ContextSpace[];
  items: StoredSkillItem[];
  links: StoredLink[];
}

export interface PathPrompt {
  system: string;
  prompt: string;
  /** "i1" → the thing to know not checked. */
  refs: Map<string, StoredSkillItem>;
  schema: Record<string, unknown>;
}

const SYSTEM = `Tu es le Coach de DamdiPedia, le journal de bord personnel d'une seule personne. Elle te demande un parcours pour une de ses compétences : une suite d'étapes, dans l'ordre, pour progresser à partir de là où elle en est.

Ce que tu sais d'elle (sa base)
- Sa compétence, son niveau, ses choses à savoir (cochées : elle les sait ; pas encore cochées : à voir), ses séances qui prouvent cette compétence et les difficultés qu'elle y a notées.
- Une chose à savoir pas encore cochée qui a sa place dans le parcours devient une étape : donne sa référence (i1, i2…) dans item et recopie son intitulé dans label.
- Ne reprends jamais une chose déjà cochée, et n'invente pas ce qu'elle a fait ou dit.

Ce que tu peux ajouter (ta connaissance générale)
- Tu peux ajouter une chose à savoir qui manque pour progresser : item à null, et un intitulé court comme une case à cocher (« Lire la ligne か », « Enchaîner Em7 → G à 80 bpm »). Au plus ${MAX_PATH_NEW}.
- general : true pour toute étape dont l'intitulé ou le conseil vient de ta connaissance générale ; false seulement quand tout vient de sa base.

Le parcours
- Entre 3 et ${MAX_PATH_STEPS} étapes, dans l'ordre où les faire : d'abord ce qui bloque (une difficulté récente) ou ce qui en prépare d'autres.
- advice : comment s'y prendre, en une ou deux phrases concrètes (quoi faire, combien de temps, à quel rythme). Sans pression : pas d'échéance, pas de « tous les jours sans faute ».
- intro : une ou deux phrases sur où elle en est et l'idée du parcours.
- En français, en la tutoyant.`;

function quoted(values: readonly string[]): string {
  return values.map((value) => `« ${value} »`).join(', ');
}

function titleOf(link: StoredLink): string {
  return shorten(link.title, 120) || 'Sans titre';
}

/** The day of a session linked as evidence: its date field, if it has one. */
function dayOf(link: StoredLink): string {
  const date = link.fields.date;
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '';
}

function difficultiesOf(link: StoredLink): string[] {
  const value = link.fields.difficulties;
  if (typeof value !== 'string') return [];
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

export async function loadPathContext(
  deps: EntryAiDeps,
  request: CoachPathRequest,
): Promise<PathContext> {
  const { store } = deps;
  const skill = await store.getEntry(request.skill_id);
  if (!skill || skill.deleted_at !== null || skill.system_kind !== 'skill') {
    throw new EntryAiError('not_found');
  }
  const [items, links, spaces, profile] = await Promise.all([
    store.skillItems(skill.id),
    store.entryLinks(skill.id),
    store.listSpaces(),
    store.getProfile(),
  ]);
  return { now: request.now, profile, skill, spaces, items, links };
}

export function buildPathPrompt(context: PathContext): PathPrompt {
  const { skill, items, links } = context;
  const refs = new Map<string, StoredSkillItem>();
  const open = items.filter((item) => !item.done);
  open.forEach((item, index) => refs.set(`i${index + 1}`, item));
  const done = items.filter((item) => item.done).map((item) => item.label);

  const spaceNames = context.spaces
    .filter((space) => skill.space_ids.includes(space.id))
    .map((space) => space.name);
  const level = readSkillLevel(skill.fields);
  const of = (kind: string, outgoing: boolean) =>
    links.filter((link) => link.kind === kind && link.outgoing === outgoing).map(titleOf);

  const lines = [
    `Nous sommes le ${describeNow(context.now)}.`,
    ...profileSection(context.profile),
    `La compétence : « ${shorten(skill.title, 120) || 'Sans titre'} »${
      spaceNames.length > 0 ? ` (espace : ${quoted(spaceNames)})` : ''
    }. Niveau choisi : ${LEVEL_NAMES[level]}.`,
  ];
  const notes = skill.content_text.trim();
  if (notes !== '') lines.push(`Ses notes :\n<<<\n${shorten(notes, NOTES_LIMIT)}\n>>>`);

  lines.push(
    `Choses à savoir déjà cochées : ${done.length > 0 ? quoted(done) : '(aucune)'}.`,
    open.length > 0
      ? `Choses à savoir pas encore cochées :\n${[...refs]
          .map(([ref, item]) => `- ${ref} : « ${item.label} »`)
          .join('\n')}`
      : 'Choses à savoir pas encore cochées : (aucune)',
  );

  const related: string[] = [];
  const parent = of('part_of', true);
  const parts = of('part_of', false);
  const before = of('prerequisite_of', false);
  const after = of('prerequisite_of', true);
  if (parent.length > 0) related.push(`Elle fait partie de ${quoted(parent)}.`);
  if (parts.length > 0) related.push(`Ses parties : ${quoted(parts)}.`);
  if (before.length > 0) related.push(`Elle demande d'abord ${quoted(before)}.`);
  if (after.length > 0) related.push(`Elle prépare ${quoted(after)}.`);
  if (related.length > 0) lines.push(related.join(' '));

  const sessions = links
    .filter((link) => link.kind === 'evidence_for' && !link.outgoing)
    .sort((a, b) => dayOf(b).localeCompare(dayOf(a)))
    .slice(0, SESSIONS_LIMIT);
  lines.push(
    sessions.length > 0
      ? `Ses séances sur cette compétence, la plus récente d'abord :\n${sessions
          .map((link) => {
            const day = dayOf(link);
            const difficulties = difficultiesOf(link);
            const text = shorten(link.excerpt, EXCERPT_LIMIT) || titleOf(link);
            return `- ${day ? `${day} : ` : ''}« ${text} »${
              difficulties.length > 0 ? ` ; difficultés notées : ${quoted(difficulties)}` : ''
            }`;
          })
          .join('\n')}`
      : 'Ses séances sur cette compétence : (aucune)',
  );

  return {
    system: SYSTEM,
    prompt: lines.join('\n\n'),
    refs,
    schema: z.toJSONSchema(coachPathAnswerSchema),
  };
}

/** Two labels for the same thing to know: case, spaces and width set aside. */
function sameLabel(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * What is kept of the AI's path: steps on things to know not checked (each once), new things to
 * know that the skill does not have yet (MAX_PATH_NEW at most, from general knowledge), in their
 * order. A path with no step left is a bad answer.
 */
export function checkPath(
  answer: CoachPathAnswer,
  refs: Map<string, StoredSkillItem>,
  items: StoredSkillItem[],
): CoachPathResponse {
  const byLabel = new Map(items.map((item) => [sameLabel(item.label), item]));
  const used = new Set<string>();
  const steps: CoachPathStep[] = [];
  let added = 0;

  for (const step of answer.steps) {
    if (steps.length === MAX_PATH_STEPS) break;
    const label = shorten(step.label, PATH_LABEL_MAX);
    const advice = shorten(step.advice, PATH_ADVICE_MAX);
    // A reference the AI made up, or a new thing to know the skill already has: read by its label.
    const item =
      (step.item !== null ? refs.get(step.item.trim()) : undefined) ??
      (label !== '' ? byLabel.get(sameLabel(label)) : undefined);
    if (item) {
      if (item.done || used.has(item.id)) continue;
      used.add(item.id);
      steps.push({ item_id: item.id, label: item.label, advice, general: step.general });
      continue;
    }
    if (label === '' || added === MAX_PATH_NEW || used.has(sameLabel(label))) continue;
    used.add(sameLabel(label));
    added += 1;
    // A thing to know the base does not have comes from general knowledge.
    steps.push({ item_id: null, label, advice, general: true });
  }
  if (steps.length === 0) throw new Error('A path without any step');
  return { intro: shorten(answer.intro, PATH_INTRO_MAX), steps };
}

export async function proposePath(
  deps: EntryAiDeps,
  request: CoachPathRequest,
): Promise<CoachPathResponse> {
  const context = await loadPathContext(deps, request);
  const prompt = buildPathPrompt(context);
  return askAi(deps, 'coach_path', prompt, (data) =>
    checkPath(coachPathAnswerSchema.parse(data), prompt.refs, context.items),
  );
}
