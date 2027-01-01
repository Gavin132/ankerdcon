import type { HotelRoom, User } from "../types";
import { groupPeople } from "./people";
import { roomPhrase } from "./rooms";
import { matchesText } from "./textMatch";
import { tripInfo, tripPhase, type Trip } from "./trips";

export type SectionId = "hotel" | "ticket" | "info" | "address" | "transport" | "costs" | "cosplay" | "photos" | "activities";

export interface SectionHit {
  id: SectionId;
  trip: Trip;
  title: string;
  /** The answer itself where that fits on a line, so a search can be enough. */
  subtitle: string;
}

/** Everything a member might type for a part of the event page. */
const WORDS: Record<SectionId, string> = {
  hotel: "hotel hotelkamer kamer kamers kamernummer kamerindeling slapen slaapplek overnachten bed inchecken room",
  ticket: "ticket tickets kaartje kaartjes toegang toegangsbewijs entree qr barcode ticketkeuze ticket poll",
  info: "info informatie praktisch parkeren parkeerinfo parkeergarage locker lockers kluisjes meenemen regels wapens props let op",
  address: "adres locatie plek route navigeren venue address",
  transport: "vervoer ritten rit heen terug naar huis lift rijden wie rijdt auto meerijden vertrek vertrektijd",
  costs: "kosten uitgaven betalen geld tikkie schuld",
  cosplay: "cosplay cosplays kostuum outfit personage",
  photos: "foto fotos foto's story plaatjes",
  activities: "activiteiten activiteit eten etentje diner lunch ontbijt programma planning restaurant",
};

/** The parts of a trip's page that fit what was typed, e.g. "hotel", "kamer 214", "lockers" or "ticket brussel". */
export function searchSections(words: string[], trip: Trip, opts: { rooms?: HotelRoom[]; myNames?: string[]; loose?: boolean } = {}): SectionHit[] {
  const { rooms = [], myNames = [], loose = false } = opts;
  const info = tripInfo(trip);
  const over = tripPhase(trip) === "past";
  const myRoom = rooms.find((r) => r.occupants.some((o) => myNames.includes(o)));

  const parts: { id: SectionId; title: string; subtitle?: string | null; text?: (string | null | undefined)[]; shown: boolean }[] = [
    {
      id: "hotel", title: "Hotel", shown: trip.isHotel,
      subtitle: [myRoom && `Jij slaapt in ${roomPhrase(myRoom)}`, info.hotel_location].filter(Boolean).join(" · "),
      text: [info.hotel_location, info.hotel_info, info.hotel_booking_name, ...rooms.flatMap((r) => [r.room_number, r.name])],
    },
    { id: "ticket", title: "Ticket", subtitle: "Je ticket bewaren of tonen", shown: !over && (trip.hasCon || !!info.ticket_url || (info.ticket_types?.length ?? 0) > 0) },
    {
      id: "info", title: "Info", shown: !over && !!(info.special_instructions || info.parking_info || info.locker_info || info.what_to_bring),
      subtitle: [info.special_instructions && "Let op", info.parking_info && "Parkeren", info.what_to_bring && "Wat meenemen", info.locker_info && "Lockers"].filter(Boolean).join(", "),
      text: [info.special_instructions, info.parking_info, info.locker_info, info.what_to_bring],
    },
    { id: "address", title: "Adres", subtitle: trip.location, shown: !!trip.location },
    { id: "transport", title: "Vervoer", subtitle: "Wie rijdt er, heen en terug", shown: true },
    { id: "activities", title: "Activiteiten", subtitle: "Eten en wat er gepland is", shown: true },
    { id: "costs", title: "Kosten", subtitle: "Uitgaven van dit evenement", shown: true },
    { id: "cosplay", title: "Cosplay", subtitle: "Wie draagt wat", shown: trip.hasCon },
    { id: "photos", title: "Foto's", subtitle: "Bekijk of voeg foto's toe", shown: tripPhase(trip) !== "upcoming" },
  ];

  return parts
    // The event's name alone finds the event, not all of its parts.
    .filter((p) => {
      if (!p.shown || matchesText(words, [trip.title], { loose })) return false;
      // The texts themselves are only searched for whole words: "sam" is not after "samen reizen".
      const text = words.every((w) => w.length >= 4) ? p.text ?? [] : [];
      return matchesText(words, [WORDS[p.id], trip.title, ...text], { loose, prefix: true });
    })
    .map((p) => ({ id: p.id, trip, title: p.title, subtitle: p.subtitle ?? "" }));
}

/** The rooms of a person or a number: a name finds the room they sleep in, with who else is there. */
export function searchRooms(words: string[], rooms: HotelRoom[], users: User[], loose = false): { room: HotelRoom; people: string[] }[] {
  return rooms
    .map((room) => ({ room, people: groupPeople(room.occupants, users).map((p) => p.name) }))
    .filter(({ room, people }) => matchesText(words, [...people, ...(room.room_number ? [`kamer ${room.room_number}`] : [])], { loose, prefix: true }) && !matchesText(words, ["kamer"]));
}
