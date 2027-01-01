-- v2.51: a reminder an hour before a ride leaves.
--
-- Run BEFORE deploying the code that uses it (without it no departure reminder is sent; nothing else depends on it).
-- Safe to run twice. `reminded_at` is when the riders were told, so they are told once. Members who already chose
-- some notifications get the new one too; whoever switched everything off stays that way.

ALTER TABLE rides ADD COLUMN IF NOT EXISTS reminded_at timestamptz;

UPDATE profiles
   SET notification_categories = array_append(notification_categories, 'ride_reminder')
 WHERE cardinality(notification_categories) > 0
   AND NOT ('ride_reminder' = ANY(notification_categories));
