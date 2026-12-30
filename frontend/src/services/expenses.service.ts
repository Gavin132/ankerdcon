import { apiClient, UPLOAD_TIMEOUT_MS } from "../lib/api/client";
import { apiRoutes } from "../config/api-routes";
import type { Expense, CreateExpenseRequest } from "../types";

export async function getExpenses(): Promise<Expense[]> {
  const { data } = await apiClient.get<Expense[]>(apiRoutes.expenses.base);
  return data;
}

export async function createExpense(payload: CreateExpenseRequest): Promise<void> {
  await apiClient.post(apiRoutes.expenses.base, payload);
}

export async function updateExpense(id: string, payload: CreateExpenseRequest): Promise<void> {
  await apiClient.put(apiRoutes.expenses.byId(id), payload);
}

export async function setOwnShare(id: string, amount: number): Promise<void> {
  await apiClient.put(apiRoutes.expenses.myShare(id), { amount });
}

export async function claimReceiptItem(id: string, itemId: string, claim: boolean): Promise<void> {
  await apiClient.put(apiRoutes.expenses.item(id, itemId), { claim });
}

export async function uploadReceipt(blob: Blob): Promise<string> {
  const form = new FormData();
  form.append("file", blob, "bon.jpg");
  const { data } = await apiClient.post<{ url: string }>(apiRoutes.expenses.receipt, form, {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: UPLOAD_TIMEOUT_MS,
  });
  return data.url;
}

/** The text on a photo of a receipt, read by the server: a line per row. */
export async function scanReceipt(blob: Blob): Promise<string> {
  const form = new FormData();
  form.append("file", blob, "bon.jpg");
  const { data } = await apiClient.post<{ text: string }>(apiRoutes.expenses.receiptScan, form, {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: UPLOAD_TIMEOUT_MS,
  });
  return data.text;
}

export async function deleteExpense(id: string): Promise<void> {
  await apiClient.delete(apiRoutes.expenses.byId(id));
}

export async function claimShare(shareId: string): Promise<void> {
  await apiClient.post(apiRoutes.expenses.claimShare(shareId));
}

export async function confirmShare(shareId: string): Promise<void> {
  await apiClient.post(apiRoutes.expenses.confirmShare(shareId));
}

/** Takes a payment back. `seen` is what the screen showed: "claimed" says it never arrived (they get a message), "confirmed" undoes "Ontvangen". */
export async function reopenShare(shareId: string, seen: "claimed" | "confirmed"): Promise<void> {
  await apiClient.post(apiRoutes.expenses.reopenShare(shareId), { status: seen });
}
