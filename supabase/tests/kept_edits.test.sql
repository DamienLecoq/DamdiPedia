-- Changes made to an entry without a network, applied once back (step 13 lot 1): the fields one by
-- one, the title and the text replacing those of the base, the state they replace kept in the
-- history when it had changed elsewhere. Another account sees none of it. Run with
-- `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Japonais');
insert into public.entry_types (id, name) values ('aaaaaaaa-0000-4000-8000-000000000010', 'Leçon');
insert into public.entries (id, type_id, title, fields, content, content_text) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Particules',
   '{"statut": "À faire", "note": 12, "lien": "https://example.test"}',
   '{"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "は"}]}]}',
   'は');
insert into public.entry_spaces (entry_id, space_id) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000001');

create temporary table base (state jsonb) on commit drop;
insert into base values ('{"title": "Particules",
  "fields": {"statut": "À faire", "note": 12, "lien": "https://example.test"},
  "content": {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "は"}]}]}}');

-- Nothing changed elsewhere -----------------------------------------------------------------------

select is(
  (select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000011', (select state from base),
     '{"title": "Particules は et が", "fields": {"statut": "En cours", "note": 12}}') -> 'conflict'),
  'false'::jsonb,
  'Sans changement ailleurs, pas de conflit');

select results_eq(
  $$ select title, fields from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011' $$,
  $$ values ('Particules は et が'::text, '{"statut": "En cours", "note": 12}'::jsonb) $$,
  'Le titre et les champs changés sans réseau sont appliqués, un champ retiré l''est aussi');

select is(
  (select count(*)::int from public.entry_versions where reason = 'offline'),
  0,
  'Aucune version « hors ligne » quand rien n''a changé ailleurs');

-- A field changed elsewhere, another here ----------------------------------------------------------

update base set state = jsonb_build_object('title', 'Particules は et が',
  'fields', '{"statut": "En cours", "note": 12}'::jsonb, 'content', state -> 'content');
update public.entries set fields = fields || '{"note": 15}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000011';

select is(
  (select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000011', (select state from base),
     '{"fields": {"statut": "Fini", "note": 12}}') -> 'conflict'),
  'false'::jsonb,
  'Des champs différents changés ici et ailleurs ne sont pas un conflit');

select is(
  (select fields from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  '{"statut": "Fini", "note": 15}'::jsonb,
  'Le champ changé ailleurs garde sa valeur, celui changé ici prend la sienne');

select is(
  (select title from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  'Particules は et が',
  'Un titre que la modification ne touche pas ne change pas');

-- The same field, the same value -------------------------------------------------------------------

update base set state = jsonb_set(state, '{fields}', '{"statut": "Fini", "note": 15}');
update public.entries set fields = fields || '{"note": 16}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000011';

select is(
  (select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000011', (select state from base),
     '{"fields": {"statut": "Fini", "note": 16}}') -> 'conflict'),
  'false'::jsonb,
  'La même valeur donnée ici et ailleurs n''est pas un conflit');

-- The title changed elsewhere and here ------------------------------------------------------------

update base set state = jsonb_set(state, '{fields}', '{"statut": "Fini", "note": 16}');
update public.entries set title = 'Particules (bis)'
  where id = 'aaaaaaaa-0000-4000-8000-000000000011';

select is(
  (select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000011', (select state from base),
     '{"title": "Particules : révision"}') -> 'conflict'),
  'true'::jsonb,
  'Un titre changé ici et ailleurs est un conflit');

select is(
  (select title from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  'Particules : révision',
  'La version faite sans réseau l''emporte');

select results_eq(
  $$ select snapshot ->> 'title', actor from public.entry_versions
     where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011' and reason = 'offline' $$,
  $$ values ('Particules (bis)'::text, 'user'::text) $$,
  'Le titre qu''elle remplace est gardé dans l''historique');

select is(
  (select count(*)::int from public.entry_versions
   where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011' and created_at = now()),
  1,
  'Une seule version pour ce changement');

-- The text, and a field, changed in both places ---------------------------------------------------

update base set state = jsonb_set(state, '{title}', '"Particules : révision"');
update public.entries
  set content = '{"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "は ailleurs"}]}]}',
    fields = fields || '{"statut": "À revoir"}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000011';

select is(
  (select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000011', (select state from base),
     '{"content": {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "は ici"}]}]},
       "content_text": "は ici", "fields": {"statut": "En cours", "note": 16}}') - 'fields'),
  '{"conflict": true}'::jsonb,
  'Un texte et un champ changés ici et ailleurs sont un conflit');

select results_eq(
  $$ select content_text, fields ->> 'statut' from public.entries
     where id = 'aaaaaaaa-0000-4000-8000-000000000011' $$,
  $$ values ('は ici'::text, 'En cours'::text) $$,
  'Le texte et le champ faits sans réseau l''emportent');

-- An entry in the trash, the answer, another account ----------------------------------------------

update public.entries set deleted_at = now() where id = 'aaaaaaaa-0000-4000-8000-000000000011';

select is(
  (select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000011',
     '{"title": "Particules : révision", "fields": {}, "content": null}',
     '{"fields": {"etoiles": 4}}') -> 'fields' -> 'etoiles'),
  '4'::jsonb,
  'Une fiche mise à la corbeille entre-temps reçoit quand même les changements, et la réponse donne ses champs');

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select throws_ok(
  $$ select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000011',
       '{"title": "x", "fields": {}, "content": null}', '{"title": "Piraté"}') $$,
  'P0002', 'Entry not found',
  'Un autre compte ne peut pas changer la fiche');

reset role;
select is(
  (select title from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  'Particules : révision',
  'La fiche n''a pas changé');

set local role anon;
select throws_ok(
  $$ select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000011', '{}', '{}') $$,
  '42501', null,
  'Sans compte, la fonction est refusée');

select * from finish();
rollback;
