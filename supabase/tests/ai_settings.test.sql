-- Step 2, lot 4: the AI profile, the validation policy (spec 8.4) applied when filing, Étoffer and
-- rewriting (proposals about an entry), add_field, an entry's links and today's AI use.
-- Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(63);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

-- Account A: Guitare, the type Morceau, three songs, two captures.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Guitare');
insert into public.entry_types (id, name, fields) values ('aaaaaaaa-0000-4000-8000-000000000010',
  'Morceau', '[{"key": "statut", "label": "Statut", "kind": "status", "options": [
    {"value": "a_apprendre", "label": "À apprendre"}, {"value": "en_cours", "label": "En cours"},
    {"value": "appris", "label": "Appris"}]},
    {"key": "capo", "label": "Capo", "kind": "number"}, {"key": "bpm", "label": "BPM", "kind": "number"}]');
insert into public.entries (id, type_id, title, fields, content, content_text) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Wonderwall',
    '{"statut": "en_cours"}', null, ''),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000010',
    'Hotel California', '{}', null, ''),
  ('aaaaaaaa-0000-4000-8000-000000000014', 'aaaaaaaa-0000-4000-8000-000000000010',
    'Nothing Else Matters', '{"statut": "en_cours"}',
    '{"type": "doc", "content": [{"type": "paragraph", "content": [
      {"type": "text", "text": "Capo 0, 46 bpm, en mi mineur."}]}]}',
    'Capo 0, 46 bpm, en mi mineur.');
insert into public.entry_spaces (entry_id, space_id) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('aaaaaaaa-0000-4000-8000-000000000014', 'aaaaaaaa-0000-4000-8000-000000000001');
insert into public.captures (id, raw_text) values
  ('aaaaaaaa-0000-4000-8000-000000000020',
    'J''ai enfin Wonderwall en entier. Un pote m''a conseillé Stairway to Heaven.'),
  ('aaaaaaaa-0000-4000-8000-000000000021', 'Hotel California au capo 3.');

-- AI profile --------------------------------------------------------------------------------------

select lives_ok(
  $$ select public.set_ai_profile_notes('Je suis la chaîne Cours de japonais !') $$,
  'Les notes du profil IA s’enregistrent');
select is((select notes from public.ai_profile), 'Je suis la chaîne Cours de japonais !',
  'Le compte relit ses notes');
select lives_ok($$ select public.set_ai_profile_notes('Guitare depuis deux ans.') $$,
  'Les notes se remplacent');
select results_eq($$ select notes from public.ai_profile $$,
  $$ values ('Guitare depuis deux ans.') $$, 'Une seule ligne par compte');
select throws_ok($$ select public.set_ai_profile_notes(repeat('a', 1001)) $$, '23514', null,
  'Les notes tiennent en 1000 caractères');
select throws_ok($$ update public.ai_profile set generated = 'Niveau 4 partout' $$, '42501', null,
  'La partie générée ne s’écrit pas depuis l’app');

-- Validation policy -------------------------------------------------------------------------------

select throws_ok($$ select public.save_ai_settings('[]'::jsonb) $$, '23514', null,
  'La politique de validation est un objet');
select lives_ok(
  $$ select public.save_ai_settings('{"create_entry": "auto", "link": "auto", "add_field": "auto"}') $$,
  'La politique de validation s’enregistre');
select ok(
  private.is_automatic('create_entry', null) and not private.is_automatic('update_entry', null)
    and not private.is_automatic('add_field', null),
  'Ajouter un champ attend toujours, même si les réglages disent le contraire');

-- Filing with the policy --------------------------------------------------------------------------

