import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import type { Fixtures } from "./fixtures";
import { CATEGORIES, ME, adminEvents, userPhotos } from "./fixtures";
import { archiveAnswer, forecastAnswer, geocodeAnswer } from "./weather";

type Query = URLSearchParams;
type Handler = (m: RegExpMatchArray, q: Query, fx: Fixtures) => unknown;

/** GET routes: path (no trailing slash) to answer. The first that matches wins. */
const GETS: [RegExp, Handler][] = [
  [/^\/api\/users\/me$/, (_m, _q, fx) => fx.me],
  [/^\/api\/users$/, (_m, _q, fx) => fx.users],
  [/^\/api\/users\/([^/]+)$/, (m, _q, fx) => {
    const key = decodeURIComponent(m[1]);
    return fx.users.find((u) => u.id === key || u.name === key) ?? fx.me;
  }],
  [/^\/api\/calendar$/, (_m, _q, fx) => fx.calendar],
  [/^\/api\/calendar\/feed-url$/, () => ({ path: "/api/calendar/feed.ics?token=mock" })],
  [/^\/api\/calendar\/([^/]+)\/hotel-rooms$/, (m, _q, fx) => fx.rooms.filter((r) => r.event_id === decodeURIComponent(m[1]))],
  [/^\/api\/meals$/, (_m, _q, fx) => fx.meals],
  [/^\/api\/meal-categories$/, () => CATEGORIES],
  [/^\/api\/rides$/, (_m, q, fx) => (q.get("direction") ? fx.rides.filter((r) => r.direction === q.get("direction")) : fx.rides)],
  [/^\/api\/rides\/([^/]+)$/, (m, _q, fx) => fx.rides.find((r) => r.id === m[1]) ?? fx.rides[0]],
  [/^\/api\/cosplays$/, (_m, _q, fx) => fx.cosplays],
  [/^\/api\/expenses$/, (_m, _q, fx) => fx.expenses],
  [/^\/api\/settlements$/, (_m, _q, fx) => fx.settle],
  [/^\/api\/ride-costs$/, (_m, _q, fx) => fx.rideCosts],
  [/^\/api\/badges$/, (_m, _q, fx) => fx.badges],
  [/^\/api\/announcements\/active$/, (_m, _q, fx) => fx.announcements],
  [/^\/api\/changelog$/, (_m, _q, fx) => fx.changelog],
  [/^\/api\/parking\/([^/]+)$/, (m, _q, fx) => fx.parking.filter((p) => p.trip_id === decodeURIComponent(m[1]))],
  [/^\/api\/meetings\/([^/]+)$/, (m, _q, fx) => fx.meetings.filter((p) => p.trip_id === decodeURIComponent(m[1]))],
  [/^\/api\/rides\/answers\/([^/]+)$/, (m, _q, fx) => fx.answers.filter((a) => a.trip_id === decodeURIComponent(m[1]))],
  [/^\/api\/discord\/car-call\/[^/]+\/unsure$/, () => ({ unsure: ["Fenna", "Daan"] })],
  [/^\/api\/ticket-polls\/[^/]+\/marks$/, () => []],
  [/^\/api\/ticket-polls\/([^/]+)$/, (m, _q, fx) => fx.ticketPolls.find((p) => p.trip_id === decodeURIComponent(m[1])) ?? null],
  [/^\/api\/stories\/summary$/, (_m, q, fx) => {
    const wanted = (q.get("event_day_ids") ?? "").split(",").filter(Boolean);
    return Object.fromEntries(Object.entries(fx.storySummary).filter(([id]) => wanted.length === 0 || wanted.includes(id)));
  }],
  [/^\/api\/stories\/user\/([^/]+)$/, (m, _q, fx) => userPhotos(fx, decodeURIComponent(m[1]) === "u-gavin" ? ME : decodeURIComponent(m[1]))],
  [/^\/api\/stories\/([^/]+)\/seen$/, (m) => ({ event_day_id: m[1], last_seen_seq: 0 })],
  [/^\/api\/stories\/([^/]+)$/, (m, q, fx) => (fx.storyDays[m[1]] ?? []).filter((p) => (p.taken_on ?? null) === (q.get("taken_on") ?? null))],
  [/^\/api\/weather\/geocode$/, (_m, q) => geocodeAnswer(q.get("name") ?? "")],
  [/^\/api\/weather\/forecast$/, (_m, q) => forecastAnswer(q.get("date") ?? "")],
  [/^\/api\/weather\/archive$/, (_m, q) => archiveAnswer(q.get("start_date") ?? "2016-01-01", q.get("end_date") ?? "2025-12-31")],
  [/^\/api\/admin\/stats$/, (_m, _q, fx) => ({ users: fx.users.length, rides: fx.rides.length, meals: fx.meals.length, events: 4 })],
  [/^\/api\/admin\/users$/, (_m, _q, fx) => fx.users],
  [/^\/api\/admin\/rides$/, (_m, _q, fx) => fx.rides],
  // Two cars already placed, so the planning screen shows a map with something on it.
  [/^\/api\/admin\/planning\/pins$/, (_m, _q, fx) => fx.rides.slice(0, 2).map((r, i) => ({ ride_id: r.id, lat: 52.1 + i * 0.25, lng: 5.2 + i * 0.4 }))],
  [/^\/api\/admin\/parking$/, (_m, _q, fx) => fx.parking],
  [/^\/api\/admin\/meals$/, (_m, _q, fx) => fx.meals],
  [/^\/api\/admin\/meal-categories$/, () => CATEGORIES],
  [/^\/api\/admin\/events$/, (_m, _q, fx) => adminEvents(fx).events],
  [/^\/api\/admin\/event-days$/, (_m, _q, fx) => adminEvents(fx).days],
  [/^\/api\/admin\/event-groups$/, (_m, _q, fx) => [...new Set(fx.calendar.map((d) => d.event_group_id).filter(Boolean))].map((name, i) => ({ id: `g-${i}`, name, created_at: new Date().toISOString() }))],
  [/^\/api\/admin\/whitelist$/, (_m, _q, fx) => fx.whitelist],
  [/^\/api\/admin\/feedback$/, (_m, _q, fx) => fx.feedback],
  [/^\/api\/admin\/impersonate-log$/, () => ["In een hotelkamer gezet", "Indeling van een auto naar een activiteit gewijzigd", "Aangemeld voor een evenement", "Ingelogd"]
    .map((action, i) => ({ id: 9 - i, at: new Date(Date.now() - i * 60_000).toISOString(), admin_name: "Gavin", member_name: i === 1 ? "Bartholomeus van der Meulen-Verstappen" : "Noor", action }))],
  [/^\/api\/admin\/announcements$/, (_m, _q, fx) => fx.announcements],
  [/^\/api\/admin\/changelog$/, (_m, _q, fx) => fx.changelog],
  [/^\/api\/admin\/badges$/, (_m, _q, fx) => fx.badges],
  [/^\/api\/admin\/cdn$/, () => ({ total: 0, total_size: 0, capped: false, counts: {}, download_limit_bytes: 1_500_000_000, items: [] })],
];

