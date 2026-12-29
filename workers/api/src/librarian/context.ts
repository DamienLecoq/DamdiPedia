import {
  docBlocks,
  librarianAnswerSchema,
  readFieldValue,
  type FieldDef,
  type FieldValue,
  type TableConfig,
} from '@damdipedia/shared';
import { z } from 'zod';
import { profileSection } from '../profile';
import type { PageSummary } from './pages';
import type { ContextEntry, ContextSkill, ContextSpace, ContextType, SessionType } from './store';

/**
 * What the Librarian is given about a capture (spec 8.5, step 1): the spaces, the types with their
 * fields, the entries the text may talk about, the skills with their things to know not checked
 * yet, the AI profile and the user's date and time.
 */
export interface LibrarianContext {
  rawText: string;
  /** The user's local date and time, ISO with its offset. */
  now: string;
  spaces: ContextSpace[];
  types: ContextType[];
  entries: ContextEntry[];
  /** The skills, with their things to know not checked yet (spec 8.5). */
  skills: ContextSkill[];
  /** The space used last time, offered when the text does not say. */
  spaceHint: string | null;
  /** The AI profile in short (spec 8.7). */
  profile: string;
  /** The session types: the default one and those of the apps already recognized (plan, line 54). */
  sessionTypes?: SessionType[];
  /** The title and summary of the pages of the text's links. */
  pages?: PageSummary[];
  /** The photos joined to the capture, sent with the prompt (step 12): how many. */
  photos?: number;
  /** The names of the other files joined to it, which the AI does not read. */
  otherFiles?: string[];
}

/**
 * Short references the AI reads and writes ("s1", "t1", "e1", "k1", "k1.2"), and the ids they
 * stand for.
 */
export interface PromptRefs {
  spaces: Map<string, string>;
  types: Map<string, string>;
  entries: Map<string, string>;
  /** Skills ("k1"). */
  skills: Map<string, string>;
  /** Things to know ("k1.2"). */
  items: Map<string, string>;
}

export interface LibrarianPrompt {
  system: string;
  prompt: string;
  refs: PromptRefs;
  schema: Record<string, unknown>;
}

/** Field kinds the AI can fill: values it writes as text and that the app reads back. */
const FILLABLE_KINDS: ReadonlySet<FieldDef['kind']> = new Set([
  'text',
  'long_text',
  'number',
  'rating20',
  'select',
  'multi_select',
  'status',
  'date',
  'duration',
  'checkbox',
  'url',
  'youtube',
  'github_repo',
  'notebook_link',
]);

export function fillableFields(fields: readonly FieldDef[]): FieldDef[] {
  return fields.filter((def) => FILLABLE_KINDS.has(def.kind));
}

/**
 * Fields the Librarian fills: those values written as text, and links to an entry (entry_ref),
 * written as the reference of an entry given ("e3"). Étoffer, from the base only, does not choose
 * entries for a link.
 */
export function librarianFields(fields: readonly FieldDef[]): FieldDef[] {
  return fields.filter((def) => FILLABLE_KINDS.has(def.kind) || def.kind === 'entry_ref');
}

