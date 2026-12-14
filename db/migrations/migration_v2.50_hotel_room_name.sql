-- v2.50: a name for a hotel room, next to its number.
--
-- Run BEFORE deploying the code that uses it (without it, naming a room fails; everything else about rooms keeps
-- working). Safe to run twice. The number is only handed out at check-in, the name can be given weeks before.

ALTER TABLE hotel_rooms ADD COLUMN IF NOT EXISTS name text;
