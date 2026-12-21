-- Step 4, lot 5: the link from a space to its Gemini Notebook. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Japonais');

select is(
  (select notebook_url from public.spaces where id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  null,
  'a new space has no notebook'
);

update public.spaces set notebook_url = 'https://notebooklm.google.com/notebook/abc-123'
  where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select is(
  (select notebook_url from public.spaces where id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  'https://notebooklm.google.com/notebook/abc-123',
  'a space keeps the link to its notebook'
);

select throws_ok(
  $$update public.spaces set notebook_url = 'http://notebooklm.google.com/notebook/abc'
    where id = 'aaaaaaaa-0000-4000-8000-000000000001'$$,
  '23514', null, 'the link is an https address'
);
select throws_ok(
  $$update public.spaces set notebook_url = 'https://notebooklm.google.com/a b'
    where id = 'aaaaaaaa-0000-4000-8000-000000000001'$$,
  '23514', null, 'the link holds no space'
);
select throws_ok(
  format('update public.spaces set notebook_url = %L where id = %L',
    'https://example.test/' || repeat('a', 2000), 'aaaaaaaa-0000-4000-8000-000000000001'),
  '23514', null, 'the link is at most 2000 characters long'
);

-- Account B neither sees nor changes it.
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
update public.spaces set notebook_url = null where id = 'aaaaaaaa-0000-4000-8000-000000000001';
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select is(
  (select notebook_url from public.spaces where id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  'https://notebooklm.google.com/notebook/abc-123',
  'another account cannot change the link'
);

select * from finish();
rollback;
