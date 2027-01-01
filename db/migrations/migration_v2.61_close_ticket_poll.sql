-- v2.61: a ticket poll can be closed (and opened again) without saying who bought the tickets.
--
-- Run before or after the deploy: until it has run, "Poll sluiten" fails and nothing else changes.
-- Safe to run twice.

ALTER TABLE ticket_polls DROP CONSTRAINT IF EXISTS ticket_polls_status_check;
ALTER TABLE ticket_polls ADD CONSTRAINT ticket_polls_status_check CHECK (status IN ('open', 'closed', 'bought'));
