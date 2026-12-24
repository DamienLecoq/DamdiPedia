-- The connector for Claude (step 4 lot 2): a session Claude tells, what it proposes, applied only
-- when asked, traced with the actor ai_mcp. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.test');

set local role authenticated;
-- Claude's token: the user's, with the OAuth client's id.
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated", "client_id": "9f0a6e3c-0000-4000-8000-00000000c1a0"}';

select ok(private.is_mcp(), 'Un jeton donné à Claude se reconnaît');

create temporary table base on commit drop as
select public.create_space_with_types(
  '{"name": "Japonais", "color": "teal"}'::jsonb,
  p_skills => '[{"id": "k", "title": "Katakana", "items": ["présentation", "règles"], "part_of": null, "after": []}]'::jsonb
) as space_id;
grant select on base to authenticated;

create temporary table ids on commit drop as
select
  (select id from public.entries where title = 'Katakana') as skill_id,
  (select i.id from public.skill_items as i where i.label = 'présentation') as item_id,
  (select id from public.entry_types where system_kind = 'skill') as skill_type;
grant select on ids to authenticated;

-- A session Claude tells (log_session) -------------------------------------------------------------

insert into public.captures (id, raw_text, origin) values
  ('cccccccc-0000-0000-0000-0000000000c1', 'Leçon de katakana : présentation vue.', 'mcp');
select public.file_capture_with_ai(
  'cccccccc-0000-0000-0000-0000000000c1', 'Leçon de katakana : présentation vue.',
  jsonb_build_object('space_id', (select space_id from base), 'date', '2026-12-17',
    'content_text', 'Leçon de katakana : présentation vue.'),
  '[]'::jsonb, 'mcp');

create temporary table session on commit drop as
select session_entry_id as id from public.captures where id = 'cccccccc-0000-0000-0000-0000000000c1';
grant select on session to authenticated;

select is(
  (select status || '/' || origin from public.captures
   where id = 'cccccccc-0000-0000-0000-0000000000c1'),
  'done/mcp', 'La séance racontée par Claude est rangée, avec l''origine mcp');

-- What Claude proposes ---------------------------------------------------------------------------

create temporary table proposed on commit drop as
select unnest(public.store_mcp_proposals(
  p_session_id => (select id from session),
  p_proposals => jsonb_build_array(
    jsonb_build_object('op', 'add_evidence', 'payload',
      jsonb_build_object('skill_id', (select skill_id from ids), 'note', 'présentation')),
    jsonb_build_object('op', 'check_item', 'payload',
      jsonb_build_object('item_id', (select item_id from ids))),
    jsonb_build_object('op', 'update_entry', 'target_entry_id', (select skill_id from ids),
      'payload', '{"fields": {"level": 1}}'::jsonb)
  ))) as id;
grant select on proposed to authenticated;

select is(
  (select count(*)::integer from public.ai_proposals
   where id in (select id from proposed) and origin = 'mcp' and status = 'pending'
     and capture_id = 'cccccccc-0000-0000-0000-0000000000c1'),
  3, 'Les propositions attendent, rattachées à la séance');

select is(
  (select status from public.captures where id = 'cccccccc-0000-0000-0000-0000000000c1'),
  'proposed', 'La capture attend de nouveau sa relecture');

select is(
  (select done from public.skill_items where id = (select item_id from ids)), false,
  'Rien n''est appliqué sans accord');

-- Outside a session (an entry filled from the web): a proposal of its own, in no group.
create temporary table alone on commit drop as
select unnest(public.store_mcp_proposals(jsonb_build_array(
  jsonb_build_object('op', 'update_entry', 'target_entry_id', (select skill_id from ids),
    'payload', '{"fields": {"level": 2}}'::jsonb)))) as id;
grant select on alone to authenticated;

select is(
  (select count(*)::integer from public.ai_proposals
   where id in (select id from alone)
     and capture_id is null and subject_entry_id is null and status = 'pending'),
  1, 'Une proposition de Claude hors séance attend, rattachée à rien');

select throws_ok(
  $$ select public.store_mcp_proposals('[{"op": "add_evidence", "payload": {}}]'::jsonb) $$,
  '22023', null, 'Une preuve demande une séance');

select throws_ok(
  $$ select public.store_mcp_proposals('[{"op": "create_type", "payload": {}}]'::jsonb) $$,
  '22023', null, 'Claude ne propose pas de type');

select throws_ok(
  $$ select public.store_mcp_proposals('[{"op": "check_item", "payload": {}}]'::jsonb, gen_random_uuid()) $$,
  'P0002', null, 'Une séance inconnue est refusée');

-- Applied when the user agrees ---------------------------------------------------------------------

select is(
  (select jsonb_agg(r ->> 'status') from jsonb_array_elements(
    public.apply_mcp_proposals(array(select id from proposed))) as r),
  '["applied", "applied", "applied"]'::jsonb, 'Les propositions acceptées sont appliquées');

select is(
  (select done::text || '/' || (evidence_entry_id = (select id from session))::text
   from public.skill_items where id = (select item_id from ids)),
  'true/true', 'La chose à savoir est cochée, avec la séance comme preuve');

select ok(
  exists (select 1 from public.relations where kind = 'evidence_for'
    and from_id = (select id from session) and to_id = (select skill_id from ids)),
  'La séance prouve la compétence');

select is(
  (select actor || '/' || reason from public.entry_versions
   where entry_id = (select skill_id from ids) order by created_at desc limit 1),
  'ai_mcp/librarian', 'La version gardée porte l''acteur ai_mcp');

select is(
  (select status from public.captures where id = 'cccccccc-0000-0000-0000-0000000000c1'),
  'done', 'Plus rien n''attend : la capture est rangée');

select throws_ok(
  $$ select public.apply_mcp_proposals(array(select id from proposed)) $$,
  '23514', null, 'Une proposition déjà décidée ne s''applique pas deux fois');

-- A change made with Claude's token outside the tools -----------------------------------------------

-- As if an hour had passed (now() does not move within the test).
reset role;
alter table public.entries disable trigger set_updated_at;
update public.entries set updated_at = updated_at - interval '1 hour';
alter table public.entries enable trigger set_updated_at;
update public.entry_versions set created_at = created_at - interval '1 hour';
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated", "client_id": "9f0a6e3c-0000-4000-8000-00000000c1a0"}';
update public.entries set title = 'Katakana (カタカナ)' where id = (select skill_id from ids);
select is(
  (select actor from public.entry_versions
   where entry_id = (select skill_id from ids) and reason = 'edit'),
  'ai_mcp', 'Une modification faite avec le jeton de Claude est tracée ai_mcp');

-- Another account -----------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select throws_ok(
  $$ select public.apply_mcp_proposals(array(select id from proposed)) $$,
  '23514', null, 'Un autre compte ne voit pas ces propositions');

select * from finish();
rollback;
