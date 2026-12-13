import type { EntryType, FieldDef, Space } from '@damdipedia/shared';

/**
 * Everything the screens read and write. Two implementations: Supabase for the app, and an
 * in-memory one for the screen tests. The same contract tests run against both.
 */
export interface Repo {
  listSpaces(): Promise<Space[]>;
  createSpace(input: SpaceInput): Promise<Space>;
  updateSpace(id: string, patch: SpacePatch): Promise<Space>;
  /** Fails with `space_not_empty` if an entry, even in the trash, has no other space. */
  deleteSpace(id: string): Promise<void>;

  /** All the account's types, system types included. */
  listTypes(): Promise<EntryType[]>;
  createType(input: TypeInput): Promise<EntryType>;
  updateType(id: string, patch: Partial<TypeInput>): Promise<EntryType>;
  /** Fails with `type_in_use` while an entry, even in the trash, has this type. */
  deleteType(id: string): Promise<void>;

  /** Which types each space proposes for its new entries. */
  listTypeSpaces(): Promise<TypeSpace[]>;
  setSpaceTypes(spaceId: string, typeIds: string[]): Promise<void>;

  /** Entries of a space, outside the trash, most recently changed first. */
  listSpaceEntries(spaceId: string): Promise<EntrySummary[]>;
  getEntry(id: string): Promise<EntryDetail | null>;
  /** Also proposes the type in the entry's spaces. Returns the new entry's id. */
  createEntry(input: NewEntry): Promise<string>;
  updateEntry(id: string, patch: EntryPatch): Promise<void>;
  setEntrySpaces(id: string, spaceIds: string[]): Promise<void>;
  trashEntry(id: string): Promise<void>;
}

export interface SpaceInput {
  name: string;
  color: string | null;
  description: string | null;
}

export interface SpacePatch extends Partial<SpaceInput> {
  archived?: boolean;
}

export interface TypeInput {
  name: string;
  icon: string | null;
  fields: FieldDef[];
}

export interface TypeSpace {
  type_id: string;
  space_id: string;
}

export interface EntrySummary {
  id: string;
  type_id: string;
  title: string;
  updated_at: string;
}

export interface EntryDetail {
  id: string;
  type_id: string;
  title: string;
  fields: Record<string, unknown>;
  content: unknown;
  content_text: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  space_ids: string[];
}

export interface NewEntry {
  typeId: string;
  spaceIds: string[];
  title?: string;
}

export interface EntryPatch {
  title?: string;
  fields?: Record<string, unknown>;
  content?: unknown;
  content_text?: string;
}

export type RepoErrorCode =
  | 'network'
  | 'not_found'
  | 'needs_a_space'
  | 'space_not_empty'
  | 'type_in_use'
  | 'invalid'
  | 'unknown';

export class RepoError extends Error {
  readonly code: RepoErrorCode;

  constructor(code: RepoErrorCode, message: string = code) {
    super(message);
    this.name = 'RepoError';
    this.code = code;
  }
}

export function repoErrorCode(error: unknown): RepoErrorCode {
  return error instanceof RepoError ? error.code : 'unknown';
}
