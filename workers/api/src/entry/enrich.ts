import {
  enrichAnswerSchema,
  fieldValueFromText,
  MAX_ENRICH_LINKS,
  readFieldValue,
  type EntryAiRequest,
  type EntryAiResponse,
  type EnrichAnswer,
  type FieldDef,
  type FieldValue,
  type ProposalInput,
} from '@damdipedia/shared';
import { z } from 'zod';
import { checkedQuote } from '../librarian/check';
import {
  describeKind,
  describeNow,
  describeValue,
  fillableFields,
  localDate,
} from '../librarian/context';
import type {
  ContextSpace,
  ContextType,
  EntryRow,
  StoredEntry,
  StoredLink,
} from '../librarian/store';
import { profileSection } from '../profile';
import { askAi, EntryAiError, shorten, type EntryAiDeps } from './ask';

/**
 * Étoffer (spec 6.5), from the user's data only (spec 14, step 2): the AI proposes values for the
 * entry's empty fields, read in its notes and in the sessions that talk about it, and links to
 * other entries about the same thing. Each proposal is validated, unless the settings let the AI
 * apply it (spec 8.4).
 */

/** Entries found by a full-text search on the entry's title and notes. */
const SEARCH_LIMIT = 12;
/** Plus the entries changed last. */
const RECENT_LIMIT = 6;
/** At most this many other entries offered for links. */
const CANDIDATES_LIMIT = 15;
/** At most this many sessions read. */
const SESSIONS_LIMIT = 8;
const NOTES_LIMIT = 3000;

export interface EnrichContext {
  now: string;
  profile: string;
  entry: StoredEntry;
  spaces: ContextSpace[];
  types: ContextType[];
  /** Fields of the entry's type that the AI can fill and that are empty. */
  emptyFields: FieldDef[];
  /** Sessions (and other system entries) linked to the entry: what the base says of it. */
  sessions: StoredLink[];
  /** Entries already linked to it, not proposed again. */
  linked: StoredLink[];
  /** Other entries the entry could be linked to. */
  candidates: EntryRow[];
}

export interface EnrichPrompt {
  system: string;
  prompt: string;
  /** "e1" → entry id. */
  refs: Map<string, string>;
  schema: Record<string, unknown>;
}

const SYSTEM = `Tu es le Bibliothécaire de DamdiPedia, le journal de bord personnel d'une seule personne. Elle te demande d'étoffer une de ses fiches à partir de ce qu'elle a déjà écrit : sa base. Elle verra chaque proposition et pourra la refuser.

Les champs vides (fields)
- Pour chaque champ vide de la fiche, cherche sa valeur dans la base donnée : le titre et les notes de la fiche, les séances qui en parlent. Si la base la donne clairement, propose-la. Sinon, ne propose rien pour ce champ.
- N'utilise jamais ta propre connaissance : une valeur que la base ne donne pas ne se propose pas, même si tu la connais.
- Pour un choix, écris exactement une des options proposées. Pour un nombre, le nombre seul, sans unité. Pour une note sur 20 donnée sur une autre échelle, recopie-la avec son échelle (« 10/10 », « 4 sur 5 ») : l'app la ramène sur 20. Pour une date, AAAA-MM-JJ. Pour une case à cocher, oui ou non.
- quote : le passage de la base qui donne la valeur, recopié mot pour mot. reason : pourquoi, en quelques mots.

Les liens (links)
- Propose de relier la fiche aux autres fiches données qui parlent clairement de la même chose, ou dont l'une fait partie de l'autre : une notion et le cours où elle est vue, deux notions qui vont ensemble, un morceau et l'exercice qui le prépare. Pas de lien pour un simple mot en commun.
- Au plus ${MAX_ENRICH_LINKS} liens. reason : ce qui les relie, en quelques mots.

Tu ne supprimes rien et tu n'inventes rien. S'il n'y a rien à proposer, réponds avec deux listes vides.`;

