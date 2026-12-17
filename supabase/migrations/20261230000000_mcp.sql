-- DamdiPedia v2, step 4 lot 2: the connector for Claude (spec 9).
--
-- Claude signs in through the OAuth 2.1 server of Supabase Auth: its access token is the user's,
-- with the OAuth client's id in the claim client_id. Its requests run with the user's rights
-- (RLS). What it writes is traced with the actor ai_mcp:
-- - a session it tells is a capture with the origin 'mcp', filed at once (spec 8.4);
-- - what it proposes waits (origin 'mcp'), and is applied only when the user agrees in the
--   conversation (spec 9: apply_proposals); the versions it keeps have the actor ai_mcp;
-- - a change made with its token outside these tools keeps an ai_mcp version too.

-- A request made with a token given to an OAuth client (Claude), not by the app.
create function private.is_mcp()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'client_id', '') <> '';
$$;

revoke execute on function private.is_mcp() from public;
grant execute on function private.is_mcp() to authenticated, service_role;

create or replace function private.keep_entry_version()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_latest record;
begin
  select created_at, reason into v_latest
  from public.entry_versions
  where entry_id = old.id
  order by created_at desc, id desc
  limit 1;

  -- The change kept its own version (the AI, a restore, an undo).
  if v_latest.created_at = now() then
    return null;
  end if;
  -- Within an editing session, unless the change before it kept a version (it came from the AI,
  -- a restore or an undo: the state it left is worth keeping).
  if old.updated_at > now() - interval '10 minutes'
    and (v_latest.created_at is distinct from old.updated_at or v_latest.reason = 'edit') then
    return null;
  end if;

  -- The owner's id, not auth.uid(): the API Worker may write with the service role.
  insert into public.entry_versions (owner_id, entry_id, snapshot, actor, reason)
  values (old.owner_id, old.id,
    jsonb_build_object('title', old.title, 'fields', old.fields, 'content', old.content,
      'content_text', old.content_text, 'raw_text', old.raw_text),
    case when private.is_mcp() then 'ai_mcp' else 'user' end, 'edit');
  return null;
end;
$$;

-- What Claude proposes (propose_changes), checked by the Worker: entries to create or change,
-- links, evidence and things to know to check. With a session (one it told, or any other), the
-- proposals belong to its capture: evidence starts from that session, and the app shows them for
-- review with the capture. Without one, they wait on their own; those nobody decided on for a week
-- are dropped. Nothing is applied here. Returns the proposals' ids, in order.
create function public.store_mcp_proposals(
  p_proposals jsonb,
  p_session_id uuid default null
)
returns uuid[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_capture public.captures;
  v_start integer := 0;
  v_ids uuid[];
begin
  if jsonb_typeof(coalesce(p_proposals, 'null'::jsonb)) <> 'array'
    or jsonb_array_length(p_proposals) = 0
    or exists (
      select 1 from jsonb_array_elements(p_proposals) as p
      where coalesce(p ->> 'op', '') not in (
        'create_entry', 'update_entry', 'link', 'add_evidence', 'check_item')
    ) then
    raise exception 'Unsupported operation' using errcode = '22023';
  end if;

  if p_session_id is not null then
    select c.* into v_capture from public.captures as c
    where c.session_entry_id = p_session_id
    for update;
    if not found then
      raise exception 'Session not found' using errcode = 'P0002';
    end if;
    select coalesce(max(position), 0) into v_start
    from public.ai_proposals where capture_id = v_capture.id;
  elsif exists (
    select 1 from jsonb_array_elements(p_proposals) as p where p ->> 'op' = 'add_evidence'
  ) then
    raise exception 'Evidence starts from a session' using errcode = '22023';
  end if;

  delete from public.ai_proposals
  where origin = 'mcp' and status = 'pending' and capture_id is null
    and subject_entry_id is null and created_at < now() - interval '7 days';

  with inserted as (
    insert into public.ai_proposals (
      id, capture_id, origin, op, target_entry_id, payload, preview, reason, quote, position
    )
    select
      coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid()), v_capture.id, 'mcp',
      p ->> 'op', nullif(p ->> 'target_entry_id', '')::uuid, coalesce(p -> 'payload', '{}'::jsonb),
      coalesce(p -> 'preview', '{}'::jsonb), coalesce(p ->> 'reason', ''), p ->> 'quote',
      v_start + n
    from jsonb_array_elements(p_proposals) with ordinality as t(p, n)
    returning id, position
  )
  select array_agg(id order by position) into v_ids from inserted;

  -- A capture filed already waits again for its review.
  if v_capture.id is not null and v_capture.status = 'done' then
    update public.captures set status = 'proposed' where id = v_capture.id;
  end if;

  return v_ids;
end;
$$;

-- Applies proposals of Claude the user agreed to in the conversation (apply_proposals), in one
-- transaction: entries first, then what points to them. All must be Claude's and still waiting.
-- A capture with nothing left to decide is filed. Returns what each proposal became.
create function public.apply_mcp_proposals(p_ids uuid[])
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if coalesce(cardinality(p_ids), 0) = 0 then
    raise exception 'No proposal given' using errcode = '22023';
  end if;
  if (
    select count(*) from public.ai_proposals
    where id = any(p_ids) and origin = 'mcp' and status = 'pending'
  ) <> (select count(distinct id) from unnest(p_ids) as t(id)) then
    raise exception 'These proposals are already decided, or not Claude''s'
      using errcode = '23514', hint = 'proposal_decided';
  end if;

  for v_id in
    select p.id from public.ai_proposals as p
    where p.id = any(p_ids)
    order by private.op_rank(p.op), p.position
  loop
    perform private.apply_proposal(v_id, '{}'::jsonb);
  end loop;

  update public.captures as c
  set status = 'done'
  where c.status = 'proposed'
    and c.id in (select p.capture_id from public.ai_proposals as p where p.id = any(p_ids))
    and not exists (
      select 1 from public.ai_proposals as p where p.capture_id = c.id and p.status = 'pending');

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'op', p.op, 'status', p.status, 'result', p.result) order by p.position), '[]')
    from public.ai_proposals as p
    where p.id = any(p_ids)
  );
end;
$$;

revoke execute on function public.store_mcp_proposals(jsonb, uuid) from public, anon;
revoke execute on function public.apply_mcp_proposals(uuid[]) from public, anon;
grant execute on function public.store_mcp_proposals(jsonb, uuid) to authenticated;
grant execute on function public.apply_mcp_proposals(uuid[]) to authenticated;
