-- A goal joins the space made for it (step 15): create_space_with_goals creates the space as
-- create_space_with_types does, and puts the goals chosen in it, all or nothing. It takes the
-- caller's own goals only, and nothing but goals.
begin;
create extension if not exists pgtap with schema extensions;

select plan(12);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

-- Account B: a goal of its own.
set local role authenticated;
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
do $$
begin
  perform set_config('test.other', (public.create_goals(array['Chez B'], 2027))[1]::text, true);
end
$$;

-- Account A: three goals, a space and a note.
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
insert into public.spaces (id, name, position) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Guitare', 3);
insert into public.entry_types (id, name) values ('aaaaaaaa-0000-4000-8000-000000000002', 'Note');
do $$
begin
  perform set_config('test.electric', (public.create_goals(array['Apprendre la guitare électrique'], 2027))[1]::text, true);
  perform set_config('test.solo', (public.create_goals(array['Jouer un solo'], null, 'aaaaaaaa-0000-4000-8000-000000000001'))[1]::text, true);
  perform set_config('test.gone', (public.create_goals(array['Acheter un ampli'], 2027))[1]::text, true);
  perform set_config('test.note', public.create_entry(
    'aaaaaaaa-0000-4000-8000-000000000002', array['aaaaaaaa-0000-4000-8000-000000000001']::uuid[], 'Une note')::text, true);
  update public.entries set deleted_at = now() where id = current_setting('test.gone')::uuid;
  -- Reached, a goal still takes a space: the one made from its own page.
  update public.entries set fields = fields || '{"status": "reached"}' where id = current_setting('test.solo')::uuid;

  perform set_config('test.space', public.create_space_with_goals(
    '{"name": " Guitare électrique ", "color": "pink", "description": null}',
    p_types => '[{"name": "Riff", "icon": "guitar", "fields": []}]',
    p_goal_ids => array[
      current_setting('test.electric'), current_setting('test.solo'), current_setting('test.gone'),
      current_setting('test.note'), current_setting('test.other'),
      'cccccccc-0000-4000-8000-000000000009'
    ]::uuid[]
  )::text, true);
end
$$;

select results_eq(
  $$ select name, color, position from public.spaces where id = current_setting('test.space')::uuid $$,
  $$ values ('Guitare électrique'::text, 'pink'::text, 4::double precision) $$,
  'L''espace est créé comme d''habitude, dernier de la liste');
select is(
  (select count(*)::int from public.type_spaces where space_id = current_setting('test.space')::uuid),
  1, 'Avec son type, et sans proposer celui des objectifs');
select results_eq(
  $$ select e.title from public.entry_spaces as s join public.entries as e on e.id = s.entry_id
     where s.space_id = current_setting('test.space')::uuid order by e.title $$,
  $$ values ('Apprendre la guitare électrique'::text), ('Jouer un solo') $$,
  'Les objectifs choisis y sont : ni celui de la corbeille, ni une autre fiche');
select is(
  (select count(*)::int from public.entry_spaces where entry_id = current_setting('test.solo')::uuid),
  2, 'Un objectif déjà rangé ailleurs y reste aussi');
-- Put in at the same instant here, its spaces have no order of their own.
select results_eq(
  $$ select g.title, s.name from public.list_goals() as g
     cross join unnest(g.space_ids) as space_id join public.spaces as s on s.id = space_id
     order by g.title, s.position $$,
  $$ values ('Apprendre la guitare électrique'::text, 'Guitare électrique'::text),
            ('Jouer un solo', 'Guitare'), ('Jouer un solo', 'Guitare électrique') $$,
  'La liste des objectifs le dit');

-- Without types nor goals: a space alone, as « Commencer vide » makes it.
select lives_ok(
  $$ select public.create_space_with_goals('{"name": "Lecture", "color": null, "description": null}') $$,
  'Sans type ni objectif, un espace vide');
select results_eq(
  $$ select s.position, s.training_formats, (select count(*)::int from public.entry_spaces as e where e.space_id = s.id)
     from public.spaces as s where s.name = 'Lecture' $$,
  $$ values (5::double precision, '{}'::text[], 0) $$,
  'Vide, et dernier de la liste');
select lives_ok(
  $$ select public.create_space_with_goals('{"name": "Cuisine"}', p_goal_ids => null) $$,
  'Une liste absente vaut une liste vide');

-- All or nothing.
select throws_ok(
  $$ select public.create_space_with_goals(
       '{"name": "  "}', p_goal_ids => array[current_setting('test.electric')]::uuid[]) $$,
  '23514', null, 'Un espace sans nom est refusé');
select is(
  (select count(*)::int from public.entry_spaces where entry_id = current_setting('test.electric')::uuid),
  1, 'Et l''objectif reste où il était');

-- The goal of another account was not touched; nobody calls it signed out.
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is(
  (select space_ids from public.list_goals() where title = 'Chez B'), '{}'::uuid[],
  'L''objectif d''un autre compte n''est pas pris');
set local role anon;
select throws_ok(
  $$ select public.create_space_with_goals('{"name": "Anonyme"}') $$, '42501', null,
  'Refusé sans être connecté');

select * from finish();
rollback;