select lives_ok($$ select public.file_capture_with_ai(
  'aaaaaaaa-0000-4000-8000-000000000020',
  (select raw_text from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000020'),
  '{"space_id": "aaaaaaaa-0000-4000-8000-000000000001", "date": "2026-12-13",
    "content": {"type": "doc", "content": []}, "content_text": "Wonderwall en entier."}',
  '[{"id": "aaaaaaaa-0000-4000-8000-000000000031", "op": "create_entry",
     "payload": {"type_id": "aaaaaaaa-0000-4000-8000-000000000010",
       "space_ids": ["aaaaaaaa-0000-4000-8000-000000000001"], "title": "Stairway to Heaven",
       "fields": {"statut": "a_apprendre"}}},
    {"id": "aaaaaaaa-0000-4000-8000-000000000032", "op": "update_entry",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000011",
     "payload": {"fields": {"statut": "appris"}}},
    {"id": "aaaaaaaa-0000-4000-8000-000000000033", "op": "link",
     "payload": {"from": {"session": true},
       "to": {"proposal_id": "aaaaaaaa-0000-4000-8000-000000000031"}, "kind": "mentions"}},
    {"id": "aaaaaaaa-0000-4000-8000-000000000034", "op": "link",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000011",
     "payload": {"from": {"session": true},
       "to": {"entry_id": "aaaaaaaa-0000-4000-8000-000000000011"}, "kind": "mentions"}},
    {"id": "aaaaaaaa-0000-4000-8000-000000000035", "op": "add_field",
     "payload": {"type_id": "aaaaaaaa-0000-4000-8000-000000000010",
       "field": {"key": "accordage", "label": "Accordage", "kind": "text"}}}]'
) $$, 'Le rangement applique ce que les réglages laissent faire à l’IA');
select results_eq(
  $$ select id::text, status from public.ai_proposals
     where capture_id = 'aaaaaaaa-0000-4000-8000-000000000020' order by position $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000031', 'applied'),
            ('aaaaaaaa-0000-4000-8000-000000000032', 'pending'),
            ('aaaaaaaa-0000-4000-8000-000000000033', 'applied'),
            ('aaaaaaaa-0000-4000-8000-000000000034', 'applied'),
            ('aaaaaaaa-0000-4000-8000-000000000035', 'pending') $$,
  'Créer et relier se font seuls, même vers la fiche créée ; modifier et ajouter un champ attendent');
select is((select status from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000020'),
  'proposed', 'La capture attend la validation du reste');
select is((select count(*)::int from public.entries where title = 'Stairway to Heaven'), 1,
  'La fiche est créée tout de suite');

select lives_ok($$ select public.decide_proposals('aaaaaaaa-0000-4000-8000-000000000020',
  array['aaaaaaaa-0000-4000-8000-000000000032', 'aaaaaaaa-0000-4000-8000-000000000035']::uuid[]) $$,
  'Valider applique ce qui attendait');
select is(
  (select fields ->> 'statut' from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  'appris', 'La modification validée est appliquée');
select ok(
  (select fields @> '[{"key": "accordage", "label": "Accordage", "kind": "text"}]'
   from public.entry_types where id = 'aaaaaaaa-0000-4000-8000-000000000010'),
  'Le champ validé est ajouté au type');

select lives_ok($$ select public.undo_decisions('aaaaaaaa-0000-4000-8000-000000000020') $$,
  'Annuler défait aussi ce qui s’était fait seul');
select is((select count(*)::int from public.entries where title = 'Stairway to Heaven'), 0,
  'La fiche créée d’office disparaît');
select ok(
  not (select fields @> '[{"key": "accordage"}]'
       from public.entry_types where id = 'aaaaaaaa-0000-4000-8000-000000000010'),
  'Le champ ajouté est retiré du type');
select is(
  (select count(*)::int from public.ai_proposals
   where capture_id = 'aaaaaaaa-0000-4000-8000-000000000020' and status = 'pending'),
  5, 'Toutes les propositions attendent de nouveau');

select lives_ok(
  $$ select public.save_ai_settings('{"create_entry": "auto", "update_entry": "auto", "link": "auto"}') $$,
  'Tout peut devenir automatique');
select lives_ok($$ select public.file_capture_with_ai(
  'aaaaaaaa-0000-4000-8000-000000000021', 'Hotel California au capo 3.',
  '{"space_id": "aaaaaaaa-0000-4000-8000-000000000001", "date": "2026-12-13",
    "content": {"type": "doc", "content": []}, "content_text": "Hotel California au capo 3."}',
  '[{"id": "aaaaaaaa-0000-4000-8000-000000000036", "op": "update_entry",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000012",
     "payload": {"fields": {"capo": 3}}},
    {"id": "aaaaaaaa-0000-4000-8000-000000000037", "op": "link",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000012",
     "payload": {"from": {"session": true},
       "to": {"entry_id": "aaaaaaaa-0000-4000-8000-000000000012"}, "kind": "mentions"}}]'
) $$, 'Une capture dont tout est automatique se range');
select is((select status from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000021'),
  'done', 'Elle ne passe pas par « À ranger »');
select is(
  (select fields ->> 'capo' from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000012'),
  '3', 'Sa modification est faite');
select lives_ok($$ select public.save_ai_settings('{}') $$, 'Tout redevient à valider');

-- Étoffer -----------------------------------------------------------------------------------------

select throws_ok(
  $$ select public.store_entry_proposals('aaaaaaaa-0000-4000-8000-000000000014', 'web', '[]') $$,
  '22023', null, 'Un genre de demande inconnu est refusé');
select throws_ok($$ select public.store_entry_proposals('aaaaaaaa-0000-4000-8000-000000000014',
  'enrich', '[{"op": "update_entry", "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000014",
    "payload": {"fields": {"statut": "appris"}}}]') $$,
  '22023', null, 'Étoffer ne remplit que des champs vides');
select throws_ok($$ select public.store_entry_proposals('aaaaaaaa-0000-4000-8000-000000000014',
  'enrich', '[{"op": "update_entry", "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000011",
    "payload": {"fields": {"capo": 1}, "only_empty": true}}]') $$,
  '22023', null, 'Étoffer ne touche qu’à la fiche demandée');
