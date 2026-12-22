-- v2.57: "Ik zoek een lift" and "Ik regel het zelf" under Vervoer.
--
-- Run before or after the deploy: nothing breaks without it (nobody has answered then), but until it is run,
-- choosing one of the two fails with "Databasefout". Safe to run twice.

CREATE TABLE IF NOT EXISTS transport_answers (
  event_id   text        NOT NULL,
  user_name  text        NOT NULL,
  direction  text        NOT NULL CHECK (direction IN ('Inbound', 'Outbound')),
  answer     text        NOT NULL CHECK (answer IN ('lift', 'self')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_name, direction)
);

-- Only the backend (service role) reads it, like every other table.
ALTER TABLE transport_answers ENABLE ROW LEVEL SECURITY;
GRANT ALL ON transport_answers TO service_role;
