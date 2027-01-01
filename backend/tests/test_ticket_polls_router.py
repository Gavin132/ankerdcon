"""The ticket vote: who may open, vote on and close it."""
import itertools
from types import SimpleNamespace

import pytest
from fastapi import BackgroundTasks, HTTPException

from app import dependencies
from app.models.ticket_poll import (
    CastVoteRequest,
    CloseTicketPollRequest,
    EditTicketOptionsRequest,
    OpenTicketPollRequest,
    SetTicketMarkRequest,
    TicketOption,
    TicketsBoughtRequest,
)
from app.routers import ticket_polls as router
from app.services import notification_service
from app.services.discord_polls import poll_message

_ids = itertools.count(1)


class _Result:
    def __init__(self, data):
        self.data = data


class _Query:
    def __init__(self, db, name):
        self.db, self.name = db, name
        self.op, self.payload, self.filters, self.conflict = "select", None, [], None

    def select(self, *_):
        return self

    def eq(self, col, val):
        self.filters.append(lambda r: r.get(col) == val)
        return self

    def in_(self, col, vals):
        self.filters.append(lambda r: r.get(col) in vals)
        return self

    def limit(self, *_):
        return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def upsert(self, payload, on_conflict=None):
        self.op, self.payload, self.conflict = "upsert", payload, on_conflict
        return self

    def delete(self):
        self.op = "delete"
        return self

    def execute(self):
        rows = self.db.tables[self.name]
        if self.op == "insert":
            row = {"id": f"id{next(_ids)}", "status": "open", "buyer": None, "chosen_option": None, **self.payload}
            rows.append(row)
            return _Result([row])
        if self.op == "upsert":
            keys = self.conflict.split(",")
            for r in rows:
                if all(r[k] == self.payload[k] for k in keys):
                    r.update(self.payload)
                    return _Result([r])
            rows.append(dict(self.payload))
            return _Result([self.payload])
        match = [r for r in rows if all(f(r) for f in self.filters)]
        if self.op == "update":
            for r in match:
                r.update(self.payload)
        elif self.op == "delete":
            for r in match:
                rows.remove(r)
        return _Result(match)


class FakeDb:
    def __init__(self, **tables):
        self.tables = {n: [] for n in ("events", "event_days", "ticket_polls", "ticket_votes", "ticket_marks")}
        self.tables.update(tables)

    def table(self, name):
        return _Query(self, name)


OPTIONS = OpenTicketPollRequest(options=[TicketOption(label="Za + Zo", price=85), TicketOption(label="Za", price=50)])
SETTINGS = SimpleNamespace(discord_bot_token="")


@pytest.fixture
def db(monkeypatch):
    fake = FakeDb(
        events=[{"id": "E", "title": "HMIA 2026"}],
        event_days=[{"id": "d1", "event_id": "E"}, {"id": "d2", "event_id": "E"}],
    )
    monkeypatch.setattr(router, "supabase", fake)
    monkeypatch.setattr(dependencies, "_is_admin", lambda name: name == "Admin")
    monkeypatch.setattr(dependencies, "_is_own_former_name", lambda *_: False)
    monkeypatch.setattr(router, "_profile_exists", lambda name: name in {"Sam", "Pip"})
    monkeypatch.setattr(dependencies, "_profile_exists", lambda name: name in {"Sam", "Pip"})
    monkeypatch.setattr(notification_service, "trip_names_for_day", lambda day_id: {"Sam", "Pip"})
    return fake


def open_poll(trip="E"):
    tasks = BackgroundTasks()
    poll = router.open_ticket_poll(trip, OPTIONS, tasks, SETTINGS, "Admin")
    return poll, tasks


def test_there_is_no_poll_until_an_admin_opens_one(db):
    assert router.get_ticket_poll("E", "Sam") is None


def test_opening_gives_the_options_ids_and_tells_the_trip(db):
    poll, tasks = open_poll()
    assert [(o.id, o.label, o.price) for o in poll.options] == [("o1", "Za + Zo", 85), ("o2", "Za", 50)]
    assert poll.status == "open"
    assert len(tasks.tasks) == 1


