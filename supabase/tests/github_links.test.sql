-- Step 10, follow-up: the GitHub links of the entries, so the Memory and Claude know which entry
-- holds which repo. Each account sees only its own; deleted entries and other values are left out.
-- Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(5);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.entry_types (id, name) values
  ('aaaaaaaa-0000-4000-8000-000000000010', 'Projet');
insert into public.entries (id, type_id, title, fields, updated_at) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Jeu de tanks',
    '{"github": "https://github.com/DamienLecoq/tank-game", "étoiles": 3}',
    now() - interval '2 minutes'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000010', 'Notes',
    '{"lien": "https://example.com/page", "liste": ["https://github.com/a/b"]}',
    now() - interval '1 minute'),
  ('aaaaaaaa-0000-4000-8000-000000000013', 'aaaaaaaa-0000-4000-8000-000000000010', 'Ancien',
    '{"github": "github.com/damienlecoq/old-game"}', now()),
  ('aaaaaaaa-0000-4000-8000-000000000014', 'aaaaaaaa-0000-4000-8000-000000000010', 'Cité',
    '{"_sources": {"github": "https://github.com/x/y"}, "repo": "GITHUB.COM/Org/Lib.git"}',
    now() - interval '3 minutes');
update public.entries set deleted_at = now() where id = 'aaaaaaaa-0000-4000-8000-000000000013';

select results_eq(
  $$ select title, url from public.github_links() $$,
  $$ values ('Jeu de tanks'::text, 'https://github.com/DamienLecoq/tank-game'::text),
            ('Cité'::text, 'GITHUB.COM/Org/Lib.git'::text) $$,
  'Les liens GitHub des fiches, la plus récente d’abord, sans la corbeille ni les sources');
select is(
  (select count(*)::int from public.github_links()
    where entry_id = 'aaaaaaaa-0000-4000-8000-000000000012'),
  0,
  'Une liste ou un lien vers un autre site n’en fait pas partie');

-- Account B sees none of them.
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is_empty(
  $$ select * from public.github_links() $$,
  'Le compte B ne voit pas les liens de A');

reset role;
select ok(
  not has_function_privilege('anon', 'public.github_links()', 'execute'),
  'Un visiteur sans compte ne peut pas les lire');
select ok(
  has_function_privilege('authenticated', 'public.github_links()', 'execute'),
  'Un compte connecté peut lire les siens');

select * from finish();
rollback;