select throws_ok($$ select public.store_entry_proposals('aaaaaaaa-0000-4000-8000-000000000014',
  'enrich', '[{"op": "link", "payload": {
    "from": {"entry_id": "aaaaaaaa-0000-4000-8000-000000000014"},
    "to": {"entry_id": "aaaaaaaa-0000-4000-8000-000000000012"}, "kind": "mentions"}}]') $$,
  '22023', null, 'Étoffer relie avec « lié à » seulement');

select is(
  public.store_entry_proposals('aaaaaaaa-0000-4000-8000-000000000014', 'enrich',
  '[{"id": "aaaaaaaa-0000-4000-8000-000000000041", "op": "update_entry",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000014",
     "payload": {"fields": {"capo": 0}, "only_empty": true}, "quote": "Capo 0"},
    {"id": "aaaaaaaa-0000-4000-8000-000000000042", "op": "update_entry",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000014",
     "payload": {"fields": {"bpm": 46}, "only_empty": true}, "quote": "46 bpm"},
    {"id": "aaaaaaaa-0000-4000-8000-000000000043", "op": "link",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000012",
     "payload": {"from": {"entry_id": "aaaaaaaa-0000-4000-8000-000000000014"},
       "to": {"entry_id": "aaaaaaaa-0000-4000-8000-000000000012"}, "kind": "related_to"}}]') - 'ids',
  '{"applied": 0, "pending": 3}'::jsonb, 'Les propositions d’Étoffer attendent la validation');
select lives_ok($$ update public.entries set fields = fields || '{"bpm": 50}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000014' $$, 'Un champ est rempli à la main entre-temps');
select lives_ok($$ select public.decide_entry_proposals(
  array['aaaaaaaa-0000-4000-8000-000000000041', 'aaaaaaaa-0000-4000-8000-000000000042',
        'aaaaaaaa-0000-4000-8000-000000000043']::uuid[],
  array['aaaaaaaa-0000-4000-8000-000000000041', 'aaaaaaaa-0000-4000-8000-000000000042',
        'aaaaaaaa-0000-4000-8000-000000000043']::uuid[]) $$,
  'Valider applique les propositions acceptées');
