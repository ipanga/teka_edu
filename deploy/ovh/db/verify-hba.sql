-- Read-only check after the proposed pg_hba.conf change and reload (run as postgres via peer). Expected: no error rows,
-- exactly the four teka_production lines, and the pre-existing rules unchanged (compare with the saved backup).
\set ON_ERROR_STOP on
SELECT line_number, type, database, user_name, address, netmask, auth_method, error
  FROM pg_catalog.pg_hba_file_rules WHERE error IS NOT NULL OR 'teka_production' = ANY (database) ORDER BY line_number;
SELECT count(*) AS hba_errors FROM pg_catalog.pg_hba_file_rules WHERE error IS NOT NULL;
