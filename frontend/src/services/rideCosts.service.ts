import { apiClient } from "../lib/api/client";
import { apiRoutes } from "../config/api-routes";
import type { RideCostOverview } from "../types";

export async function getRideCosts(): Promise<RideCostOverview> {
  const { data } = await apiClient.get<RideCostOverview>(apiRoutes.rideCosts.base);
  return data;
}

/** Sends these passengers what they owe, with the driver's payment link when there is one. Answers who got a message: somebody who has the same one already does not get it again. */
export async function askRideCost(tripId: string, names: string[], paymentUrl: string | null): Promise<string[]> {
  const { data } = await apiClient.post<{ asked: string[] }>(apiRoutes.rideCosts.ask(tripId), { names, payment_url: paymentUrl });
  return data.asked;
}

/** Whether this passenger paid the driver. */
export async function setRideCostPaid(tripId: string, name: string, paid: boolean): Promise<void> {
  await apiClient.put(apiRoutes.rideCosts.paid(tripId), { name, paid });
}

/** What the trip cost the driver, all in one (fuel, tolls, parking). Null for none. */
export async function setRideCost(tripId: string, amount: number | null): Promise<void> {
  await apiClient.put(apiRoutes.rideCosts.trip(tripId), { amount });
}