const SYSTEM = `Tu es le Bibliothécaire de DamdiPedia, le journal de bord personnel d'une seule personne. Elle vient d'écrire ce qu'elle a fait. Tu ranges son texte : une séance dans son journal, et des propositions de changements sur ses fiches. Elle verra chaque proposition et pourra la refuser.

La séance (session)
- space : l'espace dont parle le texte, parmi les espaces donnés. Si le texte ne le dit pas clairement, prends l'espace utilisé la dernière fois, s'il est donné.
- date : le jour de la séance, au format AAAA-MM-JJ. Le texte peut dire « hier » ou « samedi » : compte à partir de la date d'aujourd'hui. Sans indication, c'est aujourd'hui.
- duration_min : la durée en minutes, seulement si le texte la donne (« 45 min », « une heure et demie »). Sinon null.
- summary : le texte réécrit proprement, à la première personne et dans la langue du texte. Corrige l'orthographe et la ponctuation, garde tout ce qu'il dit, n'ajoute rien. Une idée par ligne.
- mentions : les références des fiches dont parle le texte, existantes (e1, e2…) ou nouvelles (n1, n2…).

Les opérations (operations)
- update_entry : une fiche existante (entry : e1, e2…) dont le texte donne une nouvelle valeur de champ. Mets seulement les champs qui changent. Si le texte parle d'une fiche sans rien y changer, mets-la seulement dans mentions.
- create_entry : une chose nouvelle à suivre (un morceau, un livre, un exercice…) qui n'est dans aucune des fiches données. Donne-lui une référence new_ref (n1, n2…), un type parmi ceux donnés (de préférence un type de l'espace de la séance), un titre, les champs que le texte donne, et dans note une phrase de contexte tirée du texte (par exemple « Conseillé par un ami. »), ou null.
- Titre d'une fiche créée : le nom officiel et complet de la chose, comme sur sa jaquette ou sa couverture, et en français s'il a un titre français courant. Si le texte l'abrège ou la surnomme (« SNK », « TOTK », « FMA »), écris le nom officiel (« L'Attaque des Titans ») quand l'abréviation est connue de tous et sans ambiguïté ; en cas de doute, garde les mots du texte.
- Phrase de contexte (note) : écrite proprement, comme on l'écrirait dans une fiche : orthographe et ponctuation corrigées, sans onomatopées, lettres répétées ni familiarités (« meilleur animé du monde mamaaaa » devient « Mon animé préféré. »). Garde le sens, n'ajoute rien.
- Statut : le texte dit souvent où en est la personne sur une chose qu'elle suit, sans nommer le statut. « J'ai enfin X en entier », « je la connais », « fini » : elle a fini ou maîtrise. « Je m'y suis mis » : elle a commencé. « J'arrête » : elle abandonne. Mets alors l'option de statut qui correspond, pour une fiche existante (update_entry) comme pour une fiche créée. Une fiche créée sans indication (on la lui a conseillée, elle a envie de s'y mettre) prend le premier statut, celui du début.
- Ne fais jamais comme si une fiche existait : ce qui n'est pas dans les fiches données se crée. Mais une fiche donnée peut être nommée autrement dans le texte (abréviation, surnom, titre original : « SNK » pour « L'Attaque des Titans ») : c'est alors la même fiche, à modifier, pas à recréer.
- Ne crée pas de fiche pour ce qui ne se suit pas dans le temps, comme une difficulté du moment ou une impression : cela reste dans le résumé.
- Champs : seulement les clés données pour le type de la fiche. Pour un choix, écris exactement une des options proposées. Pour un nombre, le nombre seul, sans unité. Pour une note sur 20, si le texte donne la note sur une autre échelle, recopie-la avec son échelle (« 10/10 », « 4 sur 5 ») : l'app la ramène sur 20. Pour une date, AAAA-MM-JJ. Pour une case à cocher, oui ou non.
- Lien vers une fiche : écris la référence (e1, e2…) d'une fiche existante donnée, du type demandé, quand c'est clairement elle : le texte la nomme, ou la chose en fait partie de façon connue de tous (« Tears of the Kingdom » est un jeu de la série « The Legend of Zelda »). Si la fiche visée n'est pas parmi les fiches données, ou en cas de doute, ne remplis pas ce champ : n'invente jamais de référence, et ne crée pas de fiche pour cela.
- quote : le passage du texte qui motive l'opération, recopié mot pour mot. reason : pourquoi, en quelques mots.
- Mets null dans ce qui ne sert pas à l'opération : entry pour une création ; new_ref, type, title et note pour une modification.
- Si rien d'autre que la séance n'est utile, operations est une liste vide.

Les compétences (evidence et checks)
- Les compétences données sont ce qu'elle apprend ou travaille, avec les choses à savoir qu'elle n'a pas encore cochées.
- evidence : si le texte montre qu'elle a travaillé une compétence donnée (elle s'est exercée, a suivi une leçon, a réussi ou a bloqué dessus), la séance en est une preuve. Donne la référence de la compétence (k1, k2…), et dans note une phrase courte : la difficulté notée (« Difficulté sur le passage Em7 → G. ») ou ce que la séance en montre (« Présentation des katakana vue. »), sinon null. Une preuve par compétence au plus. Rien pour une compétence dont le texte ne parle pas.
- checks : une chose à savoir donnée (k1.1, k2.3…) que le texte dit acquise : elle l'a vue, faite ou réussie. Jamais ce qui bloque encore, ni ce qu'elle compte faire. En cas de doute, ne coche pas.
- difficulties (dans session) : ce qui bloque encore d'après le texte, en quelques mots chacun (« Je bloque sur Em7 → G » donne « passage Em7 → G »). Le plus souvent une liste vide.
- Ne crée jamais de fiche pour une compétence ou une difficulté.
- quote : le passage du texte, recopié mot pour mot. reason : pourquoi, en quelques mots.

Les champs manquants (new_fields)
- Le plus souvent, new_fields est une liste vide.
- Si le texte donne, pour une chose qu'elle suit, une information qui se mesure ou se choisit (une charge en kg, un tempo, une difficulté…) et qu'aucun champ de son type ne garde, tu peux proposer d'ajouter ce champ au type : la référence du type, un nom court (label), et un genre (kind) parmi : text (texte court), number (nombre), rating20 (note sur 20), date, duration (durée), checkbox (case à cocher), url (lien), select (un choix), status (une étape d'avancement). Pour un nombre, son unité (unit) si elle existe, sinon null. Pour un choix ou un statut, les choix (options), du début à la fin.
- Au plus un champ, et seulement pour une information qu'elle donnera sans doute à chaque fois. Jamais pour un détail ponctuel, ni pour ce qu'un champ du type garde déjà.
- quote : le passage du texte qui donne l'information, recopié mot pour mot.

Les photos jointes
- Des photos peuvent accompagner le texte, ou le remplacer : une page de cahier, une capture d'écran, le résumé d'une app, un tableau. Elles sont données dans l'ordre : photo 1, photo 2…
- Lis-les comme le texte : ce qu'elles montrent compte pour la séance (espace, date, durée) comme pour les opérations et les compétences. N'invente rien de ce qu'on n'y lit pas ; une photo illisible ne compte pas.
- summary : ajoute ce qu'elles montrent d'utile, en une ou deux lignes (« Page d'écriture : あ à こ, cinq fois chacun. »), sans les décrire en entier.
- quote : pour ce qui ne vient que d'une photo, une chaîne vide.
- Des autres fichiers joints, tu ne vois que le nom : ne dis rien de leur contenu.

Un texte venu d'une app (app)
- Certains textes sont partagés par une app (de sport, de course, de lecture…) : une signature (« @hevyapp »), un lien vers le site de l'app, une liste régulière (exercices et séries, tours, chapitres). Alors name : le nom de l'app (Hevy, Strava…). Sinon name est une chaîne vide, start_time est null et le reste de app est vide.
- title : le titre que l'app donne à la séance, tel quel. start_time : l'heure de début, si le texte la donne (« à 14:04 »), au format HH:MM.
- summary (dans session) reste court pour un texte d'app : une phrase sur ce qui a été fait (« Séance de tirage : tractions, écarté, tirage et curl marteau. »). Le détail va dans le tableau.
- Si l'app a déjà son type (donné plus bas) : fields donne les valeurs de ses champs (clé et valeur en texte) ; rows donne les lignes de son tableau, une valeur par colonne, dans l'ordre de ses colonnes ; new_type reste vide.
- Sinon, propose son type dans new_type : les champs utiles à chaque séance de cette app (un total, un nombre de records, le lien de la séance…), chacun avec un nom court (label), un genre (kind) parmi : text (texte court), number (nombre), duration (durée), url (lien), son unité pour un nombre, et sa valeur pour cette séance ; puis le tableau du détail : un titre (table_title) et ses colonnes (au plus 8), chacune text ou number, avec son unité pour un nombre. Puis rows comme ci-dessus. Pas de champ pour la date, la durée ni les difficultés : la séance les a déjà.
- Une ligne du tableau par élément (un exercice, un tour, un chapitre…), pas une par série : les séries se résument dans les colonnes (leur nombre, les répétitions de chacune, la charge la plus lourde).
- Les valeurs viennent du texte, ou de la page d'un lien du texte, donnée plus bas (un total, un nombre de records). N'invente rien.

Tu ne supprimes jamais rien et tu n'inventes rien : tout vient du texte et des photos, sauf l'appartenance évidente d'une chose à une fiche donnée, pour un lien vers une fiche.`;

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

