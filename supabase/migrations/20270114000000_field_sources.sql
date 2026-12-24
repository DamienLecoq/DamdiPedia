-- DamdiPedia v2, step 6, lot 8: values found on the web, with their page (spec 10.3).
-- Claude, through the connector, looks a public value up on the web (a game's average length, its
-- price, its mark in the press) and proposes it with the page that gives it. An entry keeps these
-- pages in fields._sources, by field key: {"_sources": {"duree_moyenne": {"url": …, "date": …}}}.
-- Applying a proposal merged its fields over the entry's at the top level, which replaced all the
-- sources by the new ones. Now the sources merge key by key, and a value changed without a source
-- loses the one it had: it no longer comes from that page.

-- As before (20270111000000_type_templates.sql), with the sources merged.
create or replace function private.apply_proposal(p_id uuid, p_edit jsonb default '{}'::jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_proposal public.ai_proposals;
  v_payload jsonb;
  v_entry public.entries;
  v_entry_id uuid;
  v_version_id uuid;
  v_result jsonb;
  v_fields jsonb;
  v_field jsonb;
  v_from uuid;
  v_to uuid;
  v_relation_id uuid;
  v_item public.skill_items;
begin
  select * into v_proposal from public.ai_proposals where id = p_id for update;
  if not found then
    raise exception 'Proposal not found' using errcode = 'P0002';
  end if;
  if v_proposal.status <> 'pending' then
    raise exception 'This proposal is already decided'
      using errcode = '23514', hint = 'proposal_decided';
  end if;

  v_payload := v_proposal.payload;
  if coalesce(p_edit, '{}'::jsonb) ? 'title' then
    v_payload := jsonb_set(v_payload, '{title}', p_edit -> 'title');
  end if;
  if jsonb_typeof(p_edit -> 'fields') = 'object' then
    v_payload := jsonb_set(
      v_payload, '{fields}', coalesce(v_payload -> 'fields', '{}'::jsonb) || (p_edit -> 'fields'));
  end if;

  case v_proposal.op
    when 'create_entry' then
      v_entry_id := public.create_entry(
        nullif(v_payload ->> 'type_id', '')::uuid,
        array(select jsonb_array_elements_text(coalesce(v_payload -> 'space_ids', '[]'::jsonb)))::uuid[],
        btrim(coalesce(v_payload ->> 'title', '')),
        jsonb_strip_nulls(coalesce(v_payload -> 'fields', '{}'::jsonb))
      );
      if jsonb_typeof(v_payload -> 'content') = 'object' then
        -- The captured text first, then the blocks of the type's template, if it has one.
        update public.entries
        set content = case
            when jsonb_typeof(content -> 'content') = 'array'
              and jsonb_typeof(v_payload -> 'content' -> 'content') = 'array'
              then jsonb_set(
                v_payload -> 'content', '{content}',
                (v_payload -> 'content' -> 'content') || (content -> 'content'))
            else v_payload -> 'content'
          end,
          content_text = coalesce(v_payload ->> 'content_text', '')
        where id = v_entry_id;
      end if;
      update public.ai_proposals
      set status = 'applied', decided_at = now(), payload = v_payload,
        result = jsonb_build_object('entry_id', v_entry_id)
      where id = p_id;

    when 'update_entry', 'rewrite_entry' then
      select * into v_entry from public.entries as e
      where e.id = v_proposal.target_entry_id and e.deleted_at is null
      for update;
      if not found then
        raise exception 'Entry not found' using errcode = 'P0002';
      end if;
      -- A rewrite is made from a text: if the text changed since, it would drop the new words.
      if v_proposal.op = 'rewrite_entry'
        and v_entry.content_text is distinct from coalesce(v_payload ->> 'before_text', '') then
        raise exception 'The entry changed since the AI read it'
          using errcode = '23514', hint = 'entry_changed';
      end if;

      -- The entry's state before the change stays in its history.
      insert into public.entry_versions (entry_id, snapshot, actor, reason)
      values (
        v_entry.id,
        jsonb_build_object('title', v_entry.title, 'fields', v_entry.fields,
          'content', v_entry.content, 'content_text', v_entry.content_text,
          'raw_text', v_entry.raw_text),
        case v_proposal.origin when 'mcp' then 'ai_mcp' else 'ai_app' end,
        case
          when v_proposal.op = 'rewrite_entry' then 'rewrite'
          when v_proposal.capture_id is null then 'enrich'
          else 'librarian'
        end
      )
      returning id into v_version_id;

      if v_proposal.op = 'rewrite_entry' then
        -- The words as typed stay beside the clean text (spec P6): the first ones, if the entry
        -- was rewritten before. Every state stays in the history.
        update public.entries
        set content = v_payload -> 'content',
          content_text = coalesce(v_payload ->> 'content_text', ''),
          raw_text = coalesce(raw_text, v_entry.content_text)
        where id = v_entry.id;
        v_result := jsonb_build_object('version_id', v_version_id);
      elsif coalesce(v_payload ->> 'only_empty', '') = 'true' then
        -- Étoffer fills empty fields only: a value given meanwhile is kept.
        select coalesce(jsonb_object_agg(t.key, t.value), '{}'::jsonb) into v_fields
        from jsonb_each(coalesce(v_payload -> 'fields', '{}'::jsonb)) as t(key, value)
        where t.value <> 'null'::jsonb
          and coalesce(v_entry.fields -> t.key, 'null'::jsonb)
            in ('null'::jsonb, '""'::jsonb, '[]'::jsonb);
        update public.entries set fields = fields || v_fields where id = v_entry.id;
        v_result := jsonb_build_object('version_id', v_version_id, 'filled', v_fields);
      else
        v_fields := coalesce(v_payload -> 'fields', '{}'::jsonb);
        -- The pages the values come from, key by key: the new ones, and the old ones of the values
        -- left as they were.
        v_field := (coalesce(v_entry.fields -> '_sources', '{}'::jsonb)
            - array(select jsonb_object_keys(v_fields)))
          || coalesce(v_fields -> '_sources', '{}'::jsonb);
        update public.entries
        set fields = jsonb_strip_nulls(case
            when v_field = '{}'::jsonb then (fields || (v_fields - '_sources')) - '_sources'
            else fields || (v_fields - '_sources') || jsonb_build_object('_sources', v_field)
          end)
        where id = v_entry.id;
        v_result := jsonb_build_object('version_id', v_version_id);
      end if;
      update public.ai_proposals
      set status = 'applied', decided_at = now(), payload = v_payload, result = v_result
      where id = p_id;

    when 'add_field' then
      select t.fields into v_fields from public.entry_types as t
      where t.id = nullif(v_payload ->> 'type_id', '')::uuid and t.system_kind is null
      for update;
      if not found then
        raise exception 'Type not found' using errcode = 'P0002';
      end if;
      v_field := v_payload -> 'field';
      if jsonb_typeof(v_field) is distinct from 'object' or coalesce(v_field ->> 'key', '') = ''
        or coalesce(btrim(v_field ->> 'label'), '') = '' then
        raise exception 'A field needs a key and a label' using errcode = '22023';
      end if;
      if exists (
        select 1 from jsonb_array_elements(v_fields) as f
        where f ->> 'key' = v_field ->> 'key'
          or lower(btrim(f ->> 'label')) = lower(btrim(v_field ->> 'label'))
      ) then
        -- Added meanwhile: there is nothing left to do.
        update public.ai_proposals set status = 'rejected', decided_at = now() where id = p_id;
        return;
      end if;
      update public.entry_types set fields = fields || jsonb_build_array(v_field)
      where id = (v_payload ->> 'type_id')::uuid;
      update public.ai_proposals
      set status = 'applied', decided_at = now(),
        result = jsonb_build_object('type_id', v_payload ->> 'type_id', 'key', v_field ->> 'key')
      where id = p_id;

    when 'link' then
      v_from := private.resolve_ref(v_payload -> 'from', v_proposal.capture_id);
      v_to := private.resolve_ref(v_payload -> 'to', v_proposal.capture_id);
      if v_from is null or v_to is null or v_from = v_to then
        -- One end was not created (its proposal was refused): there is nothing to link.
        update public.ai_proposals set status = 'rejected', decided_at = now() where id = p_id;
        return;
      end if;
      insert into public.relations (from_id, to_id, kind, note)
      values (v_from, v_to, coalesce(v_payload ->> 'kind', 'mentions'), v_payload ->> 'note')
      on conflict (from_id, to_id, kind) do nothing
      returning id into v_relation_id;
      -- A link that already existed is not removed by an undo.
      update public.ai_proposals
      set status = 'applied', decided_at = now(),
        result = jsonb_build_object('relation_id', v_relation_id)
      where id = p_id;

    when 'add_evidence' then
      v_from := private.resolve_ref('{"session": true}'::jsonb, v_proposal.capture_id);
      select e.id into v_to from public.entries as e
      join public.entry_types as t on t.id = e.type_id and t.system_kind = 'skill'
      where e.id = nullif(v_payload ->> 'skill_id', '')::uuid and e.deleted_at is null;
      if v_from is null or v_to is null then
        update public.ai_proposals set status = 'rejected', decided_at = now() where id = p_id;
        return;
      end if;
      insert into public.relations (from_id, to_id, kind, note)
      values (v_from, v_to, 'evidence_for', nullif(btrim(coalesce(v_payload ->> 'note', '')), ''))
      on conflict (from_id, to_id, kind) do nothing
      returning id into v_relation_id;
      -- Evidence given before is not removed by an undo.
      update public.ai_proposals
      set status = 'applied', decided_at = now(),
        result = jsonb_build_object('relation_id', v_relation_id)
      where id = p_id;

    when 'check_item' then
      v_from := private.resolve_ref('{"session": true}'::jsonb, v_proposal.capture_id);
      select i.* into v_item from public.skill_items as i
      join public.entries as e on e.id = i.skill_id and e.deleted_at is null
      where i.id = nullif(v_payload ->> 'item_id', '')::uuid
      for update of i;
      if not found or v_item.done then
        update public.ai_proposals set status = 'rejected', decided_at = now() where id = p_id;
        return;
      end if;
      update public.skill_items
      set done = true, evidence_entry_id = coalesce(v_from, evidence_entry_id)
      where id = v_item.id;
      update public.ai_proposals
      set status = 'applied', decided_at = now(),
        result = jsonb_build_object('item_id', v_item.id, 'evidence_before', v_item.evidence_entry_id)
      where id = p_id;

    else
      raise exception 'Unsupported operation' using errcode = '22023';
  end case;
end;
$$;
