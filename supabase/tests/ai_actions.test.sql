-- Custom AI actions (spec 8.11, step 7): each account sees only its own; an action of the app is
-- stored once, and only it can be hidden; a type or a space, not both.
begin;
create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Japonais');
insert into public.ai_actions (name, instruction) values ('Fiche mémo', 'Fais une fiche mémo.');
insert into public.ai_actions (name, instruction, builtin, hidden)
  values ('Résumer', 'Résume.', 'summarize', true);

select throws_ok(
  $$insert into public.ai_actions (name, instruction, builtin) values ('Résumé', 'Résume.', 'summarize')$$,
  '23505', null, 'Une action fournie n’est gardée qu’une fois');
select throws_ok(
  $$insert into public.ai_actions (name, instruction, hidden) values ('Mémo', 'Mémo.', true)$$,
  '23514', null, 'Seule une action fournie peut être masquée');
select throws_ok(
  $$insert into public.ai_actions (name, instruction, type_id, space_id)
    select 'Mémo', 'Mémo.', t.id, 'aaaaaaaa-0000-0000-0000-000000000001'
    from public.entry_types t where t.system_kind = 'session'$$,
  '23514', null, 'Un type ou un espace, pas les deux');
select throws_ok(
  $$insert into public.ai_actions (name, instruction) values ('', 'Mémo.')$$,
  '23514', null, 'Une action a un nom');

set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.ai_actions), 0, 'B ne voit pas les actions de A');
update public.ai_actions set name = 'Volé';
delete from public.ai_actions;

set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select is(
  (select count(*)::int from public.ai_actions where name <> 'Volé'), 2,
  'B ne change ni ne supprime les actions de A');

-- An action goes with its space.
insert into public.ai_actions (name, instruction, space_id)
  values ('Bilan', 'Fais le bilan.', 'aaaaaaaa-0000-0000-0000-000000000001');
delete from public.spaces where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select count(*)::int from public.ai_actions), 2, 'Une action part avec son espace');

-- An action's proposals (lot 2): any field of the entry, kept waiting or applied as the settings
-- say; Étoffer still fills only empty fields.
insert into public.entry_types (id, name, fields) values ('aaaaaaaa-0000-0000-0000-000000000010', 'Jeu',
  '[{"key": "note", "label": "Note", "kind": "number"}]');
insert into public.spaces (id, name) values ('aaaaaaaa-0000-0000-0000-000000000011', 'Jeux');
insert into public.entries (id, type_id, title, fields)
  values ('aaaaaaaa-0000-0000-0000-000000000012', 'aaaaaaaa-0000-0000-0000-000000000010', 'Hades',
    '{"note": 14}');
insert into public.entry_spaces (entry_id, space_id)
  values ('aaaaaaaa-0000-0000-0000-000000000012', 'aaaaaaaa-0000-0000-0000-000000000011');

select is(
  (public.store_entry_proposals('aaaaaaaa-0000-0000-0000-000000000012', 'action', jsonb_build_array(
    jsonb_build_object('op', 'update_entry', 'target_entry_id', 'aaaaaaaa-0000-0000-0000-000000000012',
      'payload', '{"fields": {"note": 17}}'::jsonb, 'reason', 'Rejouable.')))) ->> 'pending',
  '1', 'Une action propose de changer un champ déjà rempli');
select throws_ok(
  $$select public.store_entry_proposals('aaaaaaaa-0000-0000-0000-000000000012', 'enrich', jsonb_build_array(
    jsonb_build_object('op', 'update_entry', 'target_entry_id', 'aaaaaaaa-0000-0000-0000-000000000012',
      'payload', '{"fields": {"note": 17}}'::jsonb)))$$,
  '22023', null, 'Étoffer ne remplit toujours que les champs vides');
select throws_ok(
  $$select public.store_entry_proposals('aaaaaaaa-0000-0000-0000-000000000012', 'action', jsonb_build_array(
    jsonb_build_object('op', 'rewrite_entry', 'target_entry_id', 'aaaaaaaa-0000-0000-0000-000000000012',
      'payload', '{}'::jsonb)))$$,
  '22023', null, 'Une action ne réécrit pas le texte');

-- The type of the entry it creates: only for an action that creates one, gone with its type.
select throws_ok(
  $$insert into public.ai_actions (name, instruction, result_type_id)
    values ('Mémo', 'Mémo.', 'aaaaaaaa-0000-0000-0000-000000000010')$$,
  '23514', null, 'Un type de nouvelle fiche, seulement pour une action qui en crée une');

-- On a whole space (lot 3): a period, no type, no proposals; on entries, no period.
select lives_ok(
  $$insert into public.ai_actions (name, instruction, target, period_days)
    values ('Bilan de la semaine', 'Fais le bilan.', 'space', 7)$$,
  'Une action sur un espace, sur 7 jours');
select throws_ok(
  $$insert into public.ai_actions (name, instruction, target, output)
    values ('Changer', 'Change.', 'space', 'proposals')$$,
  '23514', null, 'Pas de propositions sur un espace');
select throws_ok(
  $$insert into public.ai_actions (name, instruction, period_days) values ('Mémo', 'Mémo.', 30)$$,
  '23514', null, 'Une période seulement pour un espace');

select * from finish();
rollback;
