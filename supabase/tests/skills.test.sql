-- Skills (step 3 lot 1): things to know belong to a skill of their owner, done_at follows done,
-- and another account sees and changes none of them. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Japonais');
select public.create_entry(
  (select id from public.entry_types where system_kind = 'skill'),
  array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[], 'Hiragana', '{"level": 0}'::jsonb);
select public.create_entry(
  (select id from public.entry_types where system_kind = 'session'),
  array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[], 'Séance');

insert into public.skill_items (id, skill_id, label, position)
  select 'aaaaaaaa-0000-0000-0000-0000000000a1', id, 'あ', 1 from public.entries where title = 'Hiragana';

select throws_ok(
  $$ insert into public.skill_items (skill_id, label)
     select id, 'x' from public.entries where title = 'Séance' $$,
  '23514', null, 'Seule une compétence a des choses à savoir');

update public.skill_items set done = true where id = 'aaaaaaaa-0000-0000-0000-0000000000a1';
select isnt((select done_at from public.skill_items), null, 'Cochée : le jour est gardé');
update public.skill_items set done = false where id = 'aaaaaaaa-0000-0000-0000-0000000000a1';
select is((select done_at from public.skill_items), null, 'Décochée : le jour s''efface');
update public.skill_items set done = true where id = 'aaaaaaaa-0000-0000-0000-0000000000a1';

select public.set_skill_level((select id from public.entries where title = 'Hiragana'), 3, '2026-12-16');
select is(
  (select fields from public.entries where title = 'Hiragana'),
  '{"level": 3, "level_set_at": "2026-12-16"}'::jsonb, 'Le niveau choisi et son jour');
select throws_ok(
  $$ select public.set_skill_level((select id from public.entries where title = 'Hiragana'), 5, '2026-12-16') $$,
  '22023', null, 'Un niveau va de 0 à 4');
select throws_ok(
  $$ select public.set_skill_level((select id from public.entries where title = 'Séance'), 1, '2026-12-16') $$,
  'P0002', null, 'Une séance n''a pas de niveau');

select results_eq(
  $$ select title, items_done, items_total from public.list_skills() $$,
  $$ values ('Hiragana'::text, 1, 1) $$, 'La compétence et ses choses à savoir cochées');

-- Account B sees nothing of A, and changes nothing.
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.skill_items), 0, 'B ne voit aucune chose à savoir de A');
select is((select count(*)::int from public.list_skills()), 0, 'B ne voit aucune compétence de A');
update public.skill_items set label = 'Piraté';
select throws_ok(
  $$ select public.set_skill_level(
       (select id from public.entries where title = 'Hiragana'), 1, '2026-12-16') $$,
  'P0002', null, 'B ne peut pas changer le niveau d''une compétence de A');

set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select is((select label from public.skill_items), 'あ', 'La chose à savoir de A n''a pas changé');

select * from finish();
rollback;
