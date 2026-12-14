-- Step 1, lot 6: the history of an entry and the trash. Run with `npm run db:test`.
-- A test is one transaction, where now() does not move: aging an entry moves its last change and
-- its versions back in time together, as if that much time had passed.
begin;
create extension if not exists pgtap with schema extensions;

select plan(19);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

create function pg_temp.age(p_entry uuid, p_by interval) returns void language sql as $$
  alter table public.entries disable trigger set_updated_at;
  update public.entries set updated_at = updated_at - p_by where id = p_entry;
  alter table public.entries enable trigger set_updated_at;
  update public.entry_versions set created_at = created_at - p_by where entry_id = p_entry;
$$;
create view pg_temp.history as
  select reason || ':' || (snapshot ->> 'title') as line, created_at, id from public.entry_versions
  where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011';
grant select on pg_temp.history to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'UE5');
insert into public.entry_types (id, name) values ('aaaaaaaa-0000-4000-8000-000000000010', 'Notion');
insert into public.entries (id, type_id, title) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Blueprint');
insert into public.entry_spaces (entry_id, space_id) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000001');

update public.entries set title = 'Blueprints' where id = 'aaaaaaaa-0000-4000-8000-000000000011';
select is((select count(*)::int from public.entry_versions where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011'), 0,
  'Taper juste après la création ne garde pas de version');

reset role;
select pg_temp.age('aaaaaaaa-0000-4000-8000-000000000011', '11 minutes');
set local role authenticated;
update public.entries set title = 'Blueprints UE5', content_text = 'Des nœuds.' where id = 'aaaaaaaa-0000-4000-8000-000000000011';
select results_eq($$ select line from pg_temp.history order by created_at desc, id desc $$,
  $$ values ('edit:Blueprints') $$,
  'Revenir après une pause garde l’état d’avant');
select is((select actor || ',' || owner_id from public.entry_versions where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  'user,11111111-1111-4111-8111-111111111111', 'La version est de la personne, à son compte');

reset role;
select pg_temp.age('aaaaaaaa-0000-4000-8000-000000000011', '2 minutes');
set local role authenticated;
update public.entries set title = 'Blueprints (UE5)' where id = 'aaaaaaaa-0000-4000-8000-000000000011';
select is((select count(*)::int from public.entry_versions where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011'), 1,
  'Pendant la même séance de frappe, rien de plus');

reset role;
select pg_temp.age('aaaaaaaa-0000-4000-8000-000000000011', '1 hour');
set local role authenticated;
select lives_ok($$ select public.restore_entry_version((select id from public.entry_versions where reason = 'edit' order by created_at limit 1)) $$,
  'Restaurer une version');
select is((select title || ' / ' || content_text from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  'Blueprints / ', 'La fiche reprend l’état de la version');
select results_eq($$ select line from pg_temp.history order by created_at desc, id desc $$,
  $$ values ('restore:Blueprints (UE5)'), ('edit:Blueprints') $$,
  'L’état d’avant la restauration reste dans l’historique, sans version de plus');

reset role;
select pg_temp.age('aaaaaaaa-0000-4000-8000-000000000011', '1 minute');
set local role authenticated;
update public.entries set title = 'Blueprints visuels' where id = 'aaaaaaaa-0000-4000-8000-000000000011';
select results_eq($$ select line from pg_temp.history order by created_at desc, id desc $$,
  $$ values ('edit:Blueprints'), ('restore:Blueprints (UE5)'), ('edit:Blueprints') $$,
  'Modifier juste après une restauration garde ce qu’elle a remis');

reset role;
select pg_temp.age('aaaaaaaa-0000-4000-8000-000000000011', '1 hour');
set local role authenticated;
update public.entries set deleted_at = now() where id = 'aaaaaaaa-0000-4000-8000-000000000011';
select is((select count(*)::int from public.entry_versions where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011'), 3,
  'Mettre à la corbeille ne garde pas de version');
select throws_ok($$ select public.restore_entry_version((select id from public.entry_versions where reason = 'edit' order by created_at limit 1)) $$, 'P0002', NULL,
  'Une fiche à la corbeille n’est pas restaurée à une version');
select throws_ok($$ select public.restore_entry_version('8d4f8c6e-0a6b-4f0e-9f53-2f1f9c1c0b7e') $$,
  'P0002', NULL, 'Une version inconnue');
update public.entries set deleted_at = null where id = 'aaaaaaaa-0000-4000-8000-000000000011';

-- The Worker writes with the service role: the version is still the owner's.
reset role;
select pg_temp.age('aaaaaaaa-0000-4000-8000-000000000011', '1 hour');
set local role service_role;
update public.entries set title = 'Blueprints (Worker)' where id = 'aaaaaaaa-0000-4000-8000-000000000011';
reset role;
select is((select owner_id from public.entry_versions where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011'
  order by created_at desc limit 1), '11111111-1111-4111-8111-111111111111'::uuid,
  'Une modification par le service garde la version au compte de la personne');

set local role authenticated;
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select throws_ok($$ select public.restore_entry_version((select id from public.entry_versions where reason = 'edit' order by created_at limit 1)) $$, 'P0002', NULL,
  'Un compte ne restaure pas la version d’un autre');
select is((select count(*)::int from public.entry_versions), 0,
  'Un compte ne lit pas les versions d’un autre');
select throws_ok('select private.purge_trash()', '42501', NULL,
  'Seule la base vide la corbeille');

-- The trash, 30 days on.
reset role;
insert into public.entries (id, owner_id, type_id, title, deleted_at) values
  ('aaaaaaaa-0000-4000-8000-000000000021', '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000010', 'Vieille', now() - interval '31 days'),
  ('aaaaaaaa-0000-4000-8000-000000000022', '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-0000-4000-8000-000000000010', 'Récente', now() - interval '29 days');
insert into public.entry_spaces (entry_id, space_id, owner_id) values
  ('aaaaaaaa-0000-4000-8000-000000000021', 'aaaaaaaa-0000-4000-8000-000000000001',
    '11111111-1111-4111-8111-111111111111'),
  ('aaaaaaaa-0000-4000-8000-000000000022', 'aaaaaaaa-0000-4000-8000-000000000001',
    '11111111-1111-4111-8111-111111111111');
insert into public.relations (owner_id, from_id, to_id, kind) values
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000021', 'related_to');
select is(private.purge_trash(), 1, 'Vider la corbeille de ce qui y est depuis 30 jours');
select results_eq(
  $$ select title from public.entries where owner_id = '11111111-1111-4111-8111-111111111111'
     order by title $$,
  $$ values ('Blueprints (Worker)'), ('Récente') $$,
  'Les fiches récentes et hors corbeille restent');
select is((select count(*)::int from public.relations where from_id = 'aaaaaaaa-0000-4000-8000-000000000011'), 0,
  'Les liens de la fiche supprimée partent avec elle');
select is((select count(*)::int from cron.job where jobname = 'purge-trash'
  and command = 'select private.purge_trash()'), 1, 'La corbeille est vidée chaque nuit');

select * from finish();
rollback;
