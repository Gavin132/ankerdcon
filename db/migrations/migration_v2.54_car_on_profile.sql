-- v2.54: what a member's car is ("Zwarte Opel Corsa") and its colour, shown on their profile card and on
-- the page of a ride they drive.
--
-- Run BEFORE deploying the code that uses it (without it, a profile with a car description or colour cannot be
-- saved; one without still can). Safe to run twice.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS car_description text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS car_color text;
