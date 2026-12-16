-- The tree of skills and the goals (step 3 lot 2): goals listed with their spaces, the links
-- between skills and goals outside the trash, the day a skill was last worked on, and another
-- account sees none of them. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Japonais');
select public.create_entry(
  (select id from public.entry_types where system_kind = 'skill'),
  array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[], title, '{"level": 0}'::jsonb)
from unnest(array['Kana', 'Hiragana', 'Katakana']) as title;
select public.create_entry(
  (select id from public.entry_types where system_kind = 'goal'),
  array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[], 'Lire un manga',
  '{"status": "open", "target_date": "2027-03-01"}'::jsonb);
select public.create_entry(
  (select id from public.entry_types where system_kind = 'session'),
  array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[], 'Séance');

create temporary table ids on commit drop as
  select title, id from public.entries;
grant select on ids to authenticated;

select public.link_entries(
  (select id from ids where title = 'Hiragana'), (select id from ids where title = 'Kana'), 'part_of');
select public.link_entries(
  (select id from ids where title = 'Hiragana'), (select id from ids where title = 'Katakana'),
  'prerequisite_of');
select public.link_entries(
  (select id from ids where title = 'Kana'), (select id from ids where title = 'Lire un manga'),
  'related_to');
-- A session is not part of the tree.
select public.link_entries(
  (select id from ids where title = 'Séance'), (select id from ids where title = 'Kana'),
  'related_to');

select results_eq(
  $$ select title, fields ->> 'target_date', space_ids from public.list_goals() $$,
  $$ values ('Lire un manga'::text, '2027-03-01'::text,
             array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[]) $$,
  'L''objectif, sa date et son espace');

-- All made in one transaction, at the same moment: compared in any order.
select set_eq(
  $$ select a.title as from_title, l.kind, b.title as to_title from public.skill_links() as l
     join ids as a on a.id = l.from_id join ids as b on b.id = l.to_id $$,
  $$ values ('Hiragana'::text, 'part_of'::text, 'Kana'::text),
            ('Hiragana', 'prerequisite_of', 'Katakana'),
            ('Kana', 'related_to', 'Lire un manga') $$,
  'Les liens entre compétences et objectifs, sans la séance');

select throws_ok(
  $$ select public.link_entries(
       (select id from ids where title = 'Katakana'), (select id from ids where title = 'Hiragana'),
       'prerequisite_of') $$,
  '23514', null, 'Un prérequis ne fait pas de boucle');

select is(
  (select last_worked_at from public.list_skills() where title = 'Katakana'), null,
  'Pas encore travaillée');
select public.set_skill_level((select id from ids where title = 'Katakana'), 1, '2026-12-16');
select is(
  (select last_worked_at::date from public.list_skills() where title = 'Katakana'), '2026-12-16'::date,
  'Travaillée le jour où son niveau est choisi');
insert into public.skill_items (skill_id, label, done)
  select id, 'ア', true from ids where title = 'Katakana';
select cmp_ok(
  (select last_worked_at from public.list_skills() where title = 'Katakana'), '>',
  '2026-12-16'::timestamptz, 'Puis quand une chose à savoir est cochée');

update public.entries set deleted_at = now() where title = 'Katakana';
select is(
  (select count(*)::int from public.skill_links()), 2,
  'Une compétence dans la corbeille sort de l''arbre');

-- Account B sees nothing of A.
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.list_goals()), 0, 'B ne voit aucun objectif de A');
select is((select count(*)::int from public.skill_links()), 0, 'B ne voit aucun lien de A');

select * from finish();
rollback;
