import {
  SOURCE_PATH_LIMITS,
  sourcePathAnswerSchema,
  type PathResource,
  type PathSkill,
  type SourcePath,
  type SourcePathAnswer,
  type SourcePathRequest,
} from '@damdipedia/shared';
import { z } from 'zod';
import { askAi, EntryAiError, shorten, type EntryAiDeps } from '../entry/ask';
import type { SkillTree, StoredEntry } from '../librarian/store';
import { profileSection } from '../profile';

/**
 * A path of skills built from a source (step 4, added lot): the AI reads the lessons of a playlist
 * or the pages of the files of an entry, and proposes skills with their things to know, each
 * pointing to what teaches it. Mode base_general (spec 8.3): what does not come from the source
 * says so. A long source is read in parts, then the parts are brought together in one last call.
 * Nothing is stored: the app shows the path, and creates what the user keeps.
 */

export const FEATURE = 'source_path';

/** A lesson or a page, as the AI sees it: L3, P12. */
export interface SourceUnit {
  ref: string;
  /** « Leçon 3 : les particules », « kana.pdf, p. 3 ». */
  label: string;
  text: string;
  resource: PathResource;
}

export interface SourceContext {
  source: StoredEntry;
  spaceName: string;
  profile: string;
  units: SourceUnit[];
  /** The source has more than SOURCE_PATH_LIMITS.units lessons or pages. */
  cut: boolean;
  tree: SkillTree;
}

const L = SOURCE_PATH_LIMITS;

const SYSTEM = `Tu es le Coach de DamdiPedia, le journal de bord personnel d'une seule personne. Elle a importé une source (une playlist de vidéos, ou un document) et te demande d'en tirer un parcours d'apprentissage complet : des compétences, avec leurs choses à savoir, chacune renvoyant à ce qui l'enseigne dans la source.

La source
- Elle est découpée en morceaux référencés : L1, L2… pour les leçons d'une playlist, dans leur ordre ; P1, P2… pour les pages ou diapositives d'un fichier.
- Chaque chose à savoir donne dans resource la référence du morceau qui l'enseigne (le premier, s'il y en a plusieurs) ; null seulement si rien dans la source ne l'enseigne.
- Couvre toute la source, dans son ordre : chaque leçon ou partie qui apprend quelque chose sert à au moins une chose à savoir. Laisse de côté ce qui n'apprend rien (présentation de la chaîne, remerciements, publicités, liens).
- N'invente pas le contenu d'un morceau : un titre seul dit ce qu'il enseigne, pas plus.

Le parcours : des chapitres, puis des compétences
- Deux niveaux, pas plus. D'abord des chapitres, qui suivent les grandes parties de la source dans son ordre (l'écriture, les bases de la grammaire, les verbes…). Un chapitre est une unité : une compétence sans chose à savoir à elle, dont d'autres font partie (part_of vers lui).
- Dans chaque chapitre, des compétences fines : une par leçon, ou par petit groupe de 2 à 4 leçons consécutives sur le même sujet ; pour un document, une par section de quelques pages. Vise à peu près une compétence pour une à trois leçons : une playlist de 30 leçons donne une quinzaine de compétences ou plus, pas cinq.
- Chaque compétence a 2 à 8 choses à savoir, tirées de ses leçons : ce qu'on sait faire après les avoir vues. Ne mets pas une leçon par chose à savoir dans une grosse compétence : découpe plutôt en compétences.
- Un chapitre d'une ou deux leçons peut rester une seule compétence, sans unité.
- after : les compétences à travailler avant. Dans un chapitre, une compétence suit la précédente quand l'ordre de la source compte. Un chapitre suit le précédent (after entre les deux unités) quand il s'appuie dessus.
- Titres : un chapitre porte le nom de sa partie (« Système d'écriture ») ; une compétence, le sujet de ses leçons (« Hiragana : lignes A à SA »). Les choses à savoir sont courtes, comme une case à cocher (« Lire la ligne か », « La particule は »).
- Les compétences déjà là dans l'espace ont une référence s1, s2… Si une chose à savoir y a sa place, mets-la dans cette compétence (sa référence, son titre recopié) plutôt que d'en créer une du même nom, et ne répète pas ses choses à savoir déjà notées. Une compétence déjà là peut aussi servir de chapitre, ou être suivie par une nouvelle.
- Les nouvelles compétences ont une référence k1, k2…, chacune la sienne.
- Au plus ${L.skills} compétences en tout, chapitres compris, et ${L.items} choses à savoir par compétence.

Ta connaissance générale
- Tu peux ajouter une chose à savoir qui manque pour que le parcours tienne : general à true et resource à null. Avec parcimonie.
- general à false pour tout ce qui vient de la source.

intro : une ou deux phrases sur ce que couvre la source et l'idée du parcours. En français, en tutoyant.`;

