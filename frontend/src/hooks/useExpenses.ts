import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getExpenses,
  createExpense,
  deleteExpense,
  updateExpense, setOwnShare, claimReceiptItem,
  claimShare,
  confirmShare,
} from "../services/expenses.service";
import { QUERY_KEYS, STALE_TIME } from "../constants";
import type { CreateExpenseRequest } from "../types";

export function useExpenses() {
  return useQuery({
    queryKey: QUERY_KEYS.expenses,
    queryFn: getExpenses,
    staleTime: STALE_TIME,
  });
}

export function useCreateExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateExpenseRequest) => createExpense(payload),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.expenses }),
  });
}

export function useUpdateExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: CreateExpenseRequest }) => updateExpense(id, payload),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.expenses }),
  });
}

export function useSetOwnShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, amount }: { id: string; amount: number }) => setOwnShare(id, amount),
    // Also on failure: someone else may have filled in the rest in the meantime.
    onSettled: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.expenses }),
  });
}

export function useClaimReceiptItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, itemId, claim }: { id: string; itemId: string; claim: boolean }) => claimReceiptItem(id, itemId, claim),
    // Also on failure: someone else may have taken the line in the meantime.
    onSettled: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.expenses }),
  });
}

export function useDeleteExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteExpense(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.expenses }),
  });
}

export function useClaimShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (shareId: string) => claimShare(shareId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.expenses }),
  });
}

export function useConfirmShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (shareId: string) => confirmShare(shareId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.expenses }),
  });
}
