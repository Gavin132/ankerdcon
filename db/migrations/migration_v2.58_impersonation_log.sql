-- v2.58: what admins did while logged in as somebody else (Admin > Inloggen als gebruiker > Logboek).
--
-- Run before or after the deploy: "log in as" keeps working without it (the server log still has everything), but until
-- it is run nothing is kept here and the Logboek says it could not be loaded. Safe to run twice.

CREATE TABLE IF NOT EXISTS impersonation_log (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at           timestamptz NOT NULL DEFAULT now(),
  -- Names as they were then, so a later rename or a deleted account does not change the record.
  admin_name   text        NOT NULL,
  member_name  text        NOT NULL,
  -- 'LOGIN' for the logging in itself, else the HTTP method of the change.
  method       text        NOT NULL,
  path         text        NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS impersonation_log_at_idx ON impersonation_log (at DESC);

-- Only the backend (service role) reads it, like every other table.
ALTER TABLE impersonation_log ENABLE ROW LEVEL SECURITY;
GRANT ALL ON impersonation_log TO service_role;