const PART = (index: number, total: number) =>
  `Tu ne vois que la partie ${index} sur ${total} de la source : propose le parcours de cette partie seulement. Les parties seront réunies ensuite.`;

const MERGE = `Tu as lu la source en plusieurs parties, et proposé un parcours pour chacune. Réunis-les en un seul parcours, avec les mêmes règles :
- garde les deux niveaux : fusionne les chapitres qui se suivent d'une partie à l'autre, sans fusionner les compétences fines de leçons différentes ;
- fusionne seulement les compétences qui portent vraiment sur le même sujet, en gardant l'ordre de la source ;
- garde les références des morceaux (L…, P…) telles quelles, et celles des compétences déjà là (s…) ;
- donne aux nouvelles compétences des références k1, k2… uniques ;
- reprends les liens (part_of, after) avec ces références.`;

function quoted(values: readonly string[]): string {
  return values.map((value) => `« ${value} »`).join(', ');
}

/** Two labels for the same thing: case, spaces and width set aside. */
function same(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function lessonLabel(title: string, order: number | null, index: number): string {
  const name = shorten(title, 120) || 'Sans titre';
  return /^le[çc]on\b/i.test(name) ? name : `Leçon ${order ?? index + 1} : ${name}`;
}

export async function loadSourceContext(
  deps: EntryAiDeps,
  request: SourcePathRequest,
): Promise<SourceContext> {
  const { store } = deps;
  const [source, spaces] = await Promise.all([
    store.getEntry(request.source_id),
    store.listSpaces(),
  ]);
  const space = spaces.find((candidate) => candidate.id === request.space_id);
  if (!source || source.deleted_at !== null || !space) throw new EntryAiError('not_found');

  const playlist = source.system_kind === 'source' && source.fields.source_kind === 'playlist';
  const [lessons, pages, tree, profile] = await Promise.all([
    playlist ? store.sourceLessons(source.id) : Promise.resolve([]),
    store.entryPages(source.id, L.units + 1),
    store.skillTree(space.id),
    store.getProfile(),
  ]);

  const units: SourceUnit[] = [];
  lessons.forEach((lesson, index) => {
    const label = lessonLabel(lesson.title, lesson.order, index);
    units.push({
      ref: `L${index + 1}`,
      label,
      text: shorten(lesson.text, L.unitChars),
      resource: { entry_id: lesson.id, file_id: null, page: null, label },
    });
  });
  pages.forEach((page, index) => {
    const label = `${page.file_name}, ${page.kind === 'pptx' ? 'diapo.' : 'p.'} ${page.page}`;
    units.push({
      ref: `P${index + 1}`,
      label,
      text: shorten(page.text, L.unitChars),
      resource: { entry_id: source.id, file_id: page.file_id, page: page.page, label },
    });
  });
  if (units.length === 0) throw new EntryAiError('not_enrichable');

  return {
    source,
    spaceName: space.name,
    profile,
    units: units.slice(0, L.units),
    cut: units.length > L.units,
    tree,
  };
}

/** The lessons or pages, in parts the AI reads in one call each; the last ones may be left out. */
export function splitUnits(units: SourceUnit[]): { parts: SourceUnit[][]; cut: boolean } {
  const parts: SourceUnit[][] = [];
  let current: SourceUnit[] = [];
  let size = 0;
  for (const unit of units) {
    const length = unit.label.length + unit.text.length + 16;
    if (current.length > 0 && size + length > L.chunkChars) {
      parts.push(current);
      current = [];
      size = 0;
    }
    current.push(unit);
    size += length;
  }
  if (current.length > 0) parts.push(current);
  return { parts: parts.slice(0, L.chunks), cut: parts.length > L.chunks };
}

/** The skills already in the space: s1, s2… */
export function existingRefs(tree: SkillTree): Map<string, SkillTree['skills'][number]> {
  const refs = new Map<string, SkillTree['skills'][number]>();
  tree.skills.forEach((skill, index) => refs.set(`s${index + 1}`, skill));
  return refs;
}

function contextLines(context: SourceContext): string[] {
  const { source, tree } = context;
  const refs = existingRefs(tree);
  const titles = new Map(tree.skills.map((skill) => [skill.id, skill.title]));
  const lines = [
    ...profileSection(context.profile),
    `La source : « ${shorten(source.title, 160) || 'Sans titre'} » (${source.type_name}), dans l'espace « ${context.spaceName} ».`,
  ];
  if (refs.size === 0) {
    lines.push("Compétences déjà là dans l'espace : (aucune)");
  } else {
    lines.push(
      `Compétences déjà là dans l'espace :\n${[...refs]
        .map(([ref, skill]) => {
          const parent = tree.links.find(
            (link) => link.kind === 'part_of' && link.from_id === skill.id,
          );
          const parentTitle = parent ? titles.get(parent.to_id) : undefined;
          const items = skill.items.map((item) => item.label);
          return `- ${ref} : « ${skill.title} »${parentTitle ? `, partie de « ${parentTitle} »` : ''}${
            items.length > 0 ? ` ; déjà notées : ${quoted(items.slice(0, 30))}` : ''
          }`;
        })
        .join('\n')}`,
    );
  }
  return lines;
}

function unitLines(units: SourceUnit[]): string {
  return units
    .map((unit) => {
      const text = unit.text.trim();
      return text === '' ? `${unit.ref} — ${unit.label}` : `${unit.ref} — ${unit.label}\n${text}`;
    })
    .join('\n\n');
}

const SCHEMA = z.toJSONSchema(sourcePathAnswerSchema);

export function buildSourcePrompt(
  context: SourceContext,
  part: SourceUnit[],
  index: number,
  total: number,
): { system: string; prompt: string; schema: Record<string, unknown> } {
  const lines = contextLines(context);
  if (total > 1) lines.push(PART(index, total));
  lines.push(`Les morceaux de la source :\n<<<\n${unitLines(part)}\n>>>`);
  return { system: SYSTEM, prompt: lines.join('\n\n'), schema: SCHEMA };
}

/** The parts' paths, as the last call reads them. */
function describeAnswer(answer: SourcePathAnswer, index: number): string {
  const skills = answer.skills.map((skill) => {
    const links = [
      skill.part_of ? `partie de ${skill.part_of}` : '',
      skill.after.length > 0 ? `après ${skill.after.join(', ')}` : '',
    ].filter(Boolean);
    const items = skill.items.map(
      (item) =>
        `  - « ${item.label} » → ${item.resource ?? 'null'}${item.general ? ' (connaissance générale)' : ''}`,
    );
    return [
      `- ${skill.ref} « ${skill.title} »${links.length > 0 ? ` (${links.join(' ; ')})` : ''}`,
      ...items,
    ].join('\n');
  });
  return `Partie ${index + 1} : ${answer.intro}\n${skills.join('\n')}`;
}

export function buildMergePrompt(
  context: SourceContext,
  units: SourceUnit[],
  answers: SourcePathAnswer[],
): { system: string; prompt: string; schema: Record<string, unknown> } {
  const lines = contextLines(context);
  lines.push(
    MERGE,
    `Les morceaux de la source, sans leur texte :\n${units.map((unit) => `${unit.ref} — ${unit.label}`).join('\n')}`,
    `Les parcours des parties :\n<<<\n${answers.map(describeAnswer).join('\n\n')}\n>>>`,
  );
  return { system: SYSTEM, prompt: lines.join('\n\n'), schema: SCHEMA };
}

/**
 * What is kept of the AI's path: skills with a title, things to know each once (a thing an existing
 * skill already has is left out), resources the source has, links between skills of the path. A
 * new skill named like one already there completes it. Skills with nothing to add and no part are
 * left out; a path without any thing to know is a bad answer.
 */
export function checkSourcePath(
  answer: SourcePathAnswer,
  units: SourceUnit[],
  tree: SkillTree,
  newId: () => string,
  truncated: boolean,
): SourcePath {
  const byRef = new Map(units.map((unit) => [unit.ref, unit.resource]));
  const existing = existingRefs(tree);
  const existingByTitle = new Map(tree.skills.map((skill) => [same(skill.title), skill]));

  interface Draft {
    skill: PathSkill;
    known: Set<string>;
    partOf: string | null;
    after: string[];
  }
  const drafts: Draft[] = [];
  const byAnswerRef = new Map<string, Draft>();
  const byExisting = new Map<string, Draft>();
  const byNewTitle = new Map<string, Draft>();

  for (const proposed of answer.skills) {
    const ref = proposed.ref.trim();
    const title = shorten(proposed.title, L.title);
    const old = existing.get(ref) ?? (title !== '' ? existingByTitle.get(same(title)) : undefined);
    let draft =
      byAnswerRef.get(ref) ??
      (old ? byExisting.get(old.id) : title !== '' ? byNewTitle.get(same(title)) : undefined);
    if (!draft) {
      if (!old && title === '') continue;
      if (!old && drafts.filter((d) => d.skill.existing_id === null).length >= L.skills) continue;
      draft = {
        skill: {
          id: newId(),
          existing_id: old?.id ?? null,
          title: old ? old.title : title,
          part_of: null,
          after: [],
          items: [],
        },
        known: new Set((old?.items ?? []).map((item) => same(item.label))),
        partOf: proposed.part_of?.trim() || null,
        after: proposed.after.map((value) => value.trim()),
      };
      drafts.push(draft);
      if (old) byExisting.set(old.id, draft);
      else byNewTitle.set(same(title), draft);
    }
    if (ref !== '') byAnswerRef.set(ref, draft);

    for (const item of proposed.items) {
      const label = shorten(item.label, L.label);
      if (label === '' || draft.known.has(same(label)) || draft.skill.items.length >= L.items) {
        continue;
      }
      draft.known.add(same(label));
      const resource = item.resource === null ? null : (byRef.get(item.resource.trim()) ?? null);
      // A thing to know nothing in the source teaches comes from general knowledge.
      draft.skill.items.push({ label, resource, general: item.general || resource === null });
    }
  }

  // The links, by the answer's references, once every skill is known.
  const idOf = (ref: string | null) => (ref === null ? undefined : byAnswerRef.get(ref)?.skill.id);
  for (const draft of drafts) {
    const parent = idOf(draft.partOf);
    draft.skill.part_of = parent !== undefined && parent !== draft.skill.id ? parent : null;
    draft.skill.after = [
      ...new Set(draft.after.map(idOf).filter((id): id is string => id !== undefined)),
    ].filter((id) => id !== draft.skill.id);
  }

  // A skill with nothing to add stays only as the unit of others, at any depth.
  const parentOf = new Map(drafts.map((draft) => [draft.skill.id, draft.skill.part_of]));
  const needed = new Set<string>();
  for (const draft of drafts) {
    if (draft.skill.items.length === 0) continue;
    let id: string | null | undefined = draft.skill.id;
    while (id && !needed.has(id)) {
      needed.add(id);
      id = parentOf.get(id);
    }
  }
  const kept = drafts.filter((draft) => needed.has(draft.skill.id)).slice(0, L.skills);
  const ids = new Set(kept.map((draft) => draft.skill.id));
  const skills = kept.map(({ skill }) => ({
    ...skill,
    part_of: skill.part_of !== null && ids.has(skill.part_of) ? skill.part_of : null,
    after: skill.after.filter((id) => ids.has(id)),
  }));
  if (!skills.some((skill) => skill.items.length > 0)) throw new Error('A path without anything');
  return { intro: shorten(answer.intro, L.intro), skills, truncated };
}

export async function buildSourcePath(
  deps: EntryAiDeps,
  request: SourcePathRequest,
): Promise<SourcePath> {
  const context = await loadSourceContext(deps, request);
  const { parts, cut } = splitUnits(context.units);
  const read = parts.flat();
  const truncated = context.cut || cut;
  const check = (data: unknown) =>
    checkSourcePath(sourcePathAnswerSchema.parse(data), read, context.tree, deps.newId, truncated);

  if (parts.length === 1) {
    return askAi(deps, FEATURE, buildSourcePrompt(context, read, 1, 1), check);
  }
  // Each part on its own, at once: the free quota counts calls by the minute.
  const answers = await Promise.all(
    parts.map((part, index) =>
      askAi(deps, FEATURE, buildSourcePrompt(context, part, index + 1, parts.length), (data) =>
        sourcePathAnswerSchema.parse(data),
      ),
    ),
  );
  return askAi(deps, FEATURE, buildMergePrompt(context, read, answers), check);
}
