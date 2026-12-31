import {
  fieldValueFromText,
  readFieldValue,
  SKILL_FIELD_KEYS,
  type AiProvider,
  type FieldDef,
  type FieldValue,
  type EntrySource,
  type MemorySource,
  type ProposalInput,
} from '@damdipedia/shared';
import { z } from 'zod';
import { shorten } from '../entry/ask';
import { describeKind, describeValue, fillableFields } from '../librarian/context';
import type { LibrarianStore, StoredEntry } from '../librarian/store';
import { logUsage } from '../usage';

/**
 * An action that proposes changes (step 7, lot 2): the Memory has written what it would change on
 * the entry, with its reasons; one more call turns it into proposals the user validates, like
 * those of Étoffer: values of the entry's fields, links to the entries it read.
 */

const answerSchema = z.object({
  fields: z
    .array(
      z.object({
        key: z.string().describe('Clé d’un champ de la fiche.'),
        value: z.string().describe('La nouvelle valeur, écrite en texte.'),
        reason: z.string().describe('Pourquoi, en quelques mots, repris de la réponse.'),
      }),
    )
    .describe(
      'Les valeurs de champs que la réponse propose. Une liste vide si elle n’en donne pas.',
    ),
  links: z
    .array(
      z.object({
        entry: z.string().describe('Référence d’une fiche donnée : e2, e3…'),
        reason: z.string().describe('Ce qui les relie, en quelques mots.'),
      }),
    )
    .describe('Les fiches que la réponse propose de relier. Une liste vide sinon.'),
});

type SchemaNode = Record<string, unknown> & {
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
};

let baseSchema: SchemaNode | undefined;

