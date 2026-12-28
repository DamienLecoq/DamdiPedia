-- Step 10: the user's GitHub account, its token encrypted by the Worker. Each account sees and
-- changes only its own; there is one per user, replaced on each save, deleted with the user.
-- Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

-- Account A gives a token, then another one: the second replaces the first.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select lives_ok(
  $$ insert into public.github_accounts (login, token_cipher, expires_at)
     values ('damien', 'v1:aaa:bbb', '2027-12-28T10:00:00Z') $$,
  'Le compte A garde son jeton chiffré');
select throws_ok(
  $$ insert into public.github_accounts (login, token_cipher) values ('damien', 'v1:ccc:ddd') $$,
  '23505', null, 'Un seul compte GitHub par utilisateur');
select lives_ok(
  $$ insert into public.github_accounts (login, token_cipher) values ('damien', 'v1:ccc:ddd')
     on conflict (owner_id) do update
       set login = excluded.login, token_cipher = excluded.token_cipher,
           expires_at = excluded.expires_at $$,
  'Un nouveau jeton remplace l’ancien');
select results_eq(
  $$ select login, token_cipher, expires_at from public.github_accounts $$,
  $$ values ('damien'::text, 'v1:ccc:ddd'::text, null::timestamptz) $$,
  'Le compte A relit son compte GitHub, sans date de fin');
select throws_ok(
  $$ insert into public.github_accounts (owner_id, login, token_cipher)
     values ('22222222-2222-4222-8222-222222222222', 'intrus', 'v1:x:y') $$,
  '42501', null, 'Le compte A ne garde pas de jeton pour B');
select throws_ok(
  $$ insert into public.github_accounts (login, token_cipher) values ('', 'v1:x:y')
     on conflict (owner_id) do update set login = excluded.login $$,
  '23514', null, 'Un compte GitHub a un nom');

-- Account B sees nothing of A, and changes nothing.
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select is((select count(*)::int from public.github_accounts), 0, 'B ne voit pas le compte de A');
update public.github_accounts set login = 'intrus';
delete from public.github_accounts;

-- Signed out: nothing at all.
set local role anon;
select throws_ok($$ select * from public.github_accounts $$, '42501', null,
  'Sans connexion, la table ne se lit pas');

reset role;
select is((select login from public.github_accounts
  where owner_id = '11111111-1111-4111-8111-111111111111'), 'damien',
  'B n’a ni changé ni retiré le compte de A');

-- A removes its account.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
delete from public.github_accounts;
select is((select count(*)::int from public.github_accounts), 0, 'A retire son compte GitHub');

-- Deleting the user deletes the account.
reset role;
insert into public.github_accounts (owner_id, login, token_cipher)
  values ('22222222-2222-4222-8222-222222222222', 'bea', 'v1:x:y');
delete from auth.users where id = '22222222-2222-4222-8222-222222222222';
select is((select count(*)::int from public.github_accounts), 0,
  'Le compte GitHub part avec l’utilisateur');

select * from finish();
rollback;