/** What merging a placeholder would move, counted from the made-up data (the real count is the server's). */
function mergeAnswer(fx: Fixtures, sourceId: string, body: { target_id?: string; dry_run?: boolean }) {
  const source = fx.users.find((u) => u.id === sourceId);
  const target = fx.users.find((u) => u.id === body.target_id);
  if (!source || !target) return { error: "Gebruiker niet gevonden. Ververs de pagina en probeer het opnieuw.", status: 404 };
  if (source.is_placeholder !== true) {
    return { error: `${source.name} is al ingelogd en is geen placeholder. Je kunt alleen een placeholder samenvoegen: kies een ander profiel.`, status: 400 };
  }
  if (target.is_placeholder) {
    return { error: `${target.name} is zelf een placeholder en heeft nog niet ingelogd. Kies een lid dat al is ingelogd.`, status: 400 };
  }
  const name = source.name;
  const counts = {
    rides: fx.rides.filter((r) => r.driver === name || r.passengers.includes(name)).length,
    meals: fx.meals.filter((m) => m.participants?.includes(name)).length,
    trip_days: fx.calendar.filter((d) => d.participants?.includes(name)).length,
    hotel_rooms: fx.rooms.filter((r) => r.occupants?.includes(name)).length,
    expenses: fx.expenses.filter((e) => e.paid_by === name).length,
    expense_shares: fx.expenses.flatMap((e) => e.shares ?? []).filter((s) => s.participant === name).length,
    settlements: 0, cosplays: fx.cosplays.filter((c) => c.user_name === name).length,
    photos: Object.values(fx.storyDays).flat().filter((p) => p.uploaded_by === name).length,
    stories_seen: 0, ride_costs: 0, parking_spots: 0, feedback: 0, push_subscriptions: 0, ticket_votes: 0,
    badges: (source.badge_ids ?? []).filter((b) => !(target.badge_ids ?? []).includes(b)).length,
  };
  // The one thing the demo drops, so the "niet overgenomen" line has something to show.
  const dropped = { settlements: counts.expense_shares > 0 ? 1 : 0, ride_costs: 0, parking_spots: 0, restaurant_cars: 0 };
  return { dry_run: body.dry_run !== false, source_name: name, target_name: target.name, counts, dropped, alias_names: [name] };
}

