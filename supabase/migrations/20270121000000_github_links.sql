-- The GitHub links of the entries (step 10, follow-up): which entry holds which repo.
-- The Memory and Claude learn the repos of the base and the entry of each, so a question
-- naming a repo (« mon repo tank-game ») finds it: a field holding an address is not searchable
-- by its words. The Worker keeps the repo links among these values (githubRepoRef).

create function public.github_links()
returns table (entry_id uuid, title text, url text)
language sql
stable
security invoker
set search_path = ''
as $$
  select e.id, e.title, f.value #>> '{}'
  from public.entries as e
  cross join lateral jsonb_each(e.fields - '_sources') as f(key, value)
  where e.deleted_at is null
    and jsonb_typeof(f.value) = 'string'
    and (f.value #>> '{}') ilike '%github.com/%'
  order by e.updated_at desc, e.id;
$$;

revoke execute on function public.github_links() from public, anon;
grant execute on function public.github_links() to authenticated;
