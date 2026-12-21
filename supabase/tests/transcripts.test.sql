-- Step 4 lot 4: transcripts of recorded courses, saved chunk by chunk, in the search, and as the
-- resources of things to know. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Japonais');
insert into public.entry_types (id, name) values ('aaaaaaaa-0000-4000-8000-000000000010', 'Cours');
insert into public.entries (id, type_id, title) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Cours 1'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000010', 'Cours 2');
insert into public.entry_spaces (entry_id, space_id)
  select id, 'aaaaaaaa-0000-4000-8000-000000000001' from public.entries;

-- A transcript, chunk by chunk ---------------------------------------------------------------------

select lives_ok($$ insert into public.transcripts (id, entry_id, name, source_kind, duration_s)
  values ('aaaaaaaa-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-000000000011',
    'cours-1.mp4', 'mp4', 1250.5) $$, 'Une transcription commence sur une fiche');
select throws_ok($$ update public.transcripts set entry_id = 'aaaaaaaa-0000-4000-8000-000000000012'
  where id = 'aaaaaaaa-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'Elle ne change pas de fiche');

select is(public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a1', 0, '[
  {"start_s": 0, "end_s": 4.5, "text": "Bonjour et bienvenue."},
  {"start_s": 4.5, "end_s": 9, "text": "Aujourd''hui, les hiragana."}
]'::jsonb, 600, false, 'fr'), 2, 'Le premier morceau garde ses segments');
select is(
  (select status || ' ' || done_s || ' ' || language from public.transcripts
   where id = 'aaaaaaaa-0000-4000-8000-0000000000a1'),
  'pending 600 fr', 'La transcription n’est pas finie, et dit jusqu’où elle va');

select is(public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a1', 0, '[
  {"start_s": 0, "end_s": 4.5, "text": "Bonjour et bienvenue."},
  {"start_s": 4.5, "end_s": 9, "text": "Aujourd''hui, les hiragana."},
  {"start_s": 12, "end_s": 10, "text": "La ligne K : ka, ki, ku."},
  {"start_s": 20, "end_s": 21, "text": "   "},
  {"start_s": "30", "end_s": 31, "text": "mal formé"}
]'::jsonb, 600, false, 'en'), 3, 'Le même morceau renvoyé remplace le premier envoi');
select is(
  (select count(*)::int from public.transcript_segments
   where transcript_id = 'aaaaaaaa-0000-4000-8000-0000000000a1'), 3,
  'Sans doublon ; un segment vide ou mal formé est laissé de côté');
select is(
  (select end_s from public.transcript_segments where "text" like 'La ligne K%'), 12::double precision,
  'Un segment ne finit pas avant de commencer');

select is(public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a1', 600, '[
  {"start_s": 640, "end_s": 650, "text": "Les katakana servent aux mots étrangers."}
]'::jsonb, 1250.5, true, 'en'), 1, 'Le dernier morceau');
select is(
  (select status || ' ' || done_s || ' ' || language from public.transcripts
   where id = 'aaaaaaaa-0000-4000-8000-0000000000a1'),
  'done 1250.5 fr', 'Elle est finie ; sa langue est celle du premier morceau');
select is(
  (select count(*)::int from public.transcript_segments
   where transcript_id = 'aaaaaaaa-0000-4000-8000-0000000000a1'), 4,
  'Les segments d’avant sont gardés');
select throws_ok($$ select public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a1', 600,
  '[]'::jsonb, 500, false) $$, '22023', null, 'Des horaires à l’envers sont refusés');

-- The search ---------------------------------------------------------------------------------------

select results_eq(
  $$ select title, file_name, file_kind, transcript_id, start_s, file_id is null
     from public.search_all('katakana') $$,
  $$ values ('Cours 1'::text, 'cours-1.mp4'::text, 'transcript'::text,
       'aaaaaaaa-0000-4000-8000-0000000000a1'::uuid, 640::double precision, true) $$,
  'La recherche trouve un moment d’une transcription, avec son horaire');
select is(
  (select count(*)::int from public.search_all('cours') where transcript_id is not null), 0,
  'Une fiche trouvée par son titre n’est pas un moment');

-- Resources of the things to know -----------------------------------------------------------------

insert into public.transcripts (id, entry_id, name, source_kind, duration_s) values
  ('aaaaaaaa-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-000000000012', 'cours-2.m4a',
   'audio', 60);
create temporary table applied on commit drop as
select public.apply_source_path('aaaaaaaa-0000-4000-8000-000000000001',
  'aaaaaaaa-0000-4000-8000-000000000011', '[
  {"id": "k1", "title": "Hiragana", "existing_id": null, "part_of": null, "after": [], "items": [
    {"label": "La ligne K", "existing_item_id": null, "resources": [
      {"entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "file_id": null, "page": null,
       "transcript_id": "aaaaaaaa-0000-4000-8000-0000000000a1", "start_s": 12.7},
      {"entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "file_id": null, "page": null,
       "transcript_id": "aaaaaaaa-0000-4000-8000-0000000000a2", "start_s": 3}
    ]}
  ]}
]'::jsonb) as result;
grant select on applied to authenticated;

select results_eq(
  $$ select r.transcript_id, r.start_s from public.skill_item_resources as r order by r.position $$,
  $$ values ('aaaaaaaa-0000-4000-8000-0000000000a1'::uuid, 12),
       (null::uuid, null::integer) $$,
  'Une chose à savoir renvoie à un moment, à la seconde ; une transcription d’une autre fiche ne compte pas');
select throws_ok($$ insert into public.skill_item_resources (item_id, entry_id, start_s)
  select item_id, entry_id, 5 from public.skill_item_resources limit 1 $$,
  '23514', null, 'Un horaire va avec une transcription');

-- Another account ----------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.transcripts), 0, 'Un autre compte ne voit pas les transcriptions');
select is((select count(*)::int from public.transcript_segments), 0, '… ni leurs segments');
select throws_ok($$ select public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a1', 0,
  '[]'::jsonb, 10, true) $$, 'P0002', null, '… et n’y écrit pas');

-- Deleting -----------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
delete from public.transcripts where id = 'aaaaaaaa-0000-4000-8000-0000000000a1';
select is(
  (select count(*)::int from public.transcript_segments
   where transcript_id = 'aaaaaaaa-0000-4000-8000-0000000000a1'), 0,
  'Une transcription supprimée emporte ses segments');
select is(
  (select count(*)::int from public.skill_item_resources where transcript_id is not null), 0,
  '… et les ressources qui y renvoient');
delete from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000012';
select is((select count(*)::int from public.transcripts), 0,
  'Une fiche supprimée pour de bon emporte ses transcriptions');
select is(
  (select count(*)::int from public.import_backup('add', '{}'::jsonb)
     as r(result) where result ? 'transcripts' and result ? 'transcript_segments'), 1,
  'Les sauvegardes importent les transcriptions');

select * from finish();
rollback;
