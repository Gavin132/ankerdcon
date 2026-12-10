-- v2.48: a photo of a receipt with its lines on an expense, for members to claim (issue 110).
--
-- Run BEFORE deploying the code that uses it, after v2.45. Safe to run twice. Without these columns adding a
-- receipt fails; ordinary expenses keep working.

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt_url TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt_items JSONB;
