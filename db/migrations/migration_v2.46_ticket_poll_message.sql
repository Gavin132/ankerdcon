-- v2.46: remember the Discord message of a ticket poll, so a vote cast in the app can update it (issue 74).
--
-- Run BEFORE deploying the code that uses it. Safe to run twice. Without these columns polls still work and are
-- still posted; only the message does not follow votes cast in the app.

ALTER TABLE ticket_polls ADD COLUMN IF NOT EXISTS discord_channel_id TEXT;
ALTER TABLE ticket_polls ADD COLUMN IF NOT EXISTS discord_message_id TEXT;
