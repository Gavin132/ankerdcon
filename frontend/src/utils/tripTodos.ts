import { isOwnName } from "./people";
import { myTicketChoice } from "./ticketPoll";
import { tripGaps, tripPhase, tripRoomGaps, type Trip } from "./trips";
import type { HotelRoom, Meal, Ride, TicketPoll, TransportAnswer, User } from "../types";

export interface TripTodo {
  id: "ticket" | "ride" | "room";
  title: string;
  hint: string;
}

/** What the signed-in member still has to arrange for a trip they are going on. Nothing once it is over. */
export function tripTodos(trip: Trip, { rides, meals, rooms, users, answers, poll, myNames }: {
  rides: Ride[];
  meals: Meal[];
  rooms: HotelRoom[];
  users: User[];
  answers: TransportAnswer[];
  poll?: TicketPoll | null;
  myNames: string[];
}): TripTodo[] {
  const phase = tripPhase(trip);
  const isMe = (name: string) => isOwnName(myNames, name);
  if (phase === "past" || !trip.participants.some(isMe)) return [];

  const todos: TripTodo[] = [];
  if (phase === "upcoming" && poll?.status === "open" && myTicketChoice(poll, myNames) === null) {
    todos.push({ id: "ticket", title: "Kies je ticket", hint: "Dan weet wie ze koopt hoeveel er nodig zijn." });
  }

  // Once it is under way everybody is there: only the way home can still be missing.
  const missing = (tripGaps(trip, rides, meals, users, answers).transport.find((g) => isMe(g.name))?.items ?? [])
    .filter((leg) => phase !== "live" || leg === "Terug");
  if (missing.length > 0) {
    const legs = missing.map((leg) => leg.toLowerCase()).join(" en ");
    const asked = missing.every((leg) => answers.some((a) => a.answer === "lift" && a.direction === (leg === "Heen" ? "Inbound" : "Outbound") && isMe(a.user_name)));
    todos.push({
      id: "ride",
      title: `Je hebt nog geen rit ${legs}`,
      hint: asked ? "Je zoekt een lift. Wie rijdt, ziet dat." : "Rij mee, zoek een lift of regel het zelf.",
    });
  }

  if (phase === "upcoming" && rooms.length > 0 && tripRoomGaps(trip, rooms, users).some(isMe)) {
    todos.push({ id: "room", title: "Je hebt nog geen kamer", hint: "Kies een bed in een van de kamers." });
  }
  return todos;
}
