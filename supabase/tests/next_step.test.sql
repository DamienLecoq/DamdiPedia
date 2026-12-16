-- The next step (step 3 lot 4): what the user says about it is kept in user_settings.ui, merged
-- key by key, for their own account only. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(7);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

select lives_ok(
  $$ select public.save_ui_settings('{"next_step": {"off": false, "snoozed": {"item:1": "2026-12-16"}}}') $$,
  'Les réglages de la prochaine étape s’enregistrent');

select lives_ok(
  $$ select public.save_ui_settings('{"path_view": "tree"}') $$,
  'Une autre clé s’ajoute');

select is(
  (select ui from public.user_settings),
  '{"next_step": {"off": false, "snoozed": {"item:1": "2026-12-16"}}, "path_view": "tree"}'::jsonb,
  'Les clés se fusionnent : celles qui ne sont pas données restent');

select lives_ok(
  $$ select public.save_ui_settings('{"path_view": null}') $$,
  'Une clé donnée à null s’enlève');

select is(
  (select ui from public.user_settings),
  '{"next_step": {"off": false, "snoozed": {"item:1": "2026-12-16"}}}'::jsonb,
  'Il ne reste que la prochaine étape');

select throws_ok(
  $$ select public.save_ui_settings('[1]') $$,
  '22023', null,
  'Les réglages doivent être un objet');

-- Another account does not see them.
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select public.save_ui_settings('{"next_step": {"off": true}}');
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

select is(
  (select ui -> 'next_step' -> 'off' from public.user_settings),
  'false'::jsonb,
  'Les réglages d’un autre compte ne changent pas les miens');

select * from finish();
rollback;