select is(
  (select fields from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000014'),
  '{"statut": "en_cours", "capo": 0, "bpm": 50}'::jsonb,
  'Le champ vide est rempli, celui rempli entre-temps garde sa valeur');
select results_eq(
  $$ select entry_id, kind, outgoing from public.entry_links('aaaaaaaa-0000-4000-8000-000000000012')
     where kind = 'related_to' $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000014'::uuid, 'related_to', false) $$,
  'La fiche reliée voit le lien entrant');
select throws_ok($$ select public.decide_entry_proposals(
  array['aaaaaaaa-0000-4000-8000-000000000041']::uuid[],
  array['aaaaaaaa-0000-4000-8000-000000000041']::uuid[]) $$,
  '23514', null, 'Une proposition décidée ne se décide pas deux fois');

select lives_ok($$ select public.undo_entry_proposals(
  array['aaaaaaaa-0000-4000-8000-000000000041', 'aaaaaaaa-0000-4000-8000-000000000042',
        'aaaaaaaa-0000-4000-8000-000000000043']::uuid[]) $$, 'Annuler défait Étoffer');
select is(
  (select fields from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000014'),
  '{"statut": "en_cours", "bpm": 50}'::jsonb, 'Le champ rempli par l’IA redevient vide');
select is(
  (select count(*)::int from public.ai_proposals
   where subject_entry_id = 'aaaaaaaa-0000-4000-8000-000000000014' and status = 'pending'),
  3, 'Les propositions attendent de nouveau');
select is(
  (select count(*)::int from public.relations
   where from_id = 'aaaaaaaa-0000-4000-8000-000000000014'),
  0, 'Le lien ajouté est retiré');

select lives_ok($$ select public.save_ai_settings('{"update_entry": "auto"}') $$,
  'Modifier une fiche devient automatique');
select is(
  public.store_entry_proposals('aaaaaaaa-0000-4000-8000-000000000014', 'enrich',
  '[{"id": "aaaaaaaa-0000-4000-8000-000000000044", "op": "update_entry",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000014",
     "payload": {"fields": {"capo": 0}, "only_empty": true}}]') - 'ids',
  '{"applied": 1, "pending": 0}'::jsonb, 'Étoffer suit aussi les réglages');
select is(
  (select count(*)::int from public.ai_proposals
   where subject_entry_id = 'aaaaaaaa-0000-4000-8000-000000000014' and status = 'pending'),
  0, 'Une nouvelle demande remplace celle qui attendait');

-- Rewriting ---------------------------------------------------------------------------------------

select is(
  public.store_entry_proposals('aaaaaaaa-0000-4000-8000-000000000014', 'rewrite',
  '[{"id": "aaaaaaaa-0000-4000-8000-000000000051", "op": "rewrite_entry",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000014",
     "payload": {"content": {"type": "doc", "content": [{"type": "paragraph", "content": [
       {"type": "text", "text": "Capo 0 · 46 bpm · mi mineur"}]}]},
       "content_text": "Capo 0 · 46 bpm · mi mineur",
       "before_text": "Capo 0, 46 bpm, en mi mineur."}}]') - 'ids',
  '{"applied": 0, "pending": 1}'::jsonb, 'Réécrire attend la validation au début');
select lives_ok($$ select public.decide_entry_proposals(
  array['aaaaaaaa-0000-4000-8000-000000000051']::uuid[],
  array['aaaaaaaa-0000-4000-8000-000000000051']::uuid[]) $$, 'La réécriture validée s’applique');
