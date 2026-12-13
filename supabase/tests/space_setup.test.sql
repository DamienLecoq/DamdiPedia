-- Guided creation of a space (spec 6.2): create_space_with_types creates the space, the types kept
-- and their place in the space in one transaction, with the caller's rights. It never reaches
-- another account's types, and leaves nothing behind when it fails.
begin;
create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

-- Account B: a type of its own.
set local role authenticated;
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
insert into public.entry_types (id, name) values ('bbbbbbbb-0000-4000-8000-000000000001', 'Jeu');

-- Account A: a space and a type of its own.
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
insert into public.spaces (id, name, position) values ('aaaaaaaa-0000-4000-8000-000000000001', 'UE5', 3);
insert into public.entry_types (id, name) values ('aaaaaaaa-0000-4000-8000-000000000002', 'Note');

do $$
begin
  perform set_config('test.space', public.create_space_with_types(
    '{"name": " Guitare ", "color": "pink", "description": " Folk "}',
    '[{"name": "Morceau", "icon": "guitar", "fields": [
        {"key": "statut", "label": "Statut", "kind": "status", "options": [
          {"value": "a_apprendre", "label": "À apprendre"}, {"value": "appris", "label": "Appris"}]},
        {"key": "capo", "label": "Capo", "kind": "number", "min": 0, "max": 12}]},
      {"name": "Exercice", "icon": null, "fields": []}]',
    array['aaaaaaaa-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000001']::uuid[]
      || (select array_agg(id) from public.entry_types where system_kind = 'session')
  )::text, true);
end
$$;

select results_eq(
  $$ select name, color, description, position from public.spaces
     where id = current_setting('test.space')::uuid $$,
  $$ values ('Guitare'::text, 'pink'::text, 'Folk'::text, 4::double precision) $$,
  'L''espace est créé, dernier de la liste, avec son nom et sa phrase sans espaces autour');
select results_eq(
  $$ select name, icon, jsonb_array_length(fields) from public.entry_types
     where name in ('Morceau', 'Exercice') order by created_at $$,
  $$ values ('Morceau'::text, 'guitar'::text, 2), ('Exercice', null, 0) $$,
  'Les nouveaux types sont créés dans l''ordre, avec leur icône et leurs champs');
select is(
  (select fields -> 0 -> 'options' -> 1 ->> 'label' from public.entry_types where name = 'Morceau'),
  'Appris', 'Les choix des champs sont gardés tels quels');
select results_eq(
  $$ select t.name from public.type_spaces as ts join public.entry_types as t on t.id = ts.type_id
     where ts.space_id = current_setting('test.space')::uuid order by t.name $$,
  $$ values ('Exercice'::text), ('Morceau'), ('Note') $$,
  'Les nouveaux types et le type existant gardé sont proposés dans l''espace');
select is(
  (select count(*)::int from public.type_spaces where space_id = current_setting('test.space')::uuid),
  3, 'Ni le type d''un autre compte, ni un type système ne sont proposés');

-- Failures leave nothing behind.
select throws_ok(
  $$ select public.create_space_with_types('{"name": "Japonais"}', '[{"name": "  ", "fields": []}]') $$,
  '23514', null,
  'Un type sans nom est refusé');
select throws_ok(
  $$ select public.create_space_with_types('{"name": "Japonais"}', '[{"name": "Kana", "fields": {}}]') $$,
  '23514', null,
  'Des champs qui ne sont pas une liste sont refusés');
select throws_ok(
  $$ select public.create_space_with_types('{"name": "  "}') $$,
  '23514', null,
  'Un espace sans nom est refusé');
select throws_ok(
  $$ select public.create_space_with_types('[]', '[]') $$,
  '22023', null,
  'Un espace qui n''est pas un objet est refusé');
select is(
  (select count(*)::int from public.spaces), 2,
  'Une création refusée ne laisse aucun espace');
select is(
  (select count(*)::int from public.entry_types where system_kind is null), 3,
  'Une création refusée ne laisse aucun type');

select lives_ok(
  $$ select public.create_space_with_types('{"name": "Japonais", "color": null, "description": null}') $$,
  'Un espace peut commencer vide');

-- Seen by the database itself, past RLS: B's type is proposed nowhere.
reset role;
select is(
  (select count(*)::int from public.type_spaces where type_id = 'bbbbbbbb-0000-4000-8000-000000000001'),
  0, 'Le type d''un autre compte n''est proposé dans aucun espace');

set local role anon;
select throws_ok(
  $$ select public.create_space_with_types('{"name": "Intrus"}') $$,
  '42501', null,
  'Sans compte, la fonction est refusée');

select * from finish();
rollback;
