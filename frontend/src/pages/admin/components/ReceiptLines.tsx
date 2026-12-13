import { useAdminAssignReceiptItem } from "../../../hooks/useAdmin";
import { useUsers } from "../../../hooks/useUsers";
import { toast } from "../../../store/toast.store";
import { formatAmount } from "../../../utils/format";
import type { Expense } from "../../../types";

/** Lines of the receipt that are still nobody's. */
export const unassignedCount = (expense: Expense) => (expense.receipt_items ?? []).filter((i) => !i.claimed_by).length;

/** A scanned receipt in the admin panel: say for every line who it was for. */
export function ReceiptLines({ expense }: { expense: Expense }) {
  const { data: users = [] } = useUsers();
  const assign = useAdminAssignReceiptItem();
  const names = users.map((u) => u.name).sort((a, b) => a.localeCompare(b, "nl"));

  async function choose(itemId: string, participant: string | null) {
    try {
      await assign.mutateAsync({ id: expense.id, itemId, participant });
    } catch (e) {
      toast("error", e instanceof Error && e.message ? e.message : "Toewijzen is niet gelukt. Probeer opnieuw.");
    }
  }

  return (
    <div className="border-b border-line px-4 py-3">
      <p className="label-quiet mb-1">Bon</p>
      <div className="divide-y divide-line">
        {(expense.receipt_items ?? []).map((item) => (
          <div key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2 sm:flex">
            <span className="min-w-0 truncate text-sm text-ink-2 sm:flex-1">{item.label}</span>
            <span className="text-right font-mono text-sm font-medium tabular-nums text-ink sm:w-24">{formatAmount(item.amount, expense.currency)}</span>
            <select
              value={item.claimed_by ?? ""}
              disabled={assign.isPending}
              onChange={(e) => choose(item.id, e.target.value || null)}
              aria-label={`Van wie is ${item.label}`}
              className="input-field col-span-2 min-w-0 sm:!w-48"
            >
              <option value="">Niet gekozen</option>
              {/* Somebody who is not in the member list any more still shows as who has it. */}
              {item.claimed_by && !names.includes(item.claimed_by) && <option value={item.claimed_by}>{item.claimed_by}</option>}
              {names.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </div>
  );
}