/** The user's local day, from an ISO date and time with its offset. */
/** "12 décembre", "1er mars": a day written YYYY-MM-DD, without its year. */
export function dayAndMonth(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  if (!month || !day) return date;
  return `${day === 1 ? '1er' : day} ${MONTHS[month - 1] ?? ''}`;
}

export function localDate(now: string): string {
  return now.slice(0, 10);
}

/** "samedi 13 décembre 2026, 18 h 42", read from the local ISO time without converting it. */
export function describeNow(now: string): string {
  const [year, month, day] = localDate(now).split('-').map(Number);
  if (!year || !month || !day) return now;
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? '';
  const time = /T(\d{2}):(\d{2})/.exec(now);
  const date = `${weekday} ${day === 1 ? '1er' : day} ${MONTHS[month - 1] ?? ''} ${year}`;
  return time ? `${date}, ${Number(time[1])} h ${time[2]}` : date;
}

function quoted(values: readonly string[]): string {
  return values.map((value) => `« ${value} »`).join(', ');
}

export function describeKind(def: FieldDef): string {
  const options = quoted((def.options ?? []).map((option) => option.label));
  switch (def.kind) {
    case 'text':
      return 'texte court';
    case 'long_text':
      return 'texte long';
    case 'number': {
      const unit = def.unit ? ` en ${def.unit}` : '';
      if (def.min !== undefined && def.max !== undefined) {
        return `nombre${unit}, de ${def.min} à ${def.max}`;
      }
      if (def.min !== undefined) return `nombre${unit}, au moins ${def.min}`;
      if (def.max !== undefined) return `nombre${unit}, au plus ${def.max}`;
      return `nombre${unit}`;
    }
    case 'rating20':
      return 'note sur 20';
    case 'select':
      return `un choix parmi ${options}`;
    case 'status':
      return `un statut parmi ${options}, du début à la fin`;
    case 'multi_select':
      return `un ou plusieurs choix parmi ${options}, séparés par des virgules`;
    case 'date':
      return 'date AAAA-MM-JJ';
    case 'duration':
      return 'durée en minutes';
    case 'checkbox':
      return 'case à cocher : oui ou non';
    default:
      return 'lien (adresse web)';
  }
}

