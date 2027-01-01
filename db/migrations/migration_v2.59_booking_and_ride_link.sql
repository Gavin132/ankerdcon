-- v2.59: the name a hotel is booked under, and asking for the ride costs in the app.
--
-- Run BEFORE the deploy: changing an event writes hotel_booking_name, and asking for ride costs writes the other two.
-- Safe to run twice.

-- "Op naam van": what you say at the desk. Shown in Event > Hotel.
ALTER TABLE events ADD COLUMN IF NOT EXISTS hotel_booking_name text;

-- The driver's payment link: everybody in the car pays the same amount, so one link does for all of them.
ALTER TABLE ride_costs ADD COLUMN IF NOT EXISTS payment_url text;
-- When the driver last asked for the money.
ALTER TABLE ride_costs ADD COLUMN IF NOT EXISTS asked_at timestamptz;
