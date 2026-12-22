-- Lot added to step 4: transcripts of YouTube videos, kept like those of recordings. Run with
-- `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.entry_types (id, name) values ('aaaaaaaa-0000-4000-8000-000000000010', 'Leçon');
insert into public.entries (id, type_id, title) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Leçon 1');

select lives_ok($$ insert into public.transcripts (id, entry_id, name, source_kind, source_ref, duration_s)
  values ('aaaaaaaa-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-000000000011',
    'Me at the zoo', 'youtube', 'jNQXAC9IVRw', 19) $$, 'Une vidéo YouTube se transcrit sur une fiche');
select throws_ok($$ insert into public.transcripts (entry_id, name, source_kind, source_ref, duration_s)
  values ('aaaaaaaa-0000-4000-8000-000000000011', 'Encore', 'youtube', 'jNQXAC9IVRw', 19) $$,
  '23505', null, 'Une fois par fiche');
select throws_ok($$ insert into public.transcripts (entry_id, name, source_kind, duration_s)
  values ('aaaaaaaa-0000-4000-8000-000000000011', 'Sans lien', 'youtube', 19) $$,
  '23514', null, 'Une vidéo YouTube dit laquelle');
select throws_ok($$ insert into public.transcripts (entry_id, name, source_kind, source_ref, duration_s)
  values ('aaaaaaaa-0000-4000-8000-000000000011', 'cours.mp4', 'mp4', 'jNQXAC9IVRw', 19) $$,
  '23514', null, 'Un enregistrement n’a pas d’id de vidéo');
select throws_ok($$ update public.transcripts set source_ref = 'dQw4w9WgXcQ'
  where id = 'aaaaaaaa-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'Elle ne change pas de vidéo');
select is(public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a1', 0, '[
  {"start_s": 1, "end_s": 14, "text": "All right, so here we are, in front of the elephants."}
]'::jsonb, 19, true, 'en'), 1, 'Ses segments se gardent comme ceux d’un enregistrement');

select * from finish();
rollback;
