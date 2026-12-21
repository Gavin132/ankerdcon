-- v2.56: an admin says by hand who has a ticket for an event and who has not (Admin > Tickets).
--
-- Run before or after the deploy: nothing breaks without it (the list of marks reads as
-- empty), but until it is run, marking somebody fails with "Databasefout".
-- Safe to run twice.

CREATE TABLE IF NOT EXISTS ticket_marks (
  event_id   text        NOT NULL,
  user_name  text        NOT NULL,
  -- true: has a ticket (bought it themselves, say); false: has none, whatever the payment requests say.
  has_ticket boolean     NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_name)
);

-- Only the backend (service role) reads it, like every other table.
ALTER TABLE ticket_marks ENABLE ROW LEVEL SECURITY;
GRANT ALL ON ticket_marks TO service_role;