function unique(rows: EntryRow[]): EntryRow[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

function isEmptyValue(def: FieldDef, raw: unknown): boolean {
  return readFieldValue(def, raw) === undefined;
}

export async function loadEnrichContext(
  deps: EntryAiDeps,
  request: EntryAiRequest,
): Promise<EnrichContext> {
  const { store } = deps;
  const entry = await store.getEntry(request.entry_id);
  if (!entry || entry.deleted_at !== null) throw new EntryAiError('not_found');
  // Sessions, skills and the other system entries have their own screens.
  if (entry.system_kind !== null) throw new EntryAiError('not_enrichable');

  const words = `${entry.title} ${entry.content_text.slice(0, 500)}`;
  const [spaces, types, profile, links, found, recent] = await Promise.all([
    store.listSpaces(),
    store.listTypes(),
    store.getProfile(),
    store.entryLinks(entry.id),
    store.searchEntries(words, { limit: SEARCH_LIMIT, any: true }),
    store.recentEntries(RECENT_LIMIT),
  ]);
  const userTypes = new Set(types.map((type) => type.id));
  const linked = links.filter((link) => userTypes.has(link.type_id));
  const sessions = links
    .filter((link) => !userTypes.has(link.type_id) && link.excerpt.trim() !== '')
    .slice(-SESSIONS_LIMIT);
  const linkedIds = new Set(links.map((link) => link.entry_id));
  const candidates = unique([...found, ...recent])
    .filter((row) => row.id !== entry.id && !linkedIds.has(row.id) && userTypes.has(row.type_id))
    .slice(0, CANDIDATES_LIMIT);

  return {
    now: request.now,
    profile,
    entry,
    spaces,
    types,
    emptyFields: fillableFields(entry.type_fields).filter((def) =>
      isEmptyValue(def, entry.fields[def.key]),
    ),
    sessions,
    linked,
    candidates,
  };
}

/** Nothing for the AI to do: no empty field to fill from a text, and no entry to link to. */
export function nothingToAsk(context: EnrichContext): boolean {
  const hasText = context.entry.content_text.trim() !== '' || context.sessions.length > 0;
  return (context.emptyFields.length === 0 || !hasText) && context.candidates.length === 0;
}

function list(lines: string[], empty: string): string {
  return lines.length > 0 ? lines.join('\n') : empty;
}

type SchemaNode = Record<string, unknown> & {
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
};

let baseSchema: SchemaNode | undefined;

/** The answer's JSON Schema, keys and references restricted to those given. */
function answerSchema(keys: string[], refs: string[]): Record<string, unknown> {
  baseSchema ??= z.toJSONSchema(enrichAnswerSchema) as SchemaNode;
  const schema = structuredClone(baseSchema);
  const restrict = (name: 'fields' | 'links', property: string, values: string[]) => {
    const array = schema.properties?.[name];
    const item = array?.items?.properties?.[property];
    if (!array || !item) return;
    if (values.length > 0) item.enum = values;
    else array.maxItems = 0;
  };
  restrict('fields', 'key', keys);
  restrict('links', 'entry', refs);
  return schema;
}

export function buildEnrichPrompt(context: EnrichContext): EnrichPrompt {
  const { entry } = context;
  const typesById = new Map(context.types.map((type) => [type.id, type]));
  const spaceNames = context.spaces
    .filter((space) => entry.space_ids.includes(space.id))
    .map((space) => space.name);

  const filled = fillableFields(entry.type_fields).flatMap((def) => {
    const value = readFieldValue(def, entry.fields[def.key]);
    return value === undefined
      ? []
      : [`- ${def.key} (« ${def.label} ») : ${describeValue(def, value)}`];
  });
  const empty = context.emptyFields.map(
    (def) => `- ${def.key} (« ${def.label} ») : ${describeKind(def)}`,
  );
  const sessions = context.sessions.map((session) => {
    const date = typeof session.fields.date === 'string' ? describeNow(session.fields.date) : '';
    return `- ${date ? `${date} : ` : ''}« ${shorten(session.excerpt, 600)} »`;
  });
  const linked = context.linked.map(
    (link) =>
      `- « ${shorten(link.title, 120) || 'Sans titre'} », ${typesById.get(link.type_id)?.name ?? ''}`,
  );

  const refs = new Map<string, string>();
  const candidates = context.candidates.map((row) => {
    const ref = `e${refs.size + 1}`;
    refs.set(ref, row.id);
    const type = typesById.get(row.type_id);
    const values = type
      ? fillableFields(type.fields).flatMap((def) => {
          const value = readFieldValue(def, row.fields[def.key]);
          return value === undefined ? [] : [`${def.label} : ${describeValue(def, value)}`];
        })
      : [];
    return `- ${ref} : « ${shorten(row.title, 120) || 'Sans titre'} », ${type?.name ?? ''}${
      values.length > 0 ? ` ; ${values.slice(0, 4).join(' ; ')}` : ''
    }`;
  });

  const notes = entry.content_text.trim().slice(0, NOTES_LIMIT);
  const prompt = [
    ...profileSection(context.profile),
    `Aujourd'hui : ${describeNow(context.now)} (${localDate(context.now)}).`,
    `La fiche : « ${shorten(entry.title, 200) || 'Sans titre'} », ${entry.type_name}${
      spaceNames.length > 0 ? ` (espaces : ${spaceNames.join(', ')})` : ''
    }.`,
    `Champs déjà remplis :\n${list(filled, '(aucun)')}`,
    `Champs vides :\n${list(empty, '(aucun)')}`,
    `Notes de la fiche :\n${notes ? `<<<\n${notes}\n>>>` : '(aucune)'}`,
    `Séances qui parlent de cette fiche :\n${list(sessions, '(aucune)')}`,
    `Fiches déjà reliées (ne les propose pas) :\n${list(linked, '(aucune)')}`,
    `Autres fiches, pour les liens :\n${list(candidates, '(aucune)')}`,
  ].join('\n\n');

  return {
    system: SYSTEM,
    prompt,
    refs,
    schema: answerSchema(
      context.emptyFields.map((def) => def.key),
      [...refs.keys()],
    ),
  };
}

/**
 * The proposals kept from the AI's answer: a value for an empty field only if it fits the field
 * and the base really says it (its quote is found), a link only to an entry that was offered.
 */
export function checkEnrichAnswer(
  answer: EnrichAnswer,
  context: EnrichContext,
  refs: Map<string, string>,
  newId: () => string,
): ProposalInput[] {
  const { entry } = context;
  const base = [
    entry.title,
    entry.content_text,
    ...context.sessions.map((session) => session.excerpt),
  ].join('\n');
  const defs = new Map(context.emptyFields.map((def) => [def.key, def]));
  const proposals: ProposalInput[] = [];
  const filled = new Set<string>();

  for (const field of answer.fields) {
    const def = defs.get(field.key.trim());
    if (!def || filled.has(def.key)) continue;
    const value: FieldValue | undefined = fieldValueFromText(def, field.value);
    const quote = checkedQuote(field.quote, base);
    if (value === undefined || quote === null) continue;
    filled.add(def.key);
    proposals.push({
      id: newId(),
      op: 'update_entry',
      target_entry_id: entry.id,
      payload: { fields: { [def.key]: value }, only_empty: true },
      preview: {
        title: entry.title,
        type_name: entry.type_name,
        fields: [def],
        before: {},
        note: null,
      },
      reason: shorten(field.reason, 300),
      quote,
    });
  }

  const candidates = new Map(context.candidates.map((row) => [row.id, row]));
  const typeNames = new Map(context.types.map((type) => [type.id, type.name]));
  const linked = new Set<string>();
  for (const link of answer.links) {
    if (linked.size >= MAX_ENRICH_LINKS) break;
    const id = refs.get(link.entry.trim());
    const row = id ? candidates.get(id) : undefined;
    if (!row || linked.has(row.id)) continue;
    linked.add(row.id);
    proposals.push({
      id: newId(),
      op: 'link',
      target_entry_id: row.id,
      payload: { from: { entry_id: entry.id }, to: { entry_id: row.id }, kind: 'related_to' },
      preview: {
        title: row.title,
        type_name: typeNames.get(row.type_id) ?? null,
        fields: [],
        before: {},
        note: null,
      },
      reason: shorten(link.reason, 300),
      quote: null,
    });
  }
  return proposals;
}

export async function enrichEntry(
  deps: EntryAiDeps,
  request: EntryAiRequest,
): Promise<EntryAiResponse> {
  const context = await loadEnrichContext(deps, request);
  if (nothingToAsk(context)) {
    // No call to the AI when it could not find anything: the quota is kept.
    return deps.store.storeEntryProposals(context.entry.id, 'enrich', []);
  }
  const prompt = buildEnrichPrompt(context);
  const answer = await askAi(deps, 'enrich', prompt, (data) => enrichAnswerSchema.parse(data));
  const proposals = checkEnrichAnswer(answer, context, prompt.refs, deps.newId);
  return deps.store.storeEntryProposals(context.entry.id, 'enrich', proposals);
}
