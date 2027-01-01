-- v2.52: a meeting point on the day ("15:00 at the main entrance"), with who is coming and who is later.
--
-- Run BEFORE deploying the code that uses it (without it, meeting points cannot be saved; nothing else depends on
-- it). Safe to run twice. Members who already chose some notifications get the new one; whoever switched everything
-- off stays that way.

CREATE TABLE IF NOT EXISTS meeting_points (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id    text        NOT NULL,
  day_id     uuid        REFERENCES event_days(id) ON DELETE CASCADE,
  meet_at    text        NOT NULL,
  place      text        NOT NULL,
  created_by text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS meeting_answers (
  meeting_id uuid NOT NULL REFERENCES meeting_points(id) ON DELETE CASCADE,
  user_name  text NOT NULL,
  answer     text NOT NULL CHECK (answer IN ('coming', 'late')),
  PRIMARY KEY (meeting_id, user_name)
);

-- Only the backend (service role) reads them, like every other table.
ALTER TABLE meeting_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_answers ENABLE ROW LEVEL SECURITY;
GRANT ALL ON meeting_points TO service_role;
GRANT ALL ON meeting_answers TO service_role;

UPDATE profiles
   SET notification_categories = array_append(notification_categories, 'meeting_point')
 WHERE cardinality(notification_categories) > 0
   AND NOT ('meeting_point' = ANY(notification_categories));
