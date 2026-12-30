"""Meeting points: who may set, answer and remove one, and who hears about it."""
import pytest
from fastapi import BackgroundTasks, HTTPException

from app.models.meetings import AnswerMeetingRequest, CreateMeetingRequest
from app.routers import meetings


class _Result:
    def __init__(self, data):
        self.data = data


class _Query:
    def __init__(self, rows):
        self.rows, self.op, self.payload, self.filters, self.keys = rows, None, None, [], []

    def select(self, *_):
        return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload
        return self

    def upsert(self, payload, on_conflict=""):
        self.op, self.payload, self.keys = "upsert", payload, on_conflict.split(",")
        return self

    def delete(self):
        self.op = "delete"
        return self

    def eq(self, column, value):
        self.filters.append(lambda r: r.get(column) == value)
        return self

    def in_(self, column, values):
        self.filters.append(lambda r: r.get(column) in values)
        return self

    def gte(self, column, value):
        self.filters.append(lambda r: r.get(column) >= value)
        return self

    def execute(self):
        if self.op == "insert":
            row = {"id": f"m{len(self.rows) + 1}", **self.payload}
            self.rows.append(row)
            return _Result([row])
        if self.op == "upsert":
            self.rows[:] = [r for r in self.rows if not all(r[k] == self.payload[k] for k in self.keys)]
            self.rows.append(dict(self.payload))
            return _Result([self.payload])
        found = [r for r in self.rows if all(f(r) for f in self.filters)]
        if self.op == "delete":
            self.rows[:] = [r for r in self.rows if r not in found]
        return _Result(found)


class FakeSupabase:
    def __init__(self):
        self.tables = {
            "event_days": [{"id": "d1", "event_id": "trip1", "date": "2099-01-03", "participants": ["Sam", "Noor"]}],
            "meeting_points": [],
            "meeting_answers": [],
        }

    def table(self, name):
        return _Query(self.tables[name])


@pytest.fixture
def db(monkeypatch):
    fake = FakeSupabase()
    monkeypatch.setattr(meetings, "supabase", fake)
    return fake


def _create(tasks=None):
    body = CreateMeetingRequest(day_id="d1", meet_at="2099-01-03T15:00", place=" Hoofdingang ")
    settings = type("S", (), {"discord_bot_token": "t"})()
    return meetings.create_meeting("trip1", body, tasks or BackgroundTasks(), "Sam", settings)


def test_creating_one_marks_the_creator_as_coming_and_tells_the_others(db):
    tasks = BackgroundTasks()
    made = _create(tasks)
    assert made["place"] == "Hoofdingang"
    assert db.tables["meeting_answers"] == [{"meeting_id": made["id"], "user_name": "Sam", "answer": "coming"}]
    (task,) = tasks.tasks
    assert task.kwargs["eligible_names"] == {"Noor"}
    assert "Verzamelen om 15:00 bij Hoofdingang" in task.args[2]


def test_what_it_is_for_is_kept_and_named_in_the_message(db):
    tasks = BackgroundTasks()
    body = CreateMeetingRequest(day_id="d1", meet_at="2099-01-03T15:00", place="Hoofdingang", purpose=" groepsfoto ")
    settings = type("S", (), {"discord_bot_token": "t"})()
    made = meetings.create_meeting("trip1", body, tasks, "Sam", settings)
    assert made["purpose"] == "groepsfoto"
    assert "Waarvoor: groepsfoto" in tasks.tasks[0].args[2]


def test_answering_replaces_the_earlier_answer_and_can_be_taken_back(db):
    made = _create()
    for answer in ("coming", "late"):
        meetings.answer_meeting("trip1", made["id"], AnswerMeetingRequest(answer=answer), "Noor")
    assert [a["answer"] for a in db.tables["meeting_answers"] if a["user_name"] == "Noor"] == ["late"]
    meetings.answer_meeting("trip1", made["id"], AnswerMeetingRequest(answer=None), "Noor")
    assert [a["user_name"] for a in db.tables["meeting_answers"]] == ["Sam"]
    (listed,) = meetings.list_meetings("trip1", "Noor")
    assert [a["user_name"] for a in listed["answers"]] == ["Sam"]


def test_only_the_creator_or_an_admin_removes_it(db, monkeypatch):
    monkeypatch.setattr("app.dependencies._is_admin", lambda name: False)
    monkeypatch.setattr("app.dependencies.is_own_name", lambda me, owner: me == owner)
    made = _create()
    with pytest.raises(HTTPException) as refused:
        meetings.delete_meeting("trip1", made["id"], "Noor")
    assert refused.value.status_code == 403
    meetings.delete_meeting("trip1", made["id"], "Sam")
    assert db.tables["meeting_points"] == []


def test_a_day_of_another_trip_is_refused(db):
    import pytest
    from fastapi import HTTPException

    body = CreateMeetingRequest(day_id="d1", meet_at="2099-01-03T15:00", place="Hoofdingang")
    settings = type("S", (), {"discord_bot_token": "t"})()
    with pytest.raises(HTTPException) as caught:
        meetings.create_meeting("another-trip", body, BackgroundTasks(), "Sam", settings)
    assert caught.value.status_code == 400
    assert not db.tables.get("meeting_points")


def test_a_time_on_another_day_than_the_chosen_one_is_refused(db):
    import pytest
    from fastapi import HTTPException

    body = CreateMeetingRequest(day_id="d1", meet_at="2099-01-09T15:00", place="Hoofdingang")
    settings = type("S", (), {"discord_bot_token": "t"})()
    with pytest.raises(HTTPException):
        meetings.create_meeting("trip1", body, BackgroundTasks(), "Sam", settings)


def test_the_night_after_the_day_still_counts_as_that_day():
    assert meetings._on_day("2099-01-04T01:00", "2099-01-03")
    assert not meetings._on_day("2099-01-04T06:00", "2099-01-03")
    assert not meetings._on_day("2099-01-05T01:00", "2099-01-03")
