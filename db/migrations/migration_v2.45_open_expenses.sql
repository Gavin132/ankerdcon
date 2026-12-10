-- v2.45: expenses where everyone fills in their own amount (issue 109), and a payment link on an expense (issue 90).
--
-- Run BEFORE deploying the code that uses it. Safe to run twice. Existing expenses are unchanged; without these
-- columns only the two new options fail, ordinary expenses keep working.

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS open_split  BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS payment_url TEXT;
