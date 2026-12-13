-- DamdiPedia v2, step 0: the tables used by step 1, row level security, account bootstrap.
-- Conventions (spec 10): uuid ids, owner_id on every data table, RLS "owner_id = auth.uid()".
-- Links between rows use composite foreign keys (id, owner_id), so that a row can only point to
-- rows of the same account.

create extension if not exists unaccent with schema extensions;

-- French full-text search, accents ignored (spec 10.5).
create text search configuration public.french_unaccent (copy = pg_catalog.french);
alter text search configuration public.french_unaccent
  alter mapping for hword, hword_part, word with extensions.unaccent, french_stem;

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Accounts ---------------------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_settings (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  validation jsonb not null default '{}'::jsonb,
  ai jsonb not null default '{}'::jsonb,
  ui jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Spaces and types -------------------------------------------------------------------------------

create table public.spaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  icon text,
  color text,
  description text,
  position double precision not null default 0,
  archived_at timestamptz,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);
create index spaces_owner_position_idx on public.spaces (owner_id, position);

create table public.entry_types (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  icon text,
  color text,
  system_kind text check (system_kind in ('session', 'skill', 'goal', 'source', 'training')),
  fields jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array'),
  display jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);
create unique index entry_types_system_kind_idx
  on public.entry_types (owner_id, system_kind)
  where system_kind is not null;

create table public.type_spaces (
  type_id uuid not null,
  space_id uuid not null,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (type_id, space_id),
  foreign key (type_id, owner_id) references public.entry_types (id, owner_id) on delete cascade,
  foreign key (space_id, owner_id) references public.spaces (id, owner_id) on delete cascade
);
create index type_spaces_space_idx on public.type_spaces (space_id);

-- Entries ----------------------------------------------------------------------------------------

create table public.entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type_id uuid not null,
  title text not null default '',
  fields jsonb not null default '{}'::jsonb check (jsonb_typeof(fields) = 'object'),
  content jsonb,
  content_text text not null default '',
  raw_text text,
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  public_slug text unique,
  search tsvector generated always as (
    setweight(to_tsvector('public.french_unaccent', title), 'A')
    || setweight(jsonb_to_tsvector('public.french_unaccent', fields - '_sources', '["string"]'), 'B')
    || setweight(to_tsvector('public.french_unaccent', content_text), 'C')
  ) stored,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (type_id, owner_id) references public.entry_types (id, owner_id) on delete restrict
);
create index entries_owner_type_idx on public.entries (owner_id, type_id) where deleted_at is null;
create index entries_search_idx on public.entries using gin (search);

create table public.entry_spaces (
  entry_id uuid not null,
  space_id uuid not null,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (entry_id, space_id),
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade,
  foreign key (space_id, owner_id) references public.spaces (id, owner_id) on delete cascade
);
create index entry_spaces_space_idx on public.entry_spaces (space_id);

create table public.relations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  from_id uuid not null,
  to_id uuid not null,
  kind text not null
    check (kind in ('part_of', 'prerequisite_of', 'related_to', 'evidence_for', 'mentions')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (from_id, to_id, kind),
  check (from_id <> to_id),
  foreign key (from_id, owner_id) references public.entries (id, owner_id) on delete cascade,
  foreign key (to_id, owner_id) references public.entries (id, owner_id) on delete cascade
);
create index relations_to_idx on public.relations (to_id);

create table public.entry_versions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entry_id uuid not null,
  snapshot jsonb not null,
  actor text not null check (actor in ('user', 'ai_app', 'ai_mcp', 'import')),
  reason text,
  created_at timestamptz not null default now(),
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade
);
create index entry_versions_entry_idx on public.entry_versions (entry_id, created_at desc);

-- Files ------------------------------------------------------------------------------------------

create table public.files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entry_id uuid not null,
  bucket text not null,
  path text not null,
  name text not null,
  mime text,
  size_bytes bigint check (size_bytes >= 0),
  kind text not null check (kind in ('pdf', 'pptx', 'txt', 'image', 'audio', 'other')),
  extract_status text not null default 'pending'
    check (extract_status in ('pending', 'done', 'failed', 'skipped')),
  page_count integer check (page_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  unique (bucket, path),
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade
);
create index files_entry_idx on public.files (entry_id);

create table public.file_pages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  file_id uuid not null,
  page integer not null check (page >= 1),
  "text" text not null default '',
  search tsvector generated always as (to_tsvector('public.french_unaccent', "text")) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (file_id, page),
  foreign key (file_id, owner_id) references public.files (id, owner_id) on delete cascade
);
create index file_pages_search_idx on public.file_pages using gin (search);

-- Views ------------------------------------------------------------------------------------------

create table public.views (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  space_id uuid,
  type_id uuid,
  name text not null check (length(trim(name)) > 0),
  layout text not null check (
    layout in ('table', 'gallery', 'board', 'tierlist', 'timeline', 'calendar', 'tree', 'path', 'grid')
  ),
  config jsonb not null default '{}'::jsonb,
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (space_id, owner_id) references public.spaces (id, owner_id) on delete cascade,
  foreign key (type_id, owner_id) references public.entry_types (id, owner_id) on delete cascade
);
create index views_space_idx on public.views (space_id, position);

-- updated_at -------------------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'user_settings', 'spaces', 'entry_types', 'entries', 'relations', 'files',
    'file_pages', 'views'
  ] loop
    execute format(
      'create trigger set_updated_at before update on public.%I '
      'for each row execute function public.set_updated_at()',
      t
    );
  end loop;
end;
$$;

