-- DamdiPedia v2, step 10: private GitHub repos. The user gives DamdiPedia a GitHub token (a
-- fine-grained token that reads the contents of the repos chosen): the Worker checks it with
-- GitHub, then keeps it here encrypted (AES-GCM, with a key only the Worker holds, and the
-- account's id as associated data). The app reads the login and the expiry, never the token; a
-- backup holds only the ciphertext. One account per user; removing it deletes the row. Not in the
-- export (`EXPORT_TABLES`): a token is given again, not restored.

create table public.github_accounts (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  login text not null check (char_length(login) between 1 and 100),
  token_cipher text not null check (char_length(token_cipher) between 1 and 2000),
  -- When GitHub stops accepting the token; null when it does not expire.
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger set_updated_at before update on public.github_accounts
  for each row execute function public.set_updated_at();

alter table public.github_accounts enable row level security;
revoke all on public.github_accounts from anon;
grant all on public.github_accounts to service_role;
grant select, insert, update, delete on public.github_accounts to authenticated;
create policy "Owner reads" on public.github_accounts for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.github_accounts for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.github_accounts for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.github_accounts for delete to authenticated
  using (owner_id = (select auth.uid()));