def test_a_trip_id_may_be_one_of_its_days(db):
    poll, _ = open_poll("d2")
    assert poll.event_id == "E"
    assert router.get_ticket_poll("d1", "Sam").id == poll.id


def test_only_one_poll_per_trip(db):
    open_poll()
    with pytest.raises(HTTPException) as e:
        open_poll()
    assert e.value.status_code == 409


def test_an_unknown_trip_is_a_404(db):
    with pytest.raises(HTTPException) as e:
        router.get_ticket_poll("nope", "Sam")
    assert e.value.status_code == 404


def test_a_vote_can_be_changed(db):
    open_poll()
    router.cast_ticket_vote("E", CastVoteRequest(choice="o1"), BackgroundTasks(), "Sam", SETTINGS)
    router.cast_ticket_vote("E", CastVoteRequest(choice="unsure"), BackgroundTasks(), "Sam", SETTINGS)
    poll = router.get_ticket_poll("E", "Sam")
    assert [(v.voter, v.choice) for v in poll.votes] == [("Sam", "unsure")]


def test_a_choice_outside_the_options_is_refused(db):
    open_poll()
    with pytest.raises(HTTPException) as e:
        router.cast_ticket_vote("E", CastVoteRequest(choice="o9"), BackgroundTasks(), "Sam", SETTINGS)
    assert e.value.status_code == 400


def test_a_member_can_fill_the_vote_in_for_another_member(db):
    open_poll()
    router.cast_ticket_vote("E", CastVoteRequest(user_name="Pip", choice="o1"), BackgroundTasks(), "Sam", SETTINGS)
    assert [(v.voter, v.choice) for v in router.get_ticket_poll("E", "Sam").votes] == [("Pip", "o1")]


def test_a_vote_cannot_be_cast_for_someone_who_is_not_a_member(db):
    open_poll()
    with pytest.raises(HTTPException) as e:
        router.cast_ticket_vote("E", CastVoteRequest(user_name="Nobody", choice="o1"), BackgroundTasks(), "Sam", SETTINGS)
    assert e.value.status_code == 400


def test_a_vote_can_be_withdrawn_for_yourself_or_someone_else(db):
    open_poll()
    router.cast_ticket_vote("E", CastVoteRequest(choice="o1"), BackgroundTasks(), "Sam", SETTINGS)
    router.cast_ticket_vote("E", CastVoteRequest(user_name="Pip", choice="o2"), BackgroundTasks(), "Sam", SETTINGS)
    router.withdraw_ticket_vote("E", BackgroundTasks(), None, "Sam", SETTINGS)
    assert [v.voter for v in router.get_ticket_poll("E", "Sam").votes] == ["Pip"]
    router.withdraw_ticket_vote("E", BackgroundTasks(), "Pip", "Sam", SETTINGS)
    assert router.get_ticket_poll("E", "Sam").votes == []
    router.withdraw_ticket_vote("E", BackgroundTasks(), None, "Sam", SETTINGS)  # nothing left to withdraw: not an error


def test_a_vote_cannot_be_withdrawn_once_the_tickets_are_bought(db):
    open_poll()
    router.cast_ticket_vote("E", CastVoteRequest(choice="o1"), BackgroundTasks(), "Sam", SETTINGS)
    router.tickets_bought("E", TicketsBoughtRequest(buyer="Sam", option_id="o1"), BackgroundTasks(), SETTINGS, "Admin")
    with pytest.raises(HTTPException) as e:
        router.withdraw_ticket_vote("E", BackgroundTasks(), None, "Sam", SETTINGS)
    assert e.value.status_code == 409


def test_voting_without_a_poll_is_a_404(db):
    with pytest.raises(HTTPException) as e:
        router.cast_ticket_vote("E", CastVoteRequest(choice="o1"), BackgroundTasks(), "Sam", SETTINGS)
    assert e.value.status_code == 404


