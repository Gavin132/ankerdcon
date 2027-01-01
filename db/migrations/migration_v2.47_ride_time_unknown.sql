-- v2.47: a car can be registered for an event before its departure time is known (issue 113).
--
-- Run BEFORE deploying the code that uses it. Safe to run twice. Without this column "Ik neem mijn auto mee"
-- fails; ordinary rides keep working.

ALTER TABLE rides ADD COLUMN IF NOT EXISTS time_known BOOLEAN NOT NULL DEFAULT TRUE;