type SignupBody = { user_name?: string; user_names?: string[]; driver_name?: string; seats?: number; switch?: boolean };

/** The sign-ups are remembered until the page is reloaded, so one-tap joining and undo can be tried out. */
const MEAL_SIGNUP = /^\/api\/meals\/([^/]+)\/(rsvp|cancel-rsvp)$/;
const RIDE_SIGNUP = /^\/api\/rides\/([^/]+)\/(claim|leave|restaurant-driver\/assign|restaurant-driver\/unassign)$/;

function signUp(fx: Fixtures, path: string, body: SignupBody): void {
  const names = body.user_names ?? (body.user_name ? [body.user_name] : []);
  const meal = path.match(MEAL_SIGNUP);
  if (meal) {
    const [, id, action] = meal;
    fx.meals = fx.meals.map((m) => {
      if (m.id !== id) return m;
      const participants = action === "rsvp" ? [...new Set([...m.participants, ...names])] : m.participants.filter((n) => !names.includes(n));
      return { ...m, participants };
    });
    return;
  }
  const ride = path.match(RIDE_SIGNUP);
  if (!ride) return;
  const [, id, action] = ride;
  const wanted = fx.rides.find((r) => r.id === id);
  fx.rides = fx.rides.map((r) => {
    // Changing cars: out of the one going the same way that day.
    if (r.id !== id && action === "claim" && body.switch && r.direction === wanted?.direction && r.linked_event_id === wanted?.linked_event_id) {
      const passengers = r.passengers.filter((n) => !names.includes(n));
      const left = Math.max(0, r.total_seats - passengers.length);
      return { ...r, passengers, seats_left: left, is_full: r.total_seats ? left === 0 : r.is_full };
    }
    if (r.id !== id) return r;
    if (action === "claim" || action === "leave") {
      const passengers = action === "claim" ? [...new Set([...r.passengers, ...names])] : r.passengers.filter((n) => !names.includes(n));
      const left = Math.max(0, r.total_seats - passengers.length);
      return { ...r, passengers, seats_left: r.total_seats ? left : r.seats_left, is_full: r.total_seats ? left === 0 : r.is_full };
    }
    const target = action.endsWith("unassign") ? undefined : body.driver_name;
    const restaurant_drivers = r.restaurant_drivers?.map((d) => {
      const others = d.passengers.filter((n) => !names.includes(n));
      return { ...d, passengers: d.name === target ? [...others, ...names] : others };
    });
    return { ...r, restaurant_drivers };
  });
}

