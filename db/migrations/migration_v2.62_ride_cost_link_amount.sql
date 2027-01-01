-- v2.62: which amount a driver's payment link for the ride costs was made for.
--
-- Run before or after the deploy: until it has run, a link stays visible when the amount per person changes.
-- Safe to run twice.

ALTER TABLE ride_costs ADD COLUMN IF NOT EXISTS link_amount numeric(8,2);
