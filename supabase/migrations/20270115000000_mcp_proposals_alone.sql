-- DamdiPedia v2, step 6, lot 8 (fix): Claude's proposals made outside a session.
-- A proposal belonged to exactly one group: the capture it was filed from, or the entry Étoffer or
-- a rewrite worked on (20261218000000_ai_settings.sql). Then the connector (20261230000000_mcp.sql)
-- let Claude propose changes without a session, waiting for the user's agreement in the
-- conversation, with no group at all: the database refused them (seen when Claude filled an entry
-- from the web). A proposal still belongs to one group at most; one of Claude's may have none.

alter table public.ai_proposals drop constraint ai_proposals_one_group;
alter table public.ai_proposals
  add constraint ai_proposals_one_group check (
    not (capture_id is not null and subject_entry_id is not null)
    and (origin = 'mcp' or capture_id is not null or subject_entry_id is not null)
  );
