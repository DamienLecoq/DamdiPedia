import {
  formatClock,
  lineAbout,
  SOURCE_PATH_LIMITS,
  sourcePathAnswerSchema,
  type PathResource,
  type PathSkill,
  type SaidLine,
  type SourcePath,
  type SourcePathAnswer,
  type SourcePathDraft,
  type SourcePathRequest,
} from '@damdipedia/shared';
import { z } from 'zod';
import { askAi, EntryAiError, shorten, type EntryAiDeps } from '../entry/ask';
import type {
  SkillTree,
  SourceLesson,
  StoredEntry,
  StoredTranscript,
  TranscriptWithSegments,
} from '../librarian/store';
import { profileSection } from '../profile';
import { momentsOf, type Moment } from './moments';

/**
 * A path of skills built from a source (step 4, added lot): the AI reads the lessons of a playlist
 * or the pages of the files of an entry, and proposes skills with their things to know, each
 * pointing to what teaches it. Mode base_general (spec 8.3): what does not come from the source
 * says so. A long source is read in parts, then the parts are brought together in one last call.
 * Nothing is stored: the app shows the path, and creates what the user keeps.
 */

export const FEATURE = 'source_path';

/** A lesson, a page or a moment of a recording, as the AI sees it: L3, P12, M4. */
export interface SourceUnit {
  ref: string;
  /** « Leçon 3 : les particules », « kana.pdf, p. 3 », « cours-1.mp4, 12:40 ». */
  label: string;
  text: string;
  resource: PathResource;
  /** For a moment of a recording: what it is a moment of, and its lines. */
  said?: { name: string; lines: readonly SaidLine[] };
}

export interface SourceContext {
  source: StoredEntry;
  spaceName: string;
  profile: string;
  units: SourceUnit[];
  /** The source has more than SOURCE_PATH_LIMITS.units lessons, pages or moments. */
  cut: boolean;
  tree: SkillTree;
}

const L = SOURCE_PATH_LIMITS;

const SYSTEM = `Tu es le Coach de DamdiPedia, le journal de bord personnel d'une seule personne. Elle a importé une source (une playlist de vidéos, ou un document) et te demande d'en tirer un parcours d'apprentissage complet : des compétences, avec leurs choses à savoir, chacune renvoyant à ce qui l'enseigne dans la source.

La source
- Elle est découpée en morceaux référencés : L1, L2… pour les leçons d'une playlist, dans leur ordre ; P1, P2… pour les pages ou diapositives d'un fichier ; M1, M2… pour les moments d'un cours enregistré ou de la vidéo d'une leçon (sa transcription, quelques minutes chacun, avec leur horaire), dans leur ordre ; ceux de la vidéo d'une leçon suivent cette leçon. Quand une leçon a sa transcription, ses choses à savoir viennent de ce qui y est dit, et renvoient à ses moments plutôt qu'à la leçon.
- Chaque chose à savoir donne dans resources les références des morceaux qui l'enseignent ou la font pratiquer (une à trois, la principale d'abord) ; une liste vide seulement si rien dans la source n'en parle.
- Couvre toute la source, dans son ordre : chaque leçon ou partie qui apprend quelque chose sert à au moins une chose à savoir. Laisse de côté ce qui n'apprend rien (présentation de la chaîne, remerciements, publicités, liens).
- N'invente pas le contenu d'un morceau : un titre seul dit ce qu'il enseigne, pas plus.

Le parcours : des chapitres, puis des compétences
- Ta réponse a deux niveaux : chapters, puis dans chaque chapitre ses skills, puis dans chaque compétence ses items.
- Les chapitres suivent les grandes parties de la source, dans son ordre (l'écriture, les bases de la grammaire, les verbes…). Un chapitre n'a pas de choses à savoir à lui : elles sont dans ses compétences. Prévois plusieurs chapitres dès que la source a plusieurs parties ; une playlist de 100 leçons en compte souvent 5 à 12.
- Dans chaque chapitre, des compétences fines : une par leçon, ou par petit groupe de 2 à 4 leçons consécutives sur le même sujet ; pour un document, une par section de quelques pages. Vise à peu près une compétence pour une à trois leçons : une playlist de 30 leçons donne une quinzaine de compétences ou plus, pas cinq.
- Chaque compétence a 2 à 8 choses à savoir, tirées de ses leçons : ce qu'on sait faire après les avoir vues. Ne mets pas une leçon par chose à savoir dans une grosse compétence : découpe plutôt en compétences.
- after d'un chapitre : les chapitres à travailler avant (souvent le précédent, quand il s'appuie dessus). after d'une compétence : les compétences de son chapitre à travailler avant, quand l'ordre de la source compte.
- Titres : un chapitre porte le nom de sa partie (« Système d'écriture ») ; une compétence, le sujet de ses leçons (« Hiragana : lignes A à SA »). Les choses à savoir sont courtes, comme une case à cocher (« Lire la ligne か », « La particule は »).
- Les compétences déjà là dans l'espace ont une référence s1, s2… Si une compétence proposée est l'une d'elles, donne sa référence et recopie son titre, plutôt que d'en créer une du même nom. Une compétence déjà là peut aussi servir de chapitre.
- Leurs choses à savoir déjà notées ont une référence s1.1, s1.2… Quand un morceau enseigne ou fait pratiquer l'une d'elles (une vidéo de plus, une page d'exercices, un autre cours), ne l'écris pas de nouveau : mets dans la compétence un item avec existing à sa référence, son intitulé recopié, et resources. C'est ainsi qu'une nouvelle source étend un parcours déjà là. existing est null pour une nouvelle chose à savoir.
- Les nouveaux chapitres ont une référence c1, c2…, les nouvelles compétences k1, k2… : chacun la sienne.
- Au plus ${L.skills} compétences en tout, chapitres compris, et ${L.items} choses à savoir par compétence.

Ta connaissance générale
- Tu peux ajouter une chose à savoir qui manque pour que le parcours tienne : general à true et resources vide. Avec parcimonie.
- general à false pour tout ce qui vient de la source.

intro : une ou deux phrases sur ce que couvre la source et l'idée du parcours. En français, en tutoyant.`;

