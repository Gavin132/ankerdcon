-- v2.60: the driver ticks off who has paid their share of the ride costs.
--
-- Run before or after the deploy: until it has run, ticking somebody off fails and nobody shows as paid.
-- Safe to run twice.

ALTER TABLE ride_costs ADD COLUMN IF NOT EXISTS paid_names text[] NOT NULL DEFAULT '{}';