function schemaFor(keys: string[], refs: string[]): Record<string, unknown> {
  baseSchema ??= z.toJSONSchema(answerSchema) as SchemaNode;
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

const SYSTEM = `Tu es la Mémoire de DamdiPedia, le journal de bord personnel d'une seule personne. Elle a lancé une de ses actions sur une de ses fiches, et tu as répondu en disant ce que tu changerais. Traduis maintenant ta réponse en changements précis, qu'elle validera un par un.

- fields : pour chaque champ dont ta réponse donne une nouvelle valeur, la clé du champ et la valeur, au format du champ (pour un choix, exactement une des options ; pour un nombre, le nombre seul ; pour une date, AAAA-MM-JJ ; pour une case à cocher, oui ou non).
- links : les fiches que ta réponse propose de relier à celle-ci, par leur référence.
- Rien que ta réponse ne dit pas. Une liste vide si elle ne propose rien de tel.`;

/** At most this many links proposed at once: the review stays short. */
const MAX_LINKS = 5;

export interface ActionProposalsDeps {
  ai: AiProvider;
  store: LibrarianStore;
  model: string;
}

/** The fields an action may change: those written as text, not a skill's level. */
function changeableFields(entry: StoredEntry): FieldDef[] {
  return fillableFields(entry.type_fields).filter(
    (def) => entry.system_kind !== 'skill' || !SKILL_FIELD_KEYS.includes(def.key),
  );
}

function sameValue(one: FieldValue | undefined, two: FieldValue | undefined): boolean {
  return JSON.stringify(one ?? null) === JSON.stringify(two ?? null);
}

/** The proposals from the Memory's answer, stored on the entry; null for an answer unreadable. */
export async function proposeFromAnswer(
  deps: ActionProposalsDeps,
  entryId: string,
  answer: string,
  sources: ReadonlyMap<string, MemorySource>,
  options: { actionName: string | null },
): Promise<{ pending: number; applied: number } | null> {
  const { store } = deps;
  const entry = await store.getEntry(entryId);
  if (!entry || entry.deleted_at !== null) return { pending: 0, applied: 0 };
  const linked = new Set((await store.entryLinks(entry.id)).map((link) => link.entry_id));
  const fields = changeableFields(entry);
  const candidates = [...sources.values()].filter(
    (source): source is EntrySource =>
      source.kind === 'entry' && source.entry_id !== entry.id && !linked.has(source.entry_id),
  );
  if (fields.length === 0 && candidates.length === 0) {
    const stored = await store.storeEntryProposals(entry.id, 'action', []);
    return { pending: stored.pending, applied: stored.applied };
  }

  const prompt = [
    `La fiche : « ${shorten(entry.title, 200) || 'Sans titre'} », ${entry.type_name}.`,
    `Ses champs :\n${
      fields
        .map((def) => {
          const value = readFieldValue(def, entry.fields[def.key]);
          return `- ${def.key} (« ${def.label} », ${describeKind(def)}) : ${
            value === undefined ? '(vide)' : describeValue(def, value)
          }`;
        })
        .join('\n') || '(aucun)'
    }`,
    `Les fiches que tu as lues :\n${
      candidates.map((source) => `- ${source.ref} : « ${source.title} »`).join('\n') || '(aucune)'
    }`,
    `Ta réponse :\n<<<\n${answer}\n>>>`,
  ].join('\n\n');

  let result: Awaited<ReturnType<AiProvider['generateStructured']>>;
  try {
    result = await deps.ai.generateStructured({
      system: SYSTEM,
      prompt,
      schema: schemaFor(
        fields.map((def) => def.key),
        candidates.map((source) => source.ref),
      ),
    });
  } catch (error) {
    await logUsage(store, {
      feature: 'action',
      model: deps.model,
      inputTokens: 0,
      outputTokens: 0,
      ok: false,
    });
    throw error;
  }
  const parsed = answerSchema.safeParse(result.data);
  await logUsage(store, {
    feature: 'action',
    model: result.model,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    ok: parsed.success,
  });
  if (!parsed.success) return null;

  const proposals = checkProposals(parsed.data, entry, fields, candidates, options.actionName);
  const stored = await store.storeEntryProposals(entry.id, 'action', proposals);
  return { pending: stored.pending, applied: stored.applied };
}

/** Only values that fit their field and change it, and links to entries read. */
export function checkProposals(
  answer: z.infer<typeof answerSchema>,
  entry: StoredEntry,
  fields: FieldDef[],
  candidates: EntrySource[],
  /** Kept in each preview's note: the review is titled with it. */
  actionName: string | null = null,
): ProposalInput[] {
  const defs = new Map(fields.map((def) => [def.key, def]));
  const proposals: ProposalInput[] = [];
  const done = new Set<string>();
  for (const field of answer.fields) {
    const def = defs.get(field.key.trim());
    if (!def || done.has(def.key)) continue;
    const value = fieldValueFromText(def, field.value);
    const before = readFieldValue(def, entry.fields[def.key]);
    if (value === undefined || sameValue(value, before)) continue;
    done.add(def.key);
    proposals.push({
      id: crypto.randomUUID(),
      op: 'update_entry',
      target_entry_id: entry.id,
      payload: { fields: { [def.key]: value } },
      preview: {
        title: entry.title,
        type_name: entry.type_name,
        fields: [def],
        before: before === undefined ? {} : { [def.key]: before },
        note: actionName,
      },
      reason: shorten(field.reason, 300),
      quote: null,
    });
  }
  const byRef = new Map(candidates.map((source) => [source.ref, source]));
  const linked = new Set<string>();
  for (const link of answer.links) {
    if (linked.size >= MAX_LINKS) break;
    const source = byRef.get(link.entry.trim());
    if (!source || linked.has(source.entry_id)) continue;
    linked.add(source.entry_id);
    proposals.push({
      id: crypto.randomUUID(),
      op: 'link',
      target_entry_id: source.entry_id,
      payload: {
        from: { entry_id: entry.id },
        to: { entry_id: source.entry_id },
        kind: 'related_to',
      },
      preview: { title: source.title, type_name: null, fields: [], before: {}, note: actionName },
      reason: shorten(link.reason, 300),
      quote: null,
    });
  }
  return proposals;
}