def test_buying_closes_the_vote(db):
    open_poll()
    router.cast_ticket_vote("E", CastVoteRequest(choice="o1"), BackgroundTasks(), "Sam", SETTINGS)
    tasks = BackgroundTasks()
    poll = router.tickets_bought("E", TicketsBoughtRequest(buyer="Sam", option_id="o1"), tasks, SETTINGS, "Admin")
    assert (poll.status, poll.buyer, poll.chosen_option) == ("bought", "Sam", "o1")
    assert len(tasks.tasks) == 2  # the message to the trip, and the Discord poll message
    with pytest.raises(HTTPException) as e:
        router.cast_ticket_vote("E", CastVoteRequest(choice="o2"), BackgroundTasks(), "Sam", SETTINGS)
    assert e.value.status_code == 409
    with pytest.raises(HTTPException) as e:
        router.tickets_bought("E", TicketsBoughtRequest(buyer="Sam", option_id="o1"), BackgroundTasks(), SETTINGS, "Admin")
    assert e.value.status_code == 409


def test_the_buyer_has_to_be_a_member_and_the_option_has_to_exist(db):
    open_poll()
    with pytest.raises(HTTPException) as e:
        router.tickets_bought("E", TicketsBoughtRequest(buyer="Nobody", option_id="o1"), BackgroundTasks(), SETTINGS, "Admin")
    assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e:
        router.tickets_bought("E", TicketsBoughtRequest(buyer="Sam", option_id="o9"), BackgroundTasks(), SETTINGS, "Admin")
    assert e.value.status_code == 400


def test_deleting_removes_the_poll_so_it_can_be_opened_again(db):
    open_poll()
    router.delete_ticket_poll("E", "Admin")
    assert router.get_ticket_poll("E", "Sam") is None
    open_poll()


def test_a_database_error_is_a_503(db, monkeypatch):
    class Broken:
        def table(self, *_):
            raise RuntimeError("down")

    monkeypatch.setattr(router, "supabase", Broken())
    with pytest.raises(HTTPException) as e:
        router.get_ticket_poll("E", "Sam")
    assert e.value.status_code == 503


@pytest.mark.parametrize("route", ["open_ticket_poll", "close_ticket_poll", "tickets_bought", "delete_ticket_poll"])
def test_only_admins_may_open_buy_or_delete(route):
    """The endpoints depend on get_admin_user, which refuses a member."""
    import inspect
    default = inspect.signature(getattr(router, route)).parameters["admin"].default
    assert default.dependency is dependencies.get_admin_user


def test_an_admin_marks_who_has_a_ticket_by_hand(db):
    router.set_ticket_mark("d1", SetTicketMarkRequest(user_name="Sam", has_ticket=True), "Admin")
    router.set_ticket_mark("E", SetTicketMarkRequest(user_name="Pip", has_ticket=False), "Admin")
    marks = {m.user_name: m.has_ticket for m in router.get_ticket_marks("E", "Admin")}
    assert marks == {"Sam": True, "Pip": False}
    assert db.tables["ticket_marks"][0]["event_id"] == "E"  # stored on the event, whichever day was asked


def test_a_mark_is_changed_and_taken_away_again(db):
    router.set_ticket_mark("E", SetTicketMarkRequest(user_name="Sam", has_ticket=True), "Admin")
    router.set_ticket_mark("E", SetTicketMarkRequest(user_name="Sam", has_ticket=False), "Admin")
    assert [(m.user_name, m.has_ticket) for m in router.get_ticket_marks("E", "Admin")] == [("Sam", False)]
    router.set_ticket_mark("E", SetTicketMarkRequest(user_name="Sam", has_ticket=None), "Admin")
    assert router.get_ticket_marks("E", "Admin") == []


def test_marks_are_for_admins_only():
    from app.dependencies import get_admin_user

    for dep in (router.get_ticket_marks, router.set_ticket_mark):
        params = dep.__defaults__ or ()
        assert any(getattr(p, "dependency", None) is get_admin_user for p in params)