/** A driver who drops out: the car is gone and the chosen passengers sit in another one. */
function removeCar(fx: Fixtures, path: string, moves: { name: string; ride_id: string }[] = []): void {
  const id = path.match(/^\/api\/rides\/([^/]+)\/remove$/)?.[1];
  if (!id) return;
  fx.rides = fx.rides.filter((r) => r.id !== id).map((r) => {
    const passengers = [...r.passengers, ...moves.filter((m) => m.ride_id === r.id).map((m) => m.name)];
    const left = r.total_seats - passengers.length;
    return passengers.length === r.passengers.length ? r : { ...r, passengers, seats_left: left, is_full: left <= 0 };
  });
}

/** Meeting points are kept too: setting one, answering and removing it. */
function meet(fx: Fixtures, method: string, path: string, body: { meet_at?: string; place?: string; purpose?: string; answer?: "coming" | "late" | null }): void {
  const found = path.match(/^\/api\/meetings\/([^/]+)(?:\/([^/]+))?(\/answer)?$/);
  if (!found) return;
  const [, trip, id, answering] = found;
  if (method === "post") {
    fx.meetings = [...fx.meetings, {
      id: `meet-${fx.meetings.length + 1}`, trip_id: decodeURIComponent(trip), meet_at: (body.meet_at ?? "").replace("T", " "),
      place: body.place ?? "", purpose: body.purpose, created_by: ME, answers: [{ user_name: ME, answer: "coming" }],
    }];
  } else if (method === "put" && answering) {
    fx.meetings = fx.meetings.map((m) => (m.id !== id ? m : {
      ...m, answers: [...m.answers.filter((a) => a.user_name !== ME), ...(body.answer ? [{ user_name: ME, answer: body.answer }] : [])],
    }));
  } else if (method === "delete") {
    fx.meetings = fx.meetings.filter((m) => m.id !== id);
  }
}

/** "Ik zoek een lift" and "Ik regel het zelf" are kept too. */
function answerRide(fx: Fixtures, method: string, path: string, body: { direction?: "Inbound" | "Outbound"; answer?: "lift" | "self" | null }): void {
  const found = method === "put" ? path.match(/^\/api\/rides\/answers\/([^/]+)$/) : null;
  if (!found || !body.direction) return;
  const trip_id = decodeURIComponent(found[1]);
  const others = fx.answers.filter((a) => !(a.trip_id === trip_id && a.user_name === ME && a.direction === body.direction));
  fx.answers = body.answer ? [...others, { trip_id, user_name: ME, direction: body.direction, answer: body.answer }] : others;
}

const SLEEP = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** What a request had no mock for. Read by the audit (`window.__mock.unhandled`), so a screen that looks empty
 * for want of fixtures is not mistaken for a screen that is broken. */
export const unhandled: string[] = [];