function shorten(text: string, length: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
}

/** A stored value as the AI reads it: an option by its label, a box as oui or non. */
export function describeValue(def: FieldDef, value: FieldValue): string {
  const label = (option: string) =>
    def.options?.find((candidate) => candidate.value === option)?.label ?? option;
  if (Array.isArray(value)) return value.map(label).join(', ');
  if (typeof value === 'boolean') return value ? 'oui' : 'non';
  if (typeof value === 'number') return def.unit ? `${value} ${def.unit}` : String(value);
  if (def.kind === 'select' || def.kind === 'status') return label(value);
  return shorten(value, 150);
}

function list(lines: string[], empty: string): string {
  return lines.length > 0 ? lines.join('\n') : empty;
}

let baseSchema: Record<string, unknown> | undefined;

/** Field kinds the Librarian may propose to add: what it can describe in a few words. */
export const NEW_FIELD_KINDS = [
  'text',
  'number',
  'rating20',
  'date',
  'duration',
  'checkbox',
  'url',
  'select',
  'status',
] as const;

/** Field kinds of the session type of an app: what an app's text gives. */
export const APP_FIELD_KINDS = ['text', 'number', 'duration', 'url'] as const;

type SchemaNode = Record<string, unknown> & {
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  required?: string[];
};

/**
 * The JSON Schema of the answer, with the space of the session restricted to the given ones and
 * the kinds of new fields to those the app knows.
 */
function answerSchema(spaceRefs: string[]): Record<string, unknown> {
  baseSchema ??= z.toJSONSchema(librarianAnswerSchema) as Record<string, unknown>;
  const schema = structuredClone(baseSchema) as SchemaNode;
  const space = schema.properties?.session?.properties?.space;
  if (space && spaceRefs.length > 0) space.enum = spaceRefs;
  const newField = schema.properties?.new_fields?.items;
  const kind = newField?.properties?.kind;
  if (kind) kind.enum = [...NEW_FIELD_KINDS];
  // Optional for the answers read before, always asked to the AI.
  if (schema.properties?.app && !schema.required?.includes('app')) {
    schema.required = [...(schema.required ?? []), 'app'];
  }
  const appKind =
    schema.properties?.app?.properties?.new_type?.properties?.fields?.items?.properties?.kind;
  if (appKind) appKind.enum = [...APP_FIELD_KINDS];
  return schema;
}

