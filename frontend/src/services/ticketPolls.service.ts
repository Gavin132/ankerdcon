import { apiClient } from "../lib/api/client";
import { apiRoutes } from "../config/api-routes";
import type { TicketMark, TicketPoll } from "../types";

/** Posts "who brings a car?" with a button per number of seats in the Discord channel. */
export async function postCarCall(tripId: string): Promise<void> {
  await apiClient.post(apiRoutes.discord.carCall(tripId));
}

/** Who answered "Ik weet het nog niet" on the car message and has not registered a car since (admins). */
export async function getCarCallUnsure(tripId: string): Promise<string[]> {
  const { data } = await apiClient.get<{ unsure: string[] }>(apiRoutes.discord.carCallUnsure(tripId));
  return data.unsure;
}

/** The trip's ticket vote, or null when there is none. */
export async function getTicketPoll(tripId: string): Promise<TicketPoll | null> {
  const { data } = await apiClient.get<TicketPoll | null>(apiRoutes.ticketPolls.trip(tripId));
  return data ?? null;
}

export async function openTicketPoll(tripId: string, options: { label: string; price: number }[]): Promise<TicketPoll> {
  const { data } = await apiClient.put<TicketPoll>(apiRoutes.ticketPolls.trip(tripId), { options });
  return data;
}

/** Take a vote back. `userName` withdraws somebody else's; leave it out for your own. */
export async function withdrawTicketVote(tripId: string, userName?: string): Promise<void> {
  await apiClient.delete(apiRoutes.ticketPolls.vote(tripId), { params: userName ? { user_name: userName } : undefined });
}

/** `userName` fills the vote in for another member; leave it out to vote for yourself. */
export async function castTicketVote(tripId: string, choice: string, userName?: string): Promise<void> {
  await apiClient.put(apiRoutes.ticketPolls.vote(tripId), { choice, user_name: userName });
}

export async function markTicketsBought(tripId: string, buyer: string, optionId: string): Promise<TicketPoll> {
  const { data } = await apiClient.post<TicketPoll>(apiRoutes.ticketPolls.bought(tripId), { buyer, option_id: optionId });
  return data;
}

/** All the tickets as they have to be: one with an `id` keeps its votes, one without is new, one left out goes. */
export async function editTicketOptions(tripId: string, options: { id?: string; label: string; price: number }[]): Promise<TicketPoll> {
  const { data } = await apiClient.put<TicketPoll>(apiRoutes.ticketPolls.options(tripId), { options });
  return data;
}

/** Stops the voting, or opens it again. */
export async function closeTicketPoll(tripId: string, closed: boolean): Promise<TicketPoll> {
  const { data } = await apiClient.put<TicketPoll>(apiRoutes.ticketPolls.closed(tripId), { closed });
  return data;
}

export async function deleteTicketPoll(tripId: string): Promise<void> {
  await apiClient.delete(apiRoutes.ticketPolls.trip(tripId));
}

/** Who an admin marked by hand as having a ticket or not (admins). */
export async function getTicketMarks(tripId: string): Promise<TicketMark[]> {
  const { data } = await apiClient.get<TicketMark[]>(apiRoutes.ticketPolls.marks(tripId));
  return data;
}

/** `hasTicket` null takes the mark away, so the payment requests decide again. */
export async function setTicketMark(tripId: string, userName: string, hasTicket: boolean | null): Promise<void> {
  await apiClient.put(apiRoutes.ticketPolls.marks(tripId), { user_name: userName, has_ticket: hasTicket });
}