def close(closed=True):
    return router.close_ticket_poll("E", CloseTicketPollRequest(closed=closed), BackgroundTasks(), SETTINGS, "Admin")


def test_a_closed_poll_can_be_read_but_only_an_admin_still_changes_it(db):
    open_poll()
    router.cast_ticket_vote("E", CastVoteRequest(choice="o1"), BackgroundTasks(), "Sam", SETTINGS)
    assert close().status == "closed"
    for change in (
        lambda: router.cast_ticket_vote("E", CastVoteRequest(choice="o2"), BackgroundTasks(), "Sam", SETTINGS),
        lambda: router.withdraw_ticket_vote("E", BackgroundTasks(), None, "Sam", SETTINGS),
    ):
        with pytest.raises(HTTPException) as e:
            change()
        assert e.value.status_code == 409 and "gesloten" in e.value.detail
    router.cast_ticket_vote("E", CastVoteRequest(user_name="Sam", choice="o2"), BackgroundTasks(), "Admin", SETTINGS)
    assert [(v.voter, v.choice) for v in router.get_ticket_poll("E", "Sam").votes] == [("Sam", "o2")]


def test_a_closed_poll_opens_again_or_gets_its_buyer(db):
    open_poll()
    close()
    assert close(False).status == "open"
    router.cast_ticket_vote("E", CastVoteRequest(choice="o1"), BackgroundTasks(), "Sam", SETTINGS)
    close()
    assert router.tickets_bought("E", TicketsBoughtRequest(buyer="Sam", option_id="o1"), BackgroundTasks(), SETTINGS, "Admin").status == "bought"
    with pytest.raises(HTTPException) as e:
        close(False)
    assert e.value.status_code == 409


def test_the_discord_message_of_a_closed_poll_keeps_the_counts_without_buttons():
    poll = {"id": "p", "status": "closed", "options": [{"id": "o1", "label": "Za", "price": 50}]}
    message = poll_message(poll, "Con", [{"choice": "o1"}])
    assert message["components"] == []
    assert "gesloten" in message["content"] and "**1**" in message["content"]


def edit(*options):
    body = EditTicketOptionsRequest(options=[TicketOption(id=i, label=label, price=price) for i, label, price in options])
    tasks = BackgroundTasks()
    return router.edit_ticket_options("E", body, tasks, SETTINGS, "Admin"), tasks


def test_changing_the_tickets_keeps_the_votes_and_tells_who_it_touches(db, monkeypatch):
    open_poll()
    router.cast_ticket_vote("E", CastVoteRequest(choice="o1"), BackgroundTasks(), "Sam", SETTINGS)
    router.cast_ticket_vote("E", CastVoteRequest(choice="o2"), BackgroundTasks(), "Pip", SETTINGS)
    poll, tasks = edit(("o1", "Za + Zo", 95), ("", "Zo", 40))
    assert [(o.label, o.price) for o in poll.options] == [("Za + Zo", 95), ("Zo", 40)]
    assert poll.options[1].id not in ("", "o1", "o2")
    assert [(v.voter, v.choice) for v in poll.votes] == [("Sam", "o1")]  # Pip's ticket is gone, so Pip chooses again

    told = []
    change = next(t for t in tasks.tasks if t.func is router.change_messages.ticket_options_changed)
    monkeypatch.setattr(router.change_messages, "tell", lambda names, _actor, text, _title: told.append((names, text)))
    change.func(*change.args)
    assert [names for names, _ in told] == [["Sam"], ["Pip"]]
    assert "€ 85,00" in told[0][1] and "€ 95,00" in told[0][1]


def test_tickets_cannot_be_changed_with_an_old_list_or_once_it_is_closed(db):
    open_poll()
    with pytest.raises(HTTPException) as e:
        edit(("o7", "Za", 50))
    assert e.value.status_code == 409
    router.close_ticket_poll("E", CloseTicketPollRequest(closed=True), BackgroundTasks(), SETTINGS, "Admin")
    with pytest.raises(HTTPException) as e:
        edit(("o1", "Za + Zo", 95))
    assert e.value.status_code == 409