/** At most this many things to know listed for one skill: the first not checked, in their order. */
export const ITEMS_PER_SKILL = 15;

export function buildLibrarianPrompt(context: LibrarianContext): LibrarianPrompt {
  const refs: PromptRefs = {
    spaces: new Map(),
    types: new Map(),
    entries: new Map(),
    skills: new Map(),
    items: new Map(),
  };
  const spaceRef = new Map<string, string>();
  const typeRef = new Map<string, string>();

  context.spaces.forEach((space, index) => {
    const ref = `s${index + 1}`;
    refs.spaces.set(ref, space.id);
    spaceRef.set(space.id, ref);
  });
  context.types.forEach((type, index) => {
    const ref = `t${index + 1}`;
    refs.types.set(ref, type.id);
    typeRef.set(type.id, ref);
  });

  const spaceRefs = (ids: readonly string[]) =>
    ids
      .map((id) => spaceRef.get(id))
      .filter((ref): ref is string => ref !== undefined)
      .join(', ');

  const spaces = context.spaces.map((space, index) => {
    const description = space.description?.trim();
    return `- s${index + 1} : ${space.name}${description ? ` (${shorten(description, 150)})` : ''}`;
  });

  const typesById = new Map(context.types.map((type) => [type.id, type]));
  // Every entry has its reference before any is described: a link may point to one given later.
  const entryRef = new Map<string, string>();
  for (const entry of context.entries) {
    if (!typesById.has(entry.type_id) || entryRef.has(entry.id)) continue;
    const ref = `e${entryRef.size + 1}`;
    entryRef.set(entry.id, ref);
    refs.entries.set(ref, entry.id);
  }

  const kindOf = (def: FieldDef): string => {
    if (def.kind !== 'entry_ref') return describeKind(def);
    const target = def.ref_type_id ? typesById.get(def.ref_type_id) : undefined;
    return target
      ? `lien vers une fiche de type ${target.name} (${typeRef.get(target.id) ?? ''}) : la référence d'une fiche donnée de ce type`
      : "lien vers une fiche : la référence d'une fiche donnée";
  };
  const valueOf = (def: FieldDef, value: FieldValue): string | undefined => {
    if (def.kind !== 'entry_ref') return describeValue(def, value);
    return typeof value === 'string' ? entryRef.get(value) : undefined;
  };

  const types = context.types.map((type, index) => {
    const where = spaceRefs(type.space_ids);
    const fields = librarianFields(type.fields).map(
      (def) => `  - ${def.key} (« ${def.label} ») : ${kindOf(def)}`,
    );
    return [
      `- t${index + 1} : ${type.name}${where ? ` (espaces : ${where})` : ''}`,
      fields.length > 0 ? fields.join('\n') : '  - aucun champ',
    ].join('\n');
  });

  const entries: string[] = [];
  const described = new Set<string>();
  for (const entry of context.entries) {
    const type = typesById.get(entry.type_id);
    const ref = entryRef.get(entry.id);
    if (!type || !ref || described.has(entry.id)) continue;
    described.add(entry.id);
    const values = librarianFields(type.fields).flatMap((def) => {
      const value = readFieldValue(def, entry.fields[def.key]);
      const text = value === undefined ? undefined : valueOf(def, value);
      return text === undefined ? [] : [`${def.key} : ${text}`];
    });
    const where = spaceRefs(entry.space_ids);
    entries.push(
      `- ${ref} : « ${shorten(entry.title, 120) || 'Sans titre'} », ${type.name} (${typeRef.get(type.id) ?? ''})` +
        `${where ? `, espaces : ${where}` : ''}${values.length > 0 ? ` ; ${values.join(' ; ')}` : ''}`,
    );
  }

  const skills = context.skills.map((skill, index) => {
    const ref = `k${index + 1}`;
    refs.skills.set(ref, skill.id);
    const items = skill.items.slice(0, ITEMS_PER_SKILL).map((item, itemIndex) => {
      const itemRef = `${ref}.${itemIndex + 1}`;
      refs.items.set(itemRef, item.id);
      return `${itemRef} « ${shorten(item.label, 120)} »`;
    });
    const where = spaceRefs(skill.space_ids);
    return (
      `- ${ref} : ${shorten(skill.title, 120) || 'Sans titre'}${where ? ` (espaces : ${where})` : ''}` +
      ` ; ${items.length > 0 ? `à savoir : ${items.join(', ')}` : 'rien à cocher'}`
    );
  });

  const appTypes = (context.sessionTypes ?? []).flatMap((type) =>
    type.app === null ? [] : [describeAppType(type, context.sessionTypes ?? [])],
  );
  const pages = (context.pages ?? []).map(
    (page) =>
      `- ${page.url} : ${[page.title && `« ${page.title} »`, page.description].filter(Boolean).join(' ; ')}`,
  );

  const hint = context.spaceHint ? spaceRef.get(context.spaceHint) : undefined;
  const prompt = [
    ...profileSection(context.profile),
    `Aujourd'hui : ${describeNow(context.now)} (${localDate(context.now)}).`,
    `Espaces :\n${list(spaces, '(aucun)')}`,
    ...(hint ? [`Espace utilisé la dernière fois : ${hint}.`] : []),
    `Types de fiches :\n${list(types, '(aucun)')}`,
    `Fiches existantes dont le texte parle peut-être :\n${list(entries, '(aucune)')}`,
    `Compétences :\n${list(skills, '(aucune)')}`,
    ...(appTypes.length > 0
      ? [`Types de séance des apps déjà reconnues :\n${appTypes.join('\n')}`]
      : []),
    ...(pages.length > 0
      ? [`Pages des liens du texte (ce qu'elles disent d'elles-mêmes) :\n${pages.join('\n')}`]
      : []),
    ...attachmentLines(context),
    context.rawText.trim() === ''
      ? "Le texte : aucun, le récit n'est que ses fichiers joints."
      : `Le texte :\n<<<\n${context.rawText.trim()}\n>>>`,
  ].join('\n\n');

  return { system: SYSTEM, prompt, refs, schema: answerSchema([...refs.spaces.keys()]) };
}

