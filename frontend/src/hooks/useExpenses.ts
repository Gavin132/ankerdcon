import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getExpenses,
  createExpense,
  deleteExpense,
  updateExpense, setOwnShare, claimReceiptItem,
  claimShare,
  confirmShare,
  reopenShare,
} from "../services/expenses.service";
import { QUERY_KEYS, STALE_TIME } from "../constants";
import type { CreateExpenseRequest, Expense } from "../types";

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

const CLAIM_ITEM = ["claim-item"];

/** Taking or giving back a line of a receipt. The tick shows at once; the saves of one bill go one after another,
 * because the server adds your share up again after each and two at once could leave the older sum behind. */
export function useClaimReceiptItem(expenseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: CLAIM_ITEM,
    scope: { id: `claim-item:${expenseId}` },
    mutationFn: ({ itemId, claim }: { itemId: string; claim: boolean; me: string }) => claimReceiptItem(expenseId, itemId, claim),
    onMutate: async ({ itemId, claim, me }) => {
      // A refetch on its way would undo the tick with the old answer.
      await qc.cancelQueries({ queryKey: QUERY_KEYS.expenses });
      qc.setQueryData<Expense[]>(QUERY_KEYS.expenses, (list) =>
        list?.map((e) =>
          e.id !== expenseId
            ? e
            : { ...e, receipt_items: e.receipt_items?.map((i) => (i.id === itemId ? { ...i, claimed_by: claim ? me : null } : i)) },
        ),
      );
    },
    // Also on failure: someone else may have taken the line in the meantime. Only after the last tap, so a refetch
    // never takes back ticks that are still waiting to be saved.
    onSettled: () => {
      if (qc.isMutating({ mutationKey: CLAIM_ITEM }) === 1) void qc.invalidateQueries({ queryKey: QUERY_KEYS.expenses });
    },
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
    // Afrekenen works its amounts out from the shares.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.expenses });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.settlements });
    },
  });
}

export function useConfirmShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (shareId: string) => confirmShare(shareId),
    // Afrekenen works its amounts out from the shares.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.expenses });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.settlements });
    },
  });
}

export function useReopenShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ shareId, seen }: { shareId: string; seen: "claimed" | "confirmed" }) => reopenShare(shareId, seen),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.expenses });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.settlements });
    },
  });
}
