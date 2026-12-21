import { apiClient } from "../lib/api/client";
import { apiRoutes } from "../config/api-routes";
import type { TicketPoll } from "../types";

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

export async function deleteTicketPoll(tripId: string): Promise<void> {
  await apiClient.delete(apiRoutes.ticketPolls.trip(tripId));
}
