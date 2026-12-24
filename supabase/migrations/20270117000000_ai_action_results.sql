-- Step 7, lot 2: what an action gives beyond an answer (spec 8.11).
-- - A new entry: its type can be set on the action (null: the entry's own, or one of its space).
-- - Proposals: changes to the entry the action ran on, stored like those of Étoffer, with a kind
--   of their own: values of any field (not only empty ones, the AI was asked) and links.

alter table public.ai_actions
  add column result_type_id uuid references public.entry_types (id) on delete set null,
  add constraint ai_actions_result_type_new_entry
    check (result_type_id is null or output = 'new_entry');
create index ai_actions_result_type_idx on public.ai_actions (result_type_id);

-- As before (20261218000000_ai_settings.sql), with the kind 'action'.
create or replace function public.store_entry_proposals(
  p_entry_id uuid,
  p_kind text,
  p_proposals jsonb default '[]'::jsonb,
  p_origin text default 'app'
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_applied integer;
  v_pending integer;
begin
  if p_kind is null or p_kind not in ('enrich', 'rewrite', 'action') then
    raise exception 'Unknown kind of proposals' using errcode = '22023';
  end if;
  perform 1 from public.entries where id = p_entry_id and deleted_at is null for update;
  if not found then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(coalesce(p_proposals, '[]'::jsonb)) <> 'array' or exists (
    select 1 from jsonb_array_elements(coalesce(p_proposals, '[]'::jsonb)) as p
    where not coalesce(
      case p_kind
        when 'enrich' then
          (p ->> 'op' = 'update_entry' and p ->> 'target_entry_id' = p_entry_id::text
            and p #>> '{payload,only_empty}' = 'true')
          or (p ->> 'op' = 'link' and p #>> '{payload,from,entry_id}' = p_entry_id::text
            and p #>> '{payload,kind}' = 'related_to')
        when 'action' then
          (p ->> 'op' = 'update_entry' and p ->> 'target_entry_id' = p_entry_id::text)
          or (p ->> 'op' = 'link' and p #>> '{payload,from,entry_id}' = p_entry_id::text
            and p #>> '{payload,kind}' = 'related_to')
        else p ->> 'op' = 'rewrite_entry' and p ->> 'target_entry_id' = p_entry_id::text
      end, false)
  ) then
    raise exception 'Unsupported operation' using errcode = '22023';
  end if;

  delete from public.ai_proposals
  where subject_entry_id = p_entry_id and status = 'pending'
    and (op = 'rewrite_entry') = (p_kind = 'rewrite');

  with inserted as (
    insert into public.ai_proposals (
      id, subject_entry_id, origin, op, target_entry_id, payload, preview, reason, quote, position
    )
    select
      coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid()), p_entry_id, p_origin, p ->> 'op',
      nullif(p ->> 'target_entry_id', '')::uuid, coalesce(p -> 'payload', '{}'::jsonb),
      coalesce(p -> 'preview', '{}'::jsonb), coalesce(p ->> 'reason', ''), p ->> 'quote', n
    from jsonb_array_elements(coalesce(p_proposals, '[]'::jsonb)) with ordinality as t(p, n)
    returning id
  )
  select array_agg(id) into v_ids from inserted;

  v_applied := private.apply_automatic(v_ids);
  select count(*) into v_pending
  from public.ai_proposals where id = any(coalesce(v_ids, '{}'::uuid[])) and status = 'pending';

  return jsonb_build_object(
    'ids', to_jsonb(coalesce(v_ids, '{}'::uuid[])), 'applied', v_applied, 'pending', v_pending);
end;
$$;
