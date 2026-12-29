-- A text from another app (plan, line 54): a session type per app, beside the default one. The
-- first session an app tells proposes its type (create_type), validated, undone and validated
-- again; the next ones are filed with it at once. Filing by hand keeps the default type. Run with
-- `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(25);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Sport');

create temporary table ids on commit drop as
select
  (select id from public.entry_types where system_kind = 'session') as session_type,
  'aaaaaaaa-0000-4000-8000-000000000001'::uuid as space_id;
grant select on ids to authenticated;

-- Several session types, one per app -----------------------------------------------------------

select throws_ok(
  $$ insert into public.entry_types (name, system_kind) values ('Autre séance', 'session') $$,
  '42501', null, 'Il n''y a qu''un type Séance par défaut');

select throws_ok(
  $$ insert into public.entry_types (name, app) values ('Notes Hevy', 'Hevy') $$,
  '23514', null, 'Seul un type de séance a une app');

-- The first session of an app: its type is proposed ---------------------------------------------

insert into public.captures (id, raw_text) values
  ('cccccccc-0000-4000-8000-000000000001', E'Séance du midi\nTractions\nSérie 1: 8 répétitions\n@app');

select lives_ok(
  $$ select public.file_capture_with_ai(
       'cccccccc-0000-4000-8000-000000000001',
       E'Séance du midi\nTractions\nSérie 1: 8 répétitions\n@app',
       jsonb_build_object('space_id', (select space_id from ids), 'date', '2026-12-29',
         'duration_min', 50, 'content', '{"type": "doc"}'::jsonb, 'content_text', 'Tractions.'),
       jsonb_build_array(jsonb_build_object(
         'id', 'dddddddd-0000-4000-8000-000000000001', 'op', 'create_type',
         'payload', jsonb_build_object(
           'app', 'Hevy', 'title', 'Séance Hevy',
           'field_defs', '[{"key": "volume", "label": "Volume", "kind": "number", "unit": "kg"},
                           {"key": "date", "label": "Jour", "kind": "date"}]'::jsonb,
           'template', '{"type": "doc", "content": [{"type": "paragraph"}]}'::jsonb,
           'fields', '{"volume": 640, "date": "2020-01-01"}'::jsonb,
           'session_title', 'Séance du midi',
           'content', '{"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Tractions : 8."}]}]}'::jsonb,
           'content_text', 'Tractions : 8.')))) $$,
  'Le Bibliothécaire range la séance et propose le type de l''app');

select results_eq(
  $$ select e.type_id = (select session_type from ids), e.title, e.fields
     from public.entries as e join public.captures as c on c.session_entry_id = e.id
     where c.id = 'cccccccc-0000-4000-8000-000000000001' $$,
  $$ values (true, ''::text, '{"date": "2026-12-29", "duration_min": 50}'::jsonb) $$,
  'En attendant, la séance a le type Séance par défaut');

select results_eq(
  $$ select c.status, p.status from public.captures as c
     join public.ai_proposals as p on p.capture_id = c.id
     where c.id = 'cccccccc-0000-4000-8000-000000000001' $$,
  $$ values ('proposed'::text, 'pending'::text) $$,
  'Créer un type attend toujours la validation');

select lives_ok(
  $$ select public.decide_proposals('cccccccc-0000-4000-8000-000000000001',
       array['dddddddd-0000-4000-8000-000000000001']::uuid[],
       '{"dddddddd-0000-4000-8000-000000000001": {"title": "Muscu (Hevy)", "fields": {"volume": 650}}}'::jsonb) $$,
  'Valider le type, renommé, avec une valeur corrigée');

select results_eq(
  $$ select name, app, system_kind, array(select f ->> 'key' from jsonb_array_elements(fields) as f),
       template is not null
     from public.entry_types where app is not null $$,
  $$ values ('Muscu (Hevy)'::text, 'Hevy'::text, 'session'::text,
             array['date', 'duration_min', 'difficulties', 'volume'], true) $$,
  'Le type de l''app : son nom, les champs d''une séance puis les siens, son modèle');

select results_eq(
  $$ select t.app, e.title, e.fields, e.content_text
     from public.entries as e join public.entry_types as t on t.id = e.type_id
     join public.captures as c on c.session_entry_id = e.id
     where c.id = 'cccccccc-0000-4000-8000-000000000001' $$,
  $$ values ('Hevy'::text, 'Séance du midi'::text,
             '{"date": "2026-12-29", "duration_min": 50, "volume": 650}'::jsonb, 'Tractions : 8.'::text) $$,
  'La séance prend le type de l''app, son titre, ses valeurs et son contenu ; sa date reste');

select results_eq(
  $$ select v.actor, v.reason, v.snapshot ->> 'content_text'
     from public.entry_versions as v join public.captures as c on c.session_entry_id = v.entry_id
     where c.id = 'cccccccc-0000-4000-8000-000000000001' $$,
  $$ values ('ai_app'::text, 'librarian'::text, 'Tractions.'::text) $$,
  'L''état d''avant reste dans l''historique de la séance');

select throws_ok(
  $$ insert into public.entry_types (name, system_kind, app) values ('Autre', 'session', ' hevy ') $$,
  '23505', null, 'Un seul type par app');

-- Filing by hand keeps the default type ------------------------------------------------------------

insert into public.captures (id, raw_text) values ('cccccccc-0000-4000-8000-000000000002', 'Footing.');

do $$
begin
  perform public.file_capture_as_session('cccccccc-0000-4000-8000-000000000002',
    (select space_id from ids), '2026-12-29');
end
$$;

select is(
  (select e.type_id from public.entries as e join public.captures as c on c.session_entry_id = e.id
   where c.id = 'cccccccc-0000-4000-8000-000000000002'),
  (select session_type from ids),
  'Ranger à la main donne le type Séance par défaut');

-- Undone, then validated again ------------------------------------------------------------------

select lives_ok(
  $$ select public.undo_decisions('cccccccc-0000-4000-8000-000000000001') $$, 'Annuler');

select results_eq(
  $$ select e.type_id = (select session_type from ids), e.title, e.fields, e.content_text
     from public.entries as e join public.captures as c on c.session_entry_id = e.id
     where c.id = 'cccccccc-0000-4000-8000-000000000001' $$,
  $$ values (true, ''::text, '{"date": "2026-12-29", "duration_min": 50}'::jsonb, 'Tractions.'::text) $$,
  'La séance retrouve son type et son état');

select is(
  (select count(*)::int from public.entry_types where app is not null), 0,
  'Le type fait pour l''app s''en va avec');

select lives_ok(
  $$ select public.decide_proposals('cccccccc-0000-4000-8000-000000000001',
       array['dddddddd-0000-4000-8000-000000000001']::uuid[]) $$,
  'Valider de nouveau');

select results_eq(
  $$ select t.name, e.fields ->> 'volume'
     from public.entries as e join public.entry_types as t on t.id = e.type_id
     join public.captures as c on c.session_entry_id = e.id
     where c.id = 'cccccccc-0000-4000-8000-000000000001' $$,
  $$ values ('Muscu (Hevy)'::text, '650'::text) $$,
  'Le type et la valeur, tels que corrigés la première fois');

-- The next sessions of the app are filed with its type at once ---------------------------------

insert into public.captures (id, raw_text) values ('cccccccc-0000-4000-8000-000000000003', 'Séance du soir');

select lives_ok(
  $$ select public.file_capture_with_ai(
       'cccccccc-0000-4000-8000-000000000003', 'Séance du soir',
       jsonb_build_object('space_id', (select space_id from ids), 'date', '2026-12-30',
         'type_id', (select id from public.entry_types where app = 'Hevy'),
         'title', '  Séance du soir  ',
         'fields', '{"volume": 900, "date": "2020-01-01", "duration_min": 5}'::jsonb,
         'content', '{"type": "doc"}'::jsonb, 'content_text', 'Curl.')) $$,
  'Une séance suivante de l''app');

select results_eq(
  $$ select t.app, e.title, e.fields, c.status
     from public.entries as e join public.entry_types as t on t.id = e.type_id
     join public.captures as c on c.session_entry_id = e.id
     where c.id = 'cccccccc-0000-4000-8000-000000000003' $$,
  $$ values ('Hevy'::text, 'Séance du soir'::text, '{"date": "2026-12-30", "volume": 900}'::jsonb,
             'done'::text) $$,
  'Elle a le type de l''app, son titre et ses valeurs, sans rien à valider');

-- A type that is not the type of an app: the default one.
insert into public.entry_types (id, name) values ('eeeeeeee-0000-4000-8000-000000000001', 'Exercice');
insert into public.captures (id, raw_text) values ('cccccccc-0000-4000-8000-000000000004', 'Gainage.');

do $$
begin
  perform public.file_capture_with_ai(
    'cccccccc-0000-4000-8000-000000000004', 'Gainage.',
    jsonb_build_object('space_id', (select space_id from ids), 'date', '2026-12-30',
      'type_id', 'eeeeeeee-0000-4000-8000-000000000001', 'title', 'Gainage',
      'content', '{"type": "doc"}'::jsonb, 'content_text', 'Gainage.'));
end
$$;

select results_eq(
  $$ select e.type_id = (select session_type from ids), e.title
     from public.entries as e join public.captures as c on c.session_entry_id = e.id
     where c.id = 'cccccccc-0000-4000-8000-000000000004' $$,
  $$ values (true, ''::text) $$,
  'Un type qui n''est pas celui d''une app donne le type Séance par défaut');

-- The type stays while a session uses it ----------------------------------------------------------

select lives_ok(
  $$ select public.undo_decisions('cccccccc-0000-4000-8000-000000000001') $$,
  'Annuler la première séance');

select is(
  (select count(*)::int from public.entry_types where app = 'Hevy'), 1,
  'Le type de l''app reste : une autre séance l''a');

-- A type made meanwhile for the same app is used as it is.
select lives_ok(
  $$ select public.decide_proposals('cccccccc-0000-4000-8000-000000000001',
       array['dddddddd-0000-4000-8000-000000000001']::uuid[],
       '{"dddddddd-0000-4000-8000-000000000001": {"title": "Un autre nom"}}'::jsonb) $$,
  'Valider de nouveau');

select results_eq(
  $$ select t.name, (p.result ->> 'created')::boolean
     from public.ai_proposals as p join public.entry_types as t on t.id = (p.result ->> 'type_id')::uuid
     where p.id = 'dddddddd-0000-4000-8000-000000000001' $$,
  $$ values ('Muscu (Hevy)'::text, false) $$,
  'La séance prend le type qui existe, sans en faire un autre');

-- Another account sees nothing of it ----------------------------------------------------------------

create temporary table hevy on commit drop as
select id from public.entry_types where app = 'Hevy';
grant select on hevy to authenticated;

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select is(
  (select count(*)::int from public.entry_types where system_kind = 'session'), 1,
  'B ne voit que son propre type Séance');

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000009', 'B');
insert into public.captures (id, raw_text) values ('cccccccc-0000-4000-8000-000000000005', 'x');

do $$
begin
  perform public.file_capture_with_ai(
    'cccccccc-0000-4000-8000-000000000005', 'x',
    jsonb_build_object('space_id', 'aaaaaaaa-0000-4000-8000-000000000009', 'date', '2026-12-30',
      'type_id', (select id from hevy), 'title', 'x',
      'content', '{"type": "doc"}'::jsonb, 'content_text', 'x'));
end
$$;

select results_eq(
  $$ select t.app is null and t.system_kind = 'session', e.title
     from public.entries as e join public.entry_types as t on t.id = e.type_id
     join public.captures as c on c.session_entry_id = e.id
     where c.id = 'cccccccc-0000-4000-8000-000000000005' $$,
  $$ values (true, ''::text) $$,
  'Le type d''app d''un autre compte donne à B son propre type Séance');

select * from finish();
rollback;
