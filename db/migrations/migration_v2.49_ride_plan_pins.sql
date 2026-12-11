-- v2.49: where the admins put each car on the planning map (Admin > Planning).
--
-- Run BEFORE deploying the code that uses it (the planning page answers 503 until then; nothing else depends on it).
-- Safe to run twice. A pin is only for the admins' own overview, so it lives in its own table instead of on `rides`,
-- which every member can read. A pin goes away with its ride.

CREATE TABLE IF NOT EXISTS ride_plan_pins (
  ride_id uuid PRIMARY KEY REFERENCES rides(id) ON DELETE CASCADE,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Only the backend (service role) reads it, like every other table. Without the grant it answers "permission denied"
-- and a pin cannot be saved. Already ran this file before the grant was in it? Run it again.
ALTER TABLE ride_plan_pins ENABLE ROW LEVEL SECURITY;
GRANT ALL ON ride_plan_pins TO service_role;