export function makeAdapter(fx: Fixtures, delayMs: number): AxiosAdapter {
  return async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
    const url = new URL(config.url ?? "", "http://mock.local");
    const query = new URLSearchParams(url.search);
    for (const [k, v] of Object.entries((config.params ?? {}) as Record<string, unknown>)) query.set(k, String(v));
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = (config.method ?? "get").toLowerCase();

    if (delayMs > 0) await SLEEP(delayMs);

    let data: unknown = method === "get" ? [] : {};
    let status = method === "get" ? 200 : method === "post" ? 201 : 200;
    if (method === "get") {
      const route = GETS.find(([re]) => re.test(path));
      if (route) data = await route[1](path.match(route[0])!, query, fx);
      else if (!unhandled.includes(path)) unhandled.push(path);
    } else {
      // A change is accepted and forgotten: the next read still shows the fixtures. Sign-ups are kept (signUp).
      const sent = typeof config.data === "string" ? JSON.parse(config.data) : (config.data ?? {});
      if (method === "post") signUp(fx, path, sent);
      if (method === "post") removeCar(fx, path, sent.moves);
      meet(fx, method, path, sent);
      answerRide(fx, method, path, sent);
      if (method === "put") fx.cosplays = fx.cosplays.map((c) => (path === `/api/cosplays/${c.id}` ? { ...c, ...sent } : c));
      const changed = method === "patch" ? path.match(/^\/api\/rides\/([^/]+)$/) : null;
      if (changed) {
        fx.rides = fx.rides.map((r) => {
          if (r.id !== changed[1]) return r;
          const next = { ...r, ...sent, time_known: true };
          const left = Math.max(0, next.total_seats - next.passengers.length);
          return { ...next, seats_left: left, is_full: left === 0 };
        });
      }
      status = method === "delete" ? 204 : 200;
      // The reminder of "Wie moet nog wat": the last person has no Discord, so that line shows too.
      if (/^\/api\/admin\/trips\/[^/]+\/remind$/.test(path)) {
        const names = (sent.people as { name: string }[]).map((p) => p.name);
        data = { sent: Math.max(1, names.length - 1), unreachable: names.slice(1).slice(-1), refused: [], problem: null };
      }
      const edited = method === "put" ? path.match(/^\/api\/ticket-polls\/([^/]+)\/options$/) : null;
      if (edited) {
        const tickets = (sent.options as { id?: string; label: string; price: number }[]).map((o, i) => ({ ...o, id: o.id ?? `new-${i}` }));
        fx.ticketPolls = fx.ticketPolls.map((p) => (p.trip_id === decodeURIComponent(edited[1])
          ? { ...p, options: tickets, votes: p.votes.filter((v) => v.choice === "unsure" || tickets.some((o) => o.id === v.choice)) } : p));
        data = fx.ticketPolls.find((p) => p.trip_id === decodeURIComponent(edited[1]));
      }
      const poll = method === "put" ? path.match(/^\/api\/ticket-polls\/([^/]+)\/closed$/) : null;
      if (poll) {
        fx.ticketPolls = fx.ticketPolls.map((p) => (p.trip_id === decodeURIComponent(poll[1]) ? { ...p, status: sent.closed ? "closed" : "open" } : p));
        data = fx.ticketPolls.find((p) => p.trip_id === decodeURIComponent(poll[1]));
      }
      if (path === "/api/expenses/receipt") data = { url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='420'%3E%3Crect width='300' height='420' fill='%23ddd'/%3E%3C/svg%3E" };
      if (path === "/api/expenses/receipt/scan") data = { text: "RESTAURANT DE HAVEN\n2 x Cola 6,00\nPizza Margherita 12,50\nTOTAAL 18,50" };
      if (method === "post" && /^\/api\/ride-costs\/[^/]+\/ask$/.test(path)) data = { asked: sent.names };
      if (method === "put" && /^\/api\/ride-costs\/[^/]+\/paid$/.test(path)) {
        fx.rideCosts = {
          ...fx.rideCosts,
          as_driver: fx.rideCosts.as_driver.map((d) => ({ ...d, passengers: d.passengers.map((p) => (p.name === sent.name ? { ...p, paid: sent.paid } : p)) })),
        };
      }
      const merge = method === "post" ? path.match(/^\/api\/admin\/users\/([^/]+)\/merge$/) : null;
      if (merge) {
        const body = typeof config.data === "string" ? JSON.parse(config.data) : (config.data ?? {});
        const answer = mergeAnswer(fx, decodeURIComponent(merge[1]), body);
        if ("error" in answer) {
          // Like a refused request from the server: axios rejects, the client turns the detail into the message.
          return Promise.reject(Object.assign(new Error(answer.error), {
            isAxiosError: true, config, response: { data: { detail: answer.error }, status: answer.status, statusText: "Error", headers: {}, config },
          }));
        }
        data = answer;
        status = 200;
      }
    }
    return { data, status, statusText: "OK", headers: {}, config, request: {} };
  };
}
