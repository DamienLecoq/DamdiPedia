import {
  canFillFromWeb,
  formatClock,
  LEVEL_NAMES,
  readFieldSources,
  readSkillLevel,
  type FieldDef,
} from '@damdipedia/shared';
import {
  day,
  describeFields,
  difficultiesOf,
  entryTitle,
  LINK_WORDS,
  plain,
} from '../base/describe';
import { shorten } from '../entry/ask';
import { librarianFields } from '../librarian/context';
import type {
  ContextSpace,
  ContextType,
  LibrarianStore,
  SearchHit,
  StoredEntry,
} from '../librarian/store';

/**
 * The base as the connector shows it to Claude (spec 9): real ids, which Claude gives back to the
 * other tools, and a link into the app for every entry, so that it can cite them.
 */

const NOTES_LIMIT = 8000;
const EXCERPT_LIMIT = 300;

export class Base {
  private spacesLoaded: Promise<ContextSpace[]> | null = null;
  private typesLoaded: Promise<ContextType[]> | null = null;

  readonly store: LibrarianStore;
  /** The app's address, without a final slash. */
  readonly appUrl: string;

  constructor(store: LibrarianStore, appUrl: string) {
    this.store = store;
    this.appUrl = appUrl;
  }

  spaces(): Promise<ContextSpace[]> {
    this.spacesLoaded ??= this.store.listSpaces();
    return this.spacesLoaded;
  }

  types(): Promise<ContextType[]> {
    this.typesLoaded ??= this.store.allTypes();
    return this.typesLoaded;
  }

  entryUrl(id: string): string {
    return `${this.appUrl}/fiches/${id}`;
  }

  spaceUrl(id: string): string {
    return `${this.appUrl}/espaces/${id}`;
  }

  dayUrl(day: string): string {
    return `${this.appUrl}/calendrier?jour=${day}`;
  }

  /** A moment of a transcript: the entry opens on the transcript, at that time. */
  momentUrl(entryId: string, transcriptId: string, startS: number): string {
    return `${this.entryUrl(entryId)}?transcription=${transcriptId}&t=${Math.floor(startS)}`;
  }

  async describeMoment(
    hit: SearchHit & { transcript_id: string; start_s: number },
  ): Promise<Record<string, unknown>> {
    return {
      entry_id: hit.entry_id,
      entry_title: await this.title(hit.title, hit.type_id, hit.fields),
      transcript_id: hit.transcript_id,
      recording: hit.file_name ?? '',
      at: formatClock(hit.start_s),
      url: this.momentUrl(hit.entry_id, hit.transcript_id, hit.start_s),
      excerpt: plain(hit.excerpt, EXCERPT_LIMIT),
    };
  }

  pageUrl(entryId: string, fileId: string, page: number | null): string {
    return `${this.entryUrl(entryId)}?fichier=${fileId}${page === null ? '' : `&page=${page}`}`;
  }

  async space(value: string): Promise<ContextSpace | null> {
    const key = value.trim().toLowerCase();
    const spaces = await this.spaces();
    return (
      spaces.find((space) => space.id === value.trim()) ??
      spaces.find((space) => space.name.trim().toLowerCase() === key) ??
      null
    );
  }

  async type(id: string): Promise<ContextType | null> {
    return (await this.types()).find((type) => type.id === id) ?? null;
  }

  async spaceNames(ids: readonly string[]): Promise<string[]> {
    return (await this.spaces()).filter((space) => ids.includes(space.id)).map((s) => s.name);
  }

  /** An entry's name, a session by its day. */
  async title(title: string, typeId: string, fields: Record<string, unknown>): Promise<string> {
    const type = await this.type(typeId);
    return entryTitle(title, type?.system_kind ?? null, fields);
  }