/** « 2 photos jointes, dans l'ordre. », « Fichiers joints, que tu ne lis pas : cours.pdf. » */
function attachmentLines(context: LibrarianContext): string[] {
  const lines: string[] = [];
  const photos = context.photos ?? 0;
  if (photos === 1) lines.push('Une photo est jointe au récit.');
  else if (photos > 1) lines.push(`${photos} photos sont jointes au récit, dans l'ordre.`);
  const others = (context.otherFiles ?? []).map((name) => `« ${name} »`);
  if (others.length > 0) {
    lines.push(`Fichiers joints, que tu ne lis pas : ${others.join(', ')}.`);
  }
  return lines;
}

/** The table of a session type's detail: the first of its template. */
export function appTable(type: Pick<SessionType, 'template'>): TableConfig | null {
  const table = docBlocks(type.template).find((block) => block.kind === 'table');
  return table && table.kind === 'table' && table.config.columns.length > 0 ? table.config : null;
}

/** The keys of the fields every session has: those of the default session type. */
export function baseSessionKeys(types: readonly SessionType[]): Set<string> {
  const base = types.find((type) => type.app === null);
  return new Set([
    'date',
    'duration_min',
    'difficulties',
    ...(base?.fields ?? []).map((def) => def.key),
  ]);
}

/** « - Hevy : type « Séance Hevy » ; champs : volume (« Volume ») : nombre en kg ; tableau … » */
function describeAppType(type: SessionType, types: readonly SessionType[]): string {
  const base = baseSessionKeys(types);
  const fields = fillableFields(type.fields)
    .filter((def) => !base.has(def.key))
    .map((def) => `${def.key} (« ${def.label} ») : ${describeKind(def)}`);
  const table = appTable(type);
  const columns = table?.columns.map((column) =>
    column.kind === 'number'
      ? `${column.label} (nombre${column.unit ? ` en ${column.unit}` : ''})`
      : column.label,
  );
  return [
    `- ${type.app ?? ''} : type « ${type.name} »`,
    `champs : ${fields.length > 0 ? fields.join(', ') : 'aucun'}`,
    `tableau : ${columns ? `« ${table?.title || 'Détail'} », colonnes ${columns.join(' | ')}` : 'aucun'}`,
  ].join(' ; ');
}