const PART = (index: number, total: number) =>
  `Tu ne vois que la partie ${index} sur ${total} de la source : propose le parcours de cette partie seulement. Les parties seront réunies ensuite.`;

const MERGE = `Tu as lu la source en plusieurs parties, et proposé un parcours pour chacune. Réunis-les en un seul parcours, avec les mêmes règles :
- garde les deux niveaux : fusionne un chapitre coupé entre deux parties, sans fusionner les compétences fines de leçons différentes ;
- fusionne seulement les compétences qui portent vraiment sur le même sujet, en gardant l'ordre de la source ;
- garde les références des morceaux (L…, P…) telles quelles, et celles des compétences et choses à savoir déjà là (s1, s1.3) ;
- les références des parties sont préfixées par leur partie (p2c1, p2k3) : dans ta réponse, donne aux nouveaux chapitres des références c1, c2… et aux nouvelles compétences k1, k2…, toutes uniques ;
- reprends les liens after avec ces nouvelles références.`;

function resourceKey(resource: PathResource): string {
  return [
    resource.entry_id,
    resource.file_id,
    resource.page,
    resource.transcript_id,
    resource.start_s,
  ].join('|');
}

/** Two labels for the same thing: case, spaces and width set aside. */
function same(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function lessonLabel(title: string, order: number | null, index: number): string {
  const name = shorten(title, 120) || 'Sans titre';
  return /^le[çc]on\b/i.test(name) ? name : `Leçon ${order ?? index + 1} : ${name}`;
}

/** A moment of a recording as a resource: « cours-1.mp4, 12:40 », to the second. */
function momentResource(
  entryId: string,
  transcriptId: string,
  name: string,
  startS: number,
): PathResource {
  return {
    entry_id: entryId,
    file_id: null,
    page: null,
    transcript_id: transcriptId,
    start_s: Math.floor(startS),
    label: `${shorten(name, 120)}, ${formatClock(startS)}`,
  };
}

/** A moment of a recording, as the AI reads it. */
function momentUnit(
  ref: string,
  entryId: string,
  transcriptId: string,
  name: string,
  moment: Moment,
): SourceUnit {
  const resource = momentResource(entryId, transcriptId, name, moment.start_s);
  return {
    ref,
    label: resource.label,
    text: moment.text,
    resource,
    said: { name, lines: moment.lines },
  };
}

/** Segments read of one transcript: about ten hours of course. */
const SEGMENTS_READ = 10_000;

/**
 * Characters of the transcripts of a playlist's lessons, all lessons together: what the AI reads
 * at most, the lessons' descriptions set aside. Each lesson gets the same share, its first moments.
 */
const LESSON_TRANSCRIPT_CHARS = Math.floor(L.chunkChars * L.chunks * 0.9);

/** The moments of the transcripts of each lesson, each lesson within its share. */
function lessonMoments(
  lessons: SourceLesson[],
  transcripts: TranscriptWithSegments[],
): Map<string, (Moment & { transcript: StoredTranscript })[]> {
  const byLesson = new Map<string, (Moment & { transcript: StoredTranscript })[]>();
  for (const { transcript, segments } of transcripts) {
    const moments = momentsOf(segments, L.unitChars).map((one) => ({ transcript, ...one }));
    byLesson.set(transcript.entry_id, [...(byLesson.get(transcript.entry_id) ?? []), ...moments]);
  }
  const described = lessons.reduce(
    (sum, lesson) => sum + Math.min(lesson.text.length, L.unitChars),
    0,
  );
  const share = Math.floor(
    Math.max(LESSON_TRANSCRIPT_CHARS - described, 0) / Math.max(byLesson.size, 1),
  );
  for (const [lessonId, moments] of byLesson) {
    let used = 0;
    const kept = moments.filter((moment, index) => {
      used += moment.text.length;
      return index === 0 || used <= share;
    });
    byLesson.set(lessonId, kept);
  }
  return byLesson;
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
  const [lessons, pages, transcripts, tree, profile] = await Promise.all([
    playlist ? store.sourceLessons(source.id) : Promise.resolve([]),
    store.entryPages(source.id, L.units + 1),
    store.entryTranscripts(source.id),
    store.skillTree(space.id),
    store.getProfile(),
  ]);
  const [segments, lessonTranscripts] = await Promise.all([
    Promise.all(
      transcripts.map((transcript) => store.transcriptSegments(transcript.id, SEGMENTS_READ)),
    ),
    // The transcripts of the lessons' videos (lot added to step 4), in a few calls.
    lessons.length > 0
      ? store.entriesTranscripts(
          lessons.map((lesson) => lesson.id),
          SEGMENTS_READ,
        )
      : Promise.resolve([]),
  ]);
  const momentsByLesson = lessonMoments(lessons, lessonTranscripts);

  const units: SourceUnit[] = [];
  let moment = 0;
  lessons.forEach((lesson, index) => {
    const label = lessonLabel(lesson.title, lesson.order, index);
    units.push({
      ref: `L${index + 1}`,
      label,
      text: shorten(lesson.text, L.unitChars),
      resource: {
        entry_id: lesson.id,
        file_id: null,
        page: null,
        transcript_id: null,
        start_s: null,
        label,
      },
    });
    for (const one of momentsByLesson.get(lesson.id) ?? []) {
      moment += 1;
      units.push(momentUnit(`M${moment}`, lesson.id, one.transcript.id, label, one));
    }
  });
  pages.forEach((page, index) => {
    const label = `${page.file_name}, ${page.kind === 'pptx' ? 'diapo.' : 'p.'} ${page.page}`;
    units.push({
      ref: `P${index + 1}`,
      label,
      text: shorten(page.text, L.unitChars),
      resource: {
        entry_id: source.id,
        file_id: page.file_id,
        page: page.page,
        transcript_id: null,
        start_s: null,
        label,
      },
    });
  });
  transcripts.forEach((transcript, index) => {
    for (const one of momentsOf(segments[index] ?? [], L.unitChars)) {
      moment += 1;
      units.push(momentUnit(`M${moment}`, source.id, transcript.id, transcript.name, one));
    }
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

/** The lessons, pages or moments, in parts the AI reads in one call each; the last ones may be left out. */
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

/** Things to know of a skill already there that the AI sees, each with its reference (s1.3). */
const ITEMS_SHOWN = 40;

/** The things to know already there, by their reference: s1.3, the third of s1. */
export function existingItemRefs(
  tree: SkillTree,
): Map<string, { id: string; label: string; skillId: string }> {
  const refs = new Map<string, { id: string; label: string; skillId: string }>();
  for (const [ref, skill] of existingRefs(tree)) {
    skill.items.slice(0, ITEMS_SHOWN).forEach((item, index) => {
      refs.set(`${ref}.${index + 1}`, { id: item.id, label: item.label, skillId: skill.id });
    });
  }
  return refs;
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
          const items = skill.items
            .slice(0, ITEMS_SHOWN)
            .map((item, index) => `${ref}.${index + 1} « ${item.label} »`);
          return `- ${ref} : « ${skill.title} »${parentTitle ? `, partie de « ${parentTitle} »` : ''}${
            items.length > 0 ? ` ; déjà notées : ${items.join(', ')}` : ''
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

/** A ref of a part's path, unique among the parts: k3 of part 2 becomes p2k3; s… stay. */
function partRef(ref: string, index: number): string {
  const trimmed = ref.trim();
  return /^[ck]\d+$/i.test(trimmed) ? `p${index + 1}${trimmed}` : trimmed;
}

/** The parts' paths, as the last call reads them. */
function describeAnswer(answer: SourcePathAnswer, index: number): string {
  const after = (refs: string[]) =>
    refs.length > 0 ? ` (après ${refs.map((ref) => partRef(ref, index)).join(', ')})` : '';
  const chapters = answer.chapters.map((chapter) => {
    const skills = chapter.skills.map((skill) => {
      const items = skill.items.map(
        (item) =>
          `    - ${item.existing ? `${item.existing} ` : ''}« ${item.label} » → ${item.resources.length > 0 ? item.resources.join(', ') : 'rien'}${item.general ? ' (connaissance générale)' : ''}`,
      );
      return [
        `  - ${partRef(skill.ref, index)} « ${skill.title} »${after(skill.after)}`,
        ...items,
      ].join('\n');
    });
    return [
      `- chapitre ${partRef(chapter.ref, index)} « ${chapter.title} »${after(chapter.after)}`,
      ...skills,
    ].join('\n');
  });
  return `Partie ${index + 1} : ${answer.intro}\n${chapters.join('\n')}`;
}

/**
 * The answer as one list of skills: a chapter of several skills becomes their unit; a chapter of
 * one skill is that skill alone, and what pointed to the chapter points to it.
 */
export function flattenAnswer(answer: SourcePathAnswer): SourcePathDraft {
  const alias = new Map<string, string>();
  const skills: SourcePathDraft['skills'] = [];
  for (const chapter of answer.chapters) {
    const [only] = chapter.skills;
    if (chapter.skills.length === 0) continue;
    if (chapter.skills.length === 1 && only) {
      alias.set(chapter.ref, only.ref);
      skills.push({ ...only, part_of: null, after: [...chapter.after, ...only.after] });
      continue;
    }
    skills.push({
      ref: chapter.ref,
      title: chapter.title,
      part_of: null,
      after: chapter.after,
      items: [],
    });
    for (const skill of chapter.skills) skills.push({ ...skill, part_of: chapter.ref });
  }
  return {
    intro: answer.intro,
    skills: skills.map((skill) => ({
      ...skill,
      after: skill.after.map((ref) => alias.get(ref) ?? ref),
    })),
  };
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
  answer: SourcePathDraft,
  units: SourceUnit[],
  tree: SkillTree,
  newId: () => string,
  truncated: boolean,
): SourcePath {
  const byRef = new Map(units.map((unit) => [unit.ref, unit]));
  const existing = existingRefs(tree);
  const existingById = new Map(tree.skills.map((skill) => [skill.id, skill]));
  const existingByTitle = new Map(tree.skills.map((skill) => [same(skill.title), skill]));
  const itemRefs = existingItemRefs(tree);

  type Item = PathSkill['items'][number];
  interface Draft {
    skill: PathSkill;
    /** The labels of the things to know already there, and of the new ones. */
    known: Map<string, { id: string; label: string } | null>;
    /** The items that add resources to a thing to know already there, by its id. */
    attached: Map<string, Item>;
    partOf: string | null;
    after: string[];
  }
  const drafts: Draft[] = [];
  const byAnswerRef = new Map<string, Draft>();
  const byExisting = new Map<string, Draft>();
  const byNewTitle = new Map<string, Draft>();

  function draftOf(
    old: SkillTree['skills'][number] | undefined,
    title: string,
    proposed: { part_of: string | null; after: string[] } | null,
  ): Draft {
    const draft: Draft = {
      skill: {
        id: newId(),
        existing_id: old?.id ?? null,
        title: old ? old.title : title,
        part_of: null,
        after: [],
        items: [],
      },
      known: new Map(
        (old?.items ?? []).map((item) => [same(item.label), { id: item.id, label: item.label }]),
      ),
      attached: new Map(),
      partOf: proposed?.part_of?.trim() || null,
      after: (proposed?.after ?? []).map((value) => value.trim()),
    };
    drafts.push(draft);
    if (old) byExisting.set(old.id, draft);
    else byNewTitle.set(same(title), draft);
    return draft;
  }

  /**
   * The resources named, each once, as many as a thing to know can get. A moment of a recording
   * leads to the sentence about it: the moment the AI read lasts a few minutes.
   */
  function resourcesOf(refs: string[], about: string): PathResource[] {
    const seen = new Set<string>();
    const resources: PathResource[] = [];
    for (const ref of refs) {
      const unit = byRef.get(ref.trim());
      const line = unit?.said && lineAbout(unit.said.lines, [{ text: about, weight: 1 }]);
      const resource =
        unit?.said && unit.resource.transcript_id && line
          ? momentResource(
              unit.resource.entry_id,
              unit.resource.transcript_id,
              unit.said.name,
              line.start_s,
            )
          : unit?.resource;
      const key = resource && resourceKey(resource);
      if (!resource || !key || seen.has(key) || resources.length >= L.resources) continue;
      seen.add(key);
      resources.push(resource);
    }
    return resources;
  }

  /** Resources for a thing to know already there: in the draft of its own skill. */
  function attach(skillId: string, target: { id: string; label: string }, add: PathResource[]) {
    const old = existingById.get(skillId);
    const draft = byExisting.get(skillId) ?? (old ? draftOf(old, old.title, null) : undefined);
    if (!draft) return;
    const item = draft.attached.get(target.id);
    if (item) {
      for (const resource of add) {
        const known = item.resources.some((other) => resourceKey(other) === resourceKey(resource));
        if (!known && item.resources.length < L.resources) item.resources.push(resource);
      }
      return;
    }
    if (draft.skill.items.length >= L.items) return;
    const created: Item = {
      label: target.label,
      existing_item_id: target.id,
      resources: [...add],
      general: false,
    };
    draft.attached.set(target.id, created);
    draft.skill.items.push(created);
  }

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
      draft = draftOf(old, title, proposed);
    } else if (draft.partOf === null && draft.after.length === 0) {
      // A skill first met through a thing to know of it: its links come with the skill itself.
      draft.partOf = proposed.part_of?.trim() || null;
      draft.after = proposed.after.map((value) => value.trim());
    }
    if (ref !== '') byAnswerRef.set(ref, draft);

    for (const item of proposed.items) {
      const named = item.existing ? itemRefs.get(item.existing.trim()) : undefined;
      const label = shorten(item.label, L.label);
      const resources = resourcesOf(item.resources, named?.label ?? label);
      const known = label === '' ? undefined : draft.known.get(same(label));
      if (named) {
        if (resources.length > 0) attach(named.skillId, named, resources);
        continue;
      }
      if (known !== undefined) {
        // A thing to know already there, under its own words: it gets the resources.
        if (known !== null && draft.skill.existing_id !== null && resources.length > 0) {
          attach(draft.skill.existing_id, known, resources);
        }
        continue;
      }
      if (label === '' || draft.skill.items.length >= L.items) continue;
      draft.known.set(same(label), null);
      // A thing to know nothing in the source teaches comes from general knowledge.
      draft.skill.items.push({
        label,
        existing_item_id: null,
        resources,
        general: item.general || resources.length === 0,
      });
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
    checkSourcePath(
      flattenAnswer(sourcePathAnswerSchema.parse(data)),
      read,
      context.tree,
      deps.newId,
      truncated,
    );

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
