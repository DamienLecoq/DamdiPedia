-- Step 6, lot 1: where the entries sit in a tier list. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Jeux');
insert into public.entry_types (id, name, fields) values
  ('aaaaaaaa-0000-4000-8000-000000000010', 'Jeu', '[]');
insert into public.entries (id, type_id, title) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Mario Kart World'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000010', 'Donkey Kong Bananza');
insert into public.views (id, space_id, type_id, name, layout, config) values
  ('aaaaaaaa-0000-4000-8000-000000000020', 'aaaaaaaa-0000-4000-8000-000000000001',
   'aaaaaaaa-0000-4000-8000-000000000010', 'Switch 2', 'tierlist', '{}'),
  ('aaaaaaaa-0000-4000-8000-000000000021', 'aaaaaaaa-0000-4000-8000-000000000001',
   'aaaaaaaa-0000-4000-8000-000000000010', 'Tous', 'table', '{}');

select lives_ok($$ insert into public.tierlist_placements (view_id, entry_id, tier, rank) values
  ('aaaaaaaa-0000-4000-8000-000000000020', 'aaaaaaaa-0000-4000-8000-000000000011', 's', 0),
  ('aaaaaaaa-0000-4000-8000-000000000020', 'aaaaaaaa-0000-4000-8000-000000000012', 's', 1) $$,
  'Deux jeux rangés en S');
select throws_ok($$ insert into public.tierlist_placements (view_id, entry_id, tier) values
  ('aaaaaaaa-0000-4000-8000-000000000021', 'aaaaaaaa-0000-4000-8000-000000000011', 's') $$,
  '23514', null, 'Seule une tier list range des fiches');
select throws_ok($$ insert into public.tierlist_placements (view_id, entry_id, tier) values
  ('aaaaaaaa-0000-4000-8000-000000000020', 'aaaaaaaa-0000-4000-8000-000000000011', 'a') $$,
  '23505', null, 'Une fiche n’a qu’une place par tier list');

update public.tierlist_placements set tier = 'a', rank = 0.5
  where entry_id = 'aaaaaaaa-0000-4000-8000-000000000012';
select results_eq(
  $$ select tier, rank from public.tierlist_placements order by tier, rank $$,
  $$ values ('a', 0.5::double precision), ('s', 0::double precision) $$,
  'Une fiche change de palier');

-- Another account sees nothing and places nothing in A's list.
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.tierlist_placements), 0, 'B ne voit rien de A');
select throws_ok($$ insert into public.tierlist_placements (view_id, entry_id, tier) values
  ('aaaaaaaa-0000-4000-8000-000000000020', 'aaaaaaaa-0000-4000-8000-000000000011', 'b') $$,
  null, null, 'B ne range rien dans la liste de A');

-- Deleting the view or the entry takes the placements with it.
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
delete from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011';
select is((select count(*)::int from public.tierlist_placements), 1,
  'Une fiche supprimée pour de bon quitte la liste');
delete from public.views where id = 'aaaaaaaa-0000-4000-8000-000000000020';
select is((select count(*)::int from public.tierlist_placements), 0,
  'Une vue supprimée emporte son classement');

select * from finish();
rollback;