-- Row level security -----------------------------------------------------------------------------
-- Grants are explicit: they do not depend on the project's default privileges. Visitors without
-- an account (anon) get nothing.

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'user_settings', 'spaces', 'entry_types', 'type_spaces', 'entries', 'entry_spaces',
    'relations', 'entry_versions', 'files', 'file_pages', 'views'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;

  -- Plain owner tables: the owner reads and writes, nobody else.
  foreach t in array array[
    'spaces', 'type_spaces', 'entries', 'entry_spaces', 'relations', 'files', 'file_pages', 'views'
  ] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy "Owner reads" on public.%I for select to authenticated '
      'using (owner_id = (select auth.uid()))',
      t
    );
    execute format(
      'create policy "Owner inserts" on public.%I for insert to authenticated '
      'with check (owner_id = (select auth.uid()))',
      t
    );
    execute format(
      'create policy "Owner updates" on public.%I for update to authenticated '
      'using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))',
      t
    );
    execute format(
      'create policy "Owner deletes" on public.%I for delete to authenticated '
      'using (owner_id = (select auth.uid()))',
      t
    );
  end loop;
end;
$$;

-- Profiles and settings are created at sign-up; the owner reads and updates them.
grant select, update on public.profiles to authenticated;
create policy "Owner reads" on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy "Owner updates" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

grant select, update on public.user_settings to authenticated;
create policy "Owner reads" on public.user_settings for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner updates" on public.user_settings for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- System types (spec 10.2) can be changed but never deleted.
grant select, insert, update, delete on public.entry_types to authenticated;
create policy "Owner reads" on public.entry_types for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.entry_types for insert to authenticated
  with check (owner_id = (select auth.uid()) and system_kind is null);
create policy "Owner updates" on public.entry_types for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.entry_types for delete to authenticated
  using (owner_id = (select auth.uid()) and system_kind is null);

-- Versions are a history: written once, never changed.
grant select, insert on public.entry_versions to authenticated;
create policy "Owner reads" on public.entry_versions for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.entry_versions for insert to authenticated
  with check (owner_id = (select auth.uid()));

-- Account bootstrap ------------------------------------------------------------------------------
-- Every account gets a profile, its settings and the five system types with their reserved fields
-- (spec 10.2): new accounts through the trigger, existing ones once at the end of this file.

create function public.bootstrap_account(account_id uuid, account_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (account_id, nullif(split_part(coalesce(account_email, ''), '@', 1), ''));

  insert into public.user_settings (owner_id) values (account_id);

  insert into public.entry_types (owner_id, name, icon, system_kind, fields) values
    (account_id, 'Séance', 'notebook-pen', 'session', '[
      {"key": "date", "label": "Date", "kind": "date", "required": true},
      {"key": "duration_min", "label": "Durée", "kind": "number", "unit": "min", "min": 0}
    ]'::jsonb),
    (account_id, 'Compétence', 'sprout', 'skill', '[
      {"key": "level", "label": "Niveau", "kind": "number", "min": 0, "max": 4, "required": true},
      {"key": "level_suggested", "label": "Niveau suggéré", "kind": "number", "min": 0, "max": 4},
      {"key": "level_set_at", "label": "Niveau choisi le", "kind": "date"}
    ]'::jsonb),
    (account_id, 'Objectif', 'flag', 'goal', '[
      {"key": "target_date", "label": "Date visée", "kind": "date"},
      {"key": "status", "label": "Statut", "kind": "status", "required": true, "options": [
        {"value": "open", "label": "Ouvert"},
        {"value": "reached", "label": "Atteint"},
        {"value": "abandoned", "label": "Abandonné"}
      ]}
    ]'::jsonb),
    (account_id, 'Source', 'file-text', 'source', '[
      {"key": "source_kind", "label": "Genre de source", "kind": "select", "required": true, "options": [
        {"value": "pdf", "label": "PDF"},
        {"value": "pptx", "label": "PPTX"},
        {"value": "txt", "label": "Texte"},
        {"value": "mp4", "label": "Vidéo MP4"},
        {"value": "youtube", "label": "YouTube"},
        {"value": "playlist", "label": "Playlist YouTube"},
        {"value": "github", "label": "Repo GitHub"}
      ]},
      {"key": "url", "label": "Lien", "kind": "url"}
    ]'::jsonb),
    (account_id, 'Entraînement', 'dumbbell', 'training', '[
      {"key": "format", "label": "Format", "kind": "select", "options": [
        {"value": "open", "label": "Question ouverte"},
        {"value": "mcq", "label": "QCM"},
        {"value": "flashcard", "label": "Flashcard"},
        {"value": "translation", "label": "Traduction"},
        {"value": "recognition", "label": "Reconnaissance"},
        {"value": "handwriting", "label": "Écriture manuscrite"},
        {"value": "code", "label": "Code"},
        {"value": "reverse_explanation", "label": "Explication inverse"},
        {"value": "practical", "label": "Défi pratique"}
      ]},
      {"key": "generator", "label": "Générateur", "kind": "select", "options": [
        {"value": "ai", "label": "IA"},
        {"value": "local", "label": "Sans IA"}
      ]},
      {"key": "knowledge", "label": "Connaissance", "kind": "select", "options": [
        {"value": "base", "label": "Ta base"},
        {"value": "base_general", "label": "Connaissance générale"}
      ]},
      {"key": "status", "label": "Statut", "kind": "status", "options": [
        {"value": "in_progress", "label": "En cours"},
        {"value": "done", "label": "Terminé"}
      ]},
      {"key": "score", "label": "Score", "kind": "number", "min": 0}
    ]'::jsonb);
end;
$$;

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.bootstrap_account(new.id, new.email);
  return new;
end;
$$;

revoke execute on function public.bootstrap_account(uuid, text) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Accounts created in the dashboard before this migration ran (docs/setup.md, 1.5).
select public.bootstrap_account(u.id, u.email)
from auth.users as u
where not exists (select 1 from public.profiles as p where p.id = u.id);