  /** The fields Claude may give a value: their key, label, kind and choices. */
  describeDefs(defs: readonly FieldDef[]): Array<Record<string, unknown>> {
    return librarianFields(defs).map((def) => ({
      key: def.key,
      label: def.label,
      kind: def.kind,
      ...(def.options && def.options.length > 0
        ? { options: def.options.map((option) => option.label) }
        : {}),
      ...(def.unit ? { unit: def.unit } : {}),
      // A public value Claude may look for on the web, and give with its page.
      ...(canFillFromWeb(def) ? { web: true } : {}),
      ...(def.kind === 'entry_ref'
        ? { value: "l'id d'une fiche", ...(def.ref_type_id ? { of_type: def.ref_type_id } : {}) }
        : {}),
    }));
  }

  async describeHit(hit: SearchHit): Promise<Record<string, unknown>> {
    const type = await this.type(hit.type_id);
    return {
      id: hit.entry_id,
      url: this.entryUrl(hit.entry_id),
      title: await this.title(hit.title, hit.type_id, hit.fields),
      type: type?.name ?? '',
      spaces: await this.spaceNames(hit.space_ids),
      fields: describeFields(hit.fields, type?.fields ?? []),
      excerpt: plain(hit.excerpt, EXCERPT_LIMIT),
    };
  }

  async describePage(hit: SearchHit & { file_id: string }): Promise<Record<string, unknown>> {
    return {
      entry_id: hit.entry_id,
      entry_title: await this.title(hit.title, hit.type_id, hit.fields),
      file: hit.file_name ?? '',
      page: hit.page,
      ...(hit.file_kind === 'pptx' ? { slide: true } : {}),
      url: this.pageUrl(hit.entry_id, hit.file_id, hit.page),
      excerpt: plain(hit.excerpt, EXCERPT_LIMIT),
    };
  }

  /** An entry in full: fields, notes, links, and for a skill its level and things to know. */
  async describeEntry(entry: StoredEntry): Promise<Record<string, unknown>> {
    const skill = entry.system_kind === 'skill';
    const [links, items, transcripts] = await Promise.all([
      this.store.entryLinks(entry.id),
      skill ? this.store.skillItems(entry.id) : Promise.resolve([]),
      this.store.entryTranscripts(entry.id),
    ]);
    const described: Record<string, unknown> = {
      id: entry.id,
      url: this.entryUrl(entry.id),
      title: entryTitle(entry.title, entry.system_kind, entry.fields),
      type: entry.type_name,
      type_id: entry.type_id,
      spaces: await this.spaceNames(entry.space_ids),
      fields: describeFields(entry.fields, entry.type_fields),
      ...sourcesOf(entry),
      notes: shorten(entry.content_text, NOTES_LIMIT),
      links: await Promise.all(
        links.map(async (link) => ({
          relation: (LINK_WORDS[link.kind] ?? ['liée à', 'liée à'])[link.outgoing ? 0 : 1],
          id: link.entry_id,
          title: await this.title(link.title, link.type_id, link.fields),
          url: this.entryUrl(link.entry_id),
          ...(day(link.fields.date) ? { date: day(link.fields.date) } : {}),
          ...(difficultiesOf(link.fields).length > 0
            ? { difficulties: difficultiesOf(link.fields) }
            : {}),
        })),
      ),
    };
    if (transcripts.length > 0) {
      described.transcripts = transcripts.map((transcript) => ({
        id: transcript.id,
        recording: transcript.name,
        duration: formatClock(transcript.duration_s),
        ...(transcript.status === 'done'
          ? {}
          : { unfinished: `transcrite jusqu'à ${formatClock(transcript.done_s)}` }),
      }));
    }
    if (skill) {
      described.level = LEVEL_NAMES[readSkillLevel(entry.fields)];
      described.things_to_know = items.map((item) => ({
        id: item.id,
        label: item.label,
        done: item.done,
      }));
    }
    return described;
  }
}

/** The pages the entry's values were found on, by field label: none when there is none. */
function sourcesOf(entry: StoredEntry): { sources?: Record<string, string> } {
  const sources = readFieldSources(entry.fields);
  const described: Record<string, string> = {};
  for (const def of entry.type_fields) {
    const source = sources[def.key];
    if (source) described[def.label] = source.url;
  }
  return Object.keys(described).length > 0 ? { sources: described } : {};
}
