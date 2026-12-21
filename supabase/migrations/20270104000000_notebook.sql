-- DamdiPedia v2, step 4 lot 5: the bridge to Gemini Notebook (spec 8.9). Revision and mock exams on
-- course documents happen there; the app links a space to its notebook, and exports chosen entries
-- as one Markdown file to add to it as a source (built in the browser: nothing new in the base for
-- the export). An entry links to its notebook through a field of kind notebook_link, as before.
-- - spaces.notebook_url: the link to the space's notebook, an https address. The backups copy every
--   column of spaces, so they take it with them.

alter table public.spaces
  add column notebook_url text
    check (notebook_url is null or (notebook_url ~ '^https://[^[:space:]]+$' and length(notebook_url) <= 2000));
