-- Step 3, lot 4: the next step (spec 6.7).
--
-- The idea itself is computed by the app, without the AI, from what it already reads (skills,
-- things to know, sessions). What is kept here is the user's say about it, in user_settings.ui:
--   next_step: { off: boolean, snoozed: { <idea key>: <day> }, done: { <idea key>: <day> } }
-- « Pas maintenant » hides an idea until the next day, « C'est réglé » sets a difficulty aside, and
-- the whole thing can be turned off. Kept with the account, so every device agrees.

alter table public.user_settings
  add constraint user_settings_ui_object check (jsonb_typeof(ui) = 'object');

-- Merges the keys given into user_settings.ui: a key given replaces the one stored, the others
-- stay. A key given as null is removed.
create function public.save_ui_settings(p_ui jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_ui is null or jsonb_typeof(p_ui) <> 'object' then
    raise exception 'The settings must be an object' using errcode = '22023';
  end if;
  if length(p_ui::text) > 20000 then
    raise exception 'The settings are too long' using errcode = '22023';
  end if;
  update public.user_settings
  set ui = jsonb_strip_nulls(ui || p_ui)
  where owner_id = (select auth.uid());
  if not found then
    raise exception 'Settings not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.save_ui_settings(jsonb) from public, anon;
grant execute on function public.save_ui_settings(jsonb) to authenticated;
