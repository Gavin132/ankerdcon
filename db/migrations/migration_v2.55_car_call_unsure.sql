-- v2.55: "Ik weet het nog niet" on the Discord "who brings a car?" message, and who said it.
--
-- Run AFTER or before the deploy: nothing breaks without it (the code skips the table when it is missing), but
-- until it is run the new button answers "nog niet beschikbaar" and the admin list of undecided people stays empty.
-- Safe to run twice.

CREATE TABLE IF NOT EXISTS car_call_unsure (
  event_id   text        NOT NULL,
  user_name  text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_name)
);

-- Only the backend (service role) reads it, like every other table.
ALTER TABLE car_call_unsure ENABLE ROW LEVEL SECURITY;
GRANT ALL ON car_call_unsure TO service_role;
