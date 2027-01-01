-- v2.53: what a meeting point is for ("groepsfoto"), shown with it and in its message.
--
-- Run BEFORE deploying the code that uses it (without it, a meeting point with a "waarvoor" cannot be saved; one
-- without still can). Safe to run twice.

ALTER TABLE meeting_points ADD COLUMN IF NOT EXISTS purpose text;
