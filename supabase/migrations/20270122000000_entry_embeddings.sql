-- Step 11, lot 1: the entries found by their meaning.
-- Each entry gets a meaning print (an embedding made by Gemini, 768 numbers). The Worker keeps
-- them up to date when it searches: entries_to_embed() gives the entries whose print is missing
-- or out of date (their text changed, or the model did); the Worker has Gemini read them and
-- keeps the prints here. search_meaning() gives the entries closest to the print of a question.
-- The prints are not exported: they are made again from the entries.

create extension if not exists vector with schema extensions;

create table public.entry_embeddings (
  entry_id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  model text not null check (length(model) between 1 and 100),
  -- md5 of the text the print was made from: another text asks for a new print.
  text_hash text not null check (length(text_hash) = 32),
  embedding extensions.vector(768) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- An entry of the same account; the print goes with it.
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade
);
create index entry_embeddings_owner_idx on public.entry_embeddings (owner_id);

create trigger set_updated_at before update on public.entry_embeddings
  for each row execute function public.set_updated_at();

alter table public.entry_embeddings enable row level security;
revoke all on public.entry_embeddings from anon;
grant all on public.entry_embeddings to service_role;
grant select, insert, update, delete on public.entry_embeddings to authenticated;
create policy "Owner reads" on public.entry_embeddings for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.entry_embeddings for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.entry_embeddings for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.entry_embeddings for delete to authenticated
  using (owner_id = (select auth.uid()));

-- The entries to read again, the most recently changed first: their title, and the text the print
-- is made from (the type, the fields but links to other entries, the things to know of a skill,
-- the content), cut at 3000 characters; text_hash is what the print will be kept with.
create function public.entries_to_embed(p_model text, p_limit integer default 16)
returns table (entry_id uuid, title text, body text, text_hash text)
language sql
stable
security invoker
set search_path = ''
as $$
  with texts as (
    select e.id, e.title, e.updated_at,
      left(concat_ws(E'\n',
        t.name,
        (
          select string_agg(v.key || ' : ' || v.value, E'\n' order by v.key)
          from (
            select f.key,
              case jsonb_typeof(f.value)
                when 'array' then (
                  select string_agg(a.value #>> '{}', ', ')
                  from jsonb_array_elements(f.value) as a(value)
                  where jsonb_typeof(a.value) in ('string', 'number')
                    and (a.value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-'
                )
                else f.value #>> '{}'
              end as value
            from jsonb_each(e.fields - '_sources') as f(key, value)
            where jsonb_typeof(f.value) in ('string', 'number', 'boolean', 'array')
          ) as v
          where btrim(coalesce(v.value, '')) <> ''
            and v.value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-'
        ),
        (
          select string_agg(i.label, E'\n' order by i.position, i.id)
          from public.skill_items as i
          where i.skill_id = e.id
        ),
        nullif(btrim(e.content_text), '')
      ), 3000) as body
    from public.entries as e
    join public.entry_types as t on t.id = e.type_id
    where e.deleted_at is null
  ),
  hashed as (
    select x.*, md5(x.title || E'\n' || x.body) as text_hash
    from texts as x
  )
  select h.id, h.title, h.body, h.text_hash
  from hashed as h
  left join public.entry_embeddings as m on m.entry_id = h.id
  where m.entry_id is null or m.model <> p_model or m.text_hash <> h.text_hash
  order by h.updated_at desc, h.id
  limit least(greatest(coalesce(p_limit, 16), 1), 100);
$$;

revoke execute on function public.entries_to_embed(text, integer) from public, anon;
grant execute on function public.entries_to_embed(text, integer) to authenticated;

-- The entries closest in meaning to a print (that of a question, made with p_model), closest
-- first, with how close they are (1: the same meaning) and the beginning of their content.
create function public.search_meaning(
  p_embedding extensions.vector,
  p_model text,
  p_space_id uuid default null,
  p_type_id uuid default null,
  p_limit integer default 10
)
returns table (
  entry_id uuid,
  type_id uuid,
  title text,
  fields jsonb,
  space_ids uuid[],
  excerpt text,
  similarity real,
  updated_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select e.id, e.type_id, e.title, e.fields,
    coalesce((select array_agg(s.space_id order by s.created_at)
      from public.entry_spaces as s where s.entry_id = e.id), '{}'),
    left(e.content_text, 160),
    (1 - (m.embedding operator(extensions.<=>) p_embedding))::real,
    e.updated_at
  from public.entry_embeddings as m
  join public.entries as e on e.id = m.entry_id
  where m.model = p_model
    and e.deleted_at is null
    and (p_type_id is null or e.type_id = p_type_id)
    and (p_space_id is null or exists (
      select 1 from public.entry_spaces as s where s.entry_id = e.id and s.space_id = p_space_id))
  order by m.embedding operator(extensions.<=>) p_embedding, e.id
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;

revoke execute on function public.search_meaning(extensions.vector, text, uuid, uuid, integer)
  from public, anon;
grant execute on function public.search_meaning(extensions.vector, text, uuid, uuid, integer)
  to authenticated;
