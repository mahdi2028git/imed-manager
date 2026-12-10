-- Run only after the D1 write quota is available. Preflight: all four old tables exist; all four new names are absent.
-- Worker supports both names, and selects the active report using mihan_release.
-- Record row counts before/after. No data copy, no DROP, no change to real stock or invoices.
ALTER TABLE mihan_v10_review_rows RENAME TO mihan_matching_rows;
ALTER TABLE mihan_v10_runs RENAME TO mihan_matching_runs;
ALTER TABLE mihan_inbound_default_20261210 RENAME TO mihan_inbound_lines;
ALTER TABLE mihan_tree_inbound_20261210 RENAME TO mihan_tree_inbound_links;
-- Verify active run: SELECT kind,count(*) FROM mihan_matching_rows WHERE run_id=(SELECT json_extract(payload,'$.run_id') FROM mihan_release WHERE id='active') GROUP BY kind;
