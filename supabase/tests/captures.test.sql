-- Captures (spec 6.1): saved as typed, filed by hand as a session in one transaction, undone, and
-- kept to their own account. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

-- Account A: a space and a capture of two paragraphs.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Guitare');
insert into public.captures (id, raw_text) values
  ('aaaaaaaa-0000-4000-8000-000000000002', E'  Séance de 45 min.\r\n\r\nWonderwall en entier.  \n');

select is(
  (select status from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000002'),
  'new', 'Une capture commence « à ranger »');
select throws_ok(
  $$ insert into public.captures (raw_text) values ('   ') $$,
  '23514', null, 'Une capture vide est refusée');

select lives_ok(
  $$ select public.file_capture_as_session('aaaaaaaa-0000-4000-8000-000000000002',
       'aaaaaaaa-0000-4000-8000-000000000001', '2026-12-13') $$,
  'A range sa capture comme séance');

do $$
begin
  perform set_config('test.session', (select session_entry_id::text from public.captures
    where id = 'aaaaaaaa-0000-4000-8000-000000000002'), true);
end
$$;

select is(
  (select status from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000002'),
  'done', 'La capture est rangée');
select is(
  (select t.system_kind from public.entries e join public.entry_types t on t.id = e.type_id
    where e.id = current_setting('test.session')::uuid),
  'session', 'Elle devient une séance');
select is(
  (select fields from public.entries where id = current_setting('test.session')::uuid),
  '{"date": "2026-12-13"}'::jsonb, 'La séance porte le jour donné');
select is(
  (select content from public.entries where id = current_setting('test.session')::uuid),
  '{"type": "doc", "content": [
     {"type": "paragraph", "content": [{"type": "text", "text": "Séance de 45 min."}]},
     {"type": "paragraph", "content": [{"type": "text", "text": "Wonderwall en entier."}]}
   ]}'::jsonb,
  'Son contenu reprend le texte, un paragraphe par ligne non vide');
select is(
  (select content_text from public.entries where id = current_setting('test.session')::uuid),
  E'Séance de 45 min.\nWonderwall en entier.', 'Son texte brut sert à la recherche');
select results_eq(
  $$ select space_id from public.entry_spaces where entry_id = current_setting('test.session')::uuid $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000001'::uuid) $$,
  'La séance est dans l''espace choisi');

select throws_ok(
  $$ select public.file_capture_as_session('aaaaaaaa-0000-4000-8000-000000000002',
       'aaaaaaaa-0000-4000-8000-000000000001', '2026-12-13') $$,
  '23514', null, 'Une capture rangée ne se range pas deux fois');
select throws_ok(
  $$ update public.captures set raw_text = 'Autre chose'
     where id = 'aaaaaaaa-0000-4000-8000-000000000002' $$,
  '23514', null, 'Le texte d''une capture rangée ne change plus');

select lives_ok(
  $$ select public.unfile_capture('aaaaaaaa-0000-4000-8000-000000000002') $$,
  'A annule le rangement');
select is(
  (select status from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000002'),
  'new', 'La capture revient « à ranger »');
select is(
  (select count(*)::int from public.entries where id = current_setting('test.session')::uuid),
  0, 'La séance créée disparaît');
select throws_ok(
  $$ select public.unfile_capture('aaaaaaaa-0000-4000-8000-000000000002') $$,
  '23514', null, 'Une capture à ranger n''a rien à annuler');

select throws_ok(
  $$ delete from public.captures $$,
  '42501', null, 'Une capture ne se supprime pas');

-- Account B.
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select is((select count(*)::int from public.captures), 0, 'B ne voit pas les captures de A');
update public.captures set status = 'discarded';
select throws_ok(
  $$ select public.file_capture_as_session('aaaaaaaa-0000-4000-8000-000000000002',
       'aaaaaaaa-0000-4000-8000-000000000001', '2026-12-13') $$,
  'P0002', null, 'B ne peut pas ranger la capture de A');

insert into public.captures (id, raw_text) values ('bbbbbbbb-0000-4000-8000-000000000001', 'Japonais');
select throws_ok(
  $$ select public.file_capture_as_session('bbbbbbbb-0000-4000-8000-000000000001',
       'aaaaaaaa-0000-4000-8000-000000000001', '2026-12-13') $$,
  '23503', null, 'B ne peut pas ranger dans un espace de A');
select is(
  (select status from public.captures where id = 'bbbbbbbb-0000-4000-8000-000000000001'),
  'new', 'La capture refusée de B reste à ranger');

-- Back to A: B changed nothing.
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select is(
  (select status from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000002'),
  'new', 'B n''a pas pu jeter la capture de A');
select is((select count(*)::int from public.captures), 1, 'A ne voit que sa capture');

select * from finish();
rollback;