select is(
  (select content_text from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000014'),
  'Capo 0 · 46 bpm · mi mineur', 'Le texte propre remplace le contenu');
select is(
  (select raw_text from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000014'),
  'Capo 0, 46 bpm, en mi mineur.', 'Le texte d’origine reste à côté');
select lives_ok($$ select public.undo_entry_proposals(
  array['aaaaaaaa-0000-4000-8000-000000000051']::uuid[]) $$, 'La réécriture s’annule');
select ok(
  (select content_text = 'Capo 0, 46 bpm, en mi mineur.' and raw_text is null
   from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000014'),
  'Annuler remet le texte d’avant');
select lives_ok($$ update public.entries
  set content_text = 'Capo 0, 46 bpm, en mi mineur. Solo à travailler.'
  where id = 'aaaaaaaa-0000-4000-8000-000000000014' $$, 'Le texte change entre-temps');
select throws_ok($$ select public.decide_entry_proposals(
  array['aaaaaaaa-0000-4000-8000-000000000051']::uuid[],
  array['aaaaaaaa-0000-4000-8000-000000000051']::uuid[]) $$,
  '23514', null, 'Une réécriture d’un texte qui a changé depuis est refusée');
select lives_ok(
  $$ select public.save_ai_settings(
       '{"rewrite_entry": {"aaaaaaaa-0000-4000-8000-000000000010": "auto"}}') $$,
  'Réécrire devient automatique pour les morceaux');
select is(
  public.store_entry_proposals('aaaaaaaa-0000-4000-8000-000000000014', 'rewrite',
  '[{"id": "aaaaaaaa-0000-4000-8000-000000000052", "op": "rewrite_entry",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000014",
     "payload": {"content": {"type": "doc", "content": []}, "content_text": "Propre.",
       "before_text": "Capo 0, 46 bpm, en mi mineur. Solo à travailler."}}]') - 'ids',
  '{"applied": 1, "pending": 0}'::jsonb, 'Réécrire peut se faire seul, type par type');

-- Links ---------------------------------------------------------------------------------------------

select lives_ok($$ insert into public.relations (from_id, to_id, kind) values (
  'aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000011', 'related_to') $$,
  'Une fiche est reliée à une autre');
select results_eq(
  $$ select entry_id, kind, outgoing from public.entry_links('aaaaaaaa-0000-4000-8000-000000000011') $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000012'::uuid, 'related_to', false) $$,
  'Les liens d’une fiche se lisent dans les deux sens');
select lives_ok($$ update public.entries set deleted_at = now()
  where id = 'aaaaaaaa-0000-4000-8000-000000000012' $$, 'La fiche reliée part à la corbeille');
select is(
  (select count(*)::int from public.entry_links('aaaaaaaa-0000-4000-8000-000000000011')), 0,
  'Une fiche à la corbeille n’apparaît pas dans les liens');

-- Today's AI use ----------------------------------------------------------------------------------

select lives_ok($$ insert into public.ai_usage
  (feature, model, input_tokens, output_tokens, ok, created_at) values
  ('librarian', 'gemini', 100, 20, true, now()),
  ('librarian', 'gemini', 0, 0, false, now()),
  ('enrich', 'gemini', 50, 10, true, now()),
  ('librarian', 'gemini', 100, 20, true, now() - interval '2 days') $$,
  'Des appels sont notés');
select results_eq(
  $$ select f ->> 'feature', (f ->> 'calls')::int, (f ->> 'failed')::int, (f ->> 'input_tokens')::int
     from jsonb_array_elements(public.ai_usage_today() -> 'features') as f $$,
  $$ values ('librarian', 2, 1, 100), ('enrich', 1, 0, 50) $$,
  'La consommation du jour compte les appels depuis minuit, heure du Pacifique');
select ok(
  (select (u ->> 'since')::timestamptz <= now() and (u ->> 'resets_at')::timestamptz > now()
     and (u ->> 'resets_at')::timestamptz - (u ->> 'since')::timestamptz
       between interval '23 hours' and interval '25 hours'
   from public.ai_usage_today() as u),
  'Le jour du quota dure un jour');

-- Account B sees and changes nothing of A's ---------------------------------------------------------

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select is((select count(*)::int from public.ai_profile), 0, 'Un compte ne lit pas le profil d’un autre');
select throws_ok($$ select public.decide_entry_proposals(
  array['aaaaaaaa-0000-4000-8000-000000000052']::uuid[], '{}'::uuid[]) $$,
  '23514', null, 'Un compte ne décide pas des propositions d’un autre');
select throws_ok(
  $$ select public.store_entry_proposals('aaaaaaaa-0000-4000-8000-000000000014', 'enrich', '[]') $$,
  'P0002', null, 'Un compte ne demande rien sur la fiche d’un autre');
select is(public.ai_usage_today() -> 'features', '[]'::jsonb,
  'Un compte ne voit pas la consommation d’un autre');

select * from finish();
rollback;
