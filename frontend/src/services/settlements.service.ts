import { apiClient } from "../lib/api/client";
import { apiRoutes } from "../config/api-routes";
import type { CreateSettlementRequest, Settlement, SettleUpOverview } from "../types";

export async function getSettleUp(): Promise<SettleUpOverview> {
  const { data } = await apiClient.get<SettleUpOverview>(apiRoutes.settlements.base);
  return data;
}

export async function createSettlement(payload: CreateSettlementRequest): Promise<Settlement> {
  const { data } = await apiClient.post<Settlement>(apiRoutes.settlements.base, payload);
  return data;
}

/** Asks the one you owe to send a payment request. */
export async function askForPaymentRequest(payload: { counterparty_id: string; currency: string }): Promise<void> {
  await apiClient.post(apiRoutes.settlements.ask, payload);
}

export async function markSettlementPaid(id: string): Promise<void> {
  await apiClient.post(apiRoutes.settlements.paid(id));
}

export async function confirmSettlement(id: string): Promise<void> {
  await apiClient.post(apiRoutes.settlements.confirm(id));
}

export async function withdrawSettlement(id: string): Promise<void> {
  await apiClient.delete(apiRoutes.settlements.byId(id));
}

/** Takes back "Ontvangen" or "Al ontvangen", for a short while after. */
export async function undoSettlement(id: string): Promise<void> {
  await apiClient.post(apiRoutes.settlements.undo(id));
}
